import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Script } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runIndexPrototypes } from '../cli.ts';
import { INDEX_PAGE_SCRIPT, SHORTCUT_KEYS } from '../index-page-script.ts';
import { buildLocalCard, PAGE_LIMIT_BYTES, PAGE_WARN_BYTES, renderIndexPage } from '../render-index.ts';
import { buildPng } from '../test-utils/build-png.ts';
import { THEME_TOKENS } from '../tokens.ts';
import type { Manifest, ManifestEntry, Verdict } from '../types.ts';
import {
  HTTP_VERDICT_STORE,
  STATIC_VERDICT_STORE,
  VERDICTS_COLLECTION,
  VERDICTS_DATA_ID,
} from '../verdict-store-connectors.ts';

const NOW = new Date('2026-10-03T01:19:36.000Z');

describe(renderIndexPage, () => {
  it('opens with the index title and the stylesheet, without a document wrapper, and heads the page with the set title', () => {
    const page = renderIndexPage({ title: 'Header variants', summary: null, cards: [] });

    expect(page.startsWith('<title>Header variants - Prototypes</title>\n<style>')).toBe(true);
    expect(page).toContain('<h1>Header variants</h1>');
    expect(page).not.toMatch(/<!doctype|<(?:body|head|html)[\s>]/i);
  });

  it('declares both themes in the three-state shape', () => {
    const page = renderIndexPage({ title: 'T', summary: null, cards: [] });

    expect(page).toContain(`:root { color-scheme: light; --accent: ${THEME_TOKENS.light.accent};`);
    expect(page).toContain(
      `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) { color-scheme: dark; --accent: ${THEME_TOKENS.dark.accent};`,
    );
    expect(page).toContain(`:root[data-theme="dark"] { color-scheme: dark; --accent: ${THEME_TOKENS.dark.accent};`);
    expect(page).toContain('body { margin: 0; background: var(--page);');
  });

  it('renders one card per input with its metadata, chips, and a thumbnail data URI', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: null,
      cards: [
        {
          entry: buildEntry({ slug: 'dense', lens: 'density', inputs: ['ticket', 'sketch'] }),
          shot: Buffer.from('png'),
        },
        { entry: buildEntry({ slug: 'airy', number: 2 }), shot: null },
      ],
    });

    expect(page.match(/<article class="card"/g)).toHaveLength(2);
    expect(page).toContain('<p class="meta">dense · 2026-10-03 01:19 UTC</p>');
    expect(page).toContain(
      '<li class="chip">Lens: density</li><li class="chip">ticket</li><li class="chip">sketch</li>',
    );
    expect(page).toContain(
      `<img src="data:image/png;base64,${Buffer.from('png').toString('base64')}" alt="Screenshot of Prototype dense">`,
    );
    expect(page).toContain('<span class="placeholder">No screenshot for v1</span>');
    expect(page).toContain(
      '<h2 id="title-dense"><a href="https://claude.ai/artifact/dense" target="_blank" rel="noopener">1.1 Prototype dense</a></h2>',
    );
    expect(page).toContain('data-slug="airy" data-number="2" data-id="2.1"');
    expect(page).toContain('href="https://claude.ai/artifact/dense" target="_blank" rel="noopener"');
  });

  it('renders the thumbnail and heading of a card without a URL without links', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: null,
      cards: [{ entry: buildEntry({ slug: 'dense', url: null }), shot: null }],
    });

    expect(page).toContain('<div class="thumb" aria-hidden="true">');
    expect(page).toContain('<h2 id="title-dense">1.1 Prototype dense</h2>');
    expect(page).toContain('aria-labelledby="title-dense"');
    expect(page).not.toContain('<a ');
  });

  it('offers a rank for every position in the set', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: null,
      cards: ['a', 'b', 'c'].map((slug) => ({ entry: buildEntry({ slug }), shot: null })),
    });

    expect(page).toContain(
      '<option value="">None</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select>',
    );
  });

  it('escapes manifest text', () => {
    const page = renderIndexPage({
      title: '<Set> & "co"',
      summary: null,
      cards: [{ entry: buildEntry({ slug: 'a', title: '<img onerror=x>', description: "it's <b>" }), shot: null }],
    });

    expect(page).toContain('<title>&lt;Set&gt; &amp; &quot;co&quot; - Prototypes</title>');
    expect(page).not.toContain('<img onerror=x>');
    expect(page).toContain('<p class="description">it&#39;s &lt;b&gt;</p>');
  });

  it('renders the set summary between the title and the count, with a numbered try-list', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: { shared: 'Same data.', changes: 'Search moved.', try: ['Search.', 'Open a book.'] },
      cards: [],
    });

    expect(page).toContain(
      '<h1>T</h1>\n<section class="set-summary" aria-label="Set summary"><dl><dt>Shared</dt><dd>Same data.</dd><dt>Changed in this round</dt><dd>Search moved.</dd><dt>Try in each</dt><dd><ol><li>Search.</li><li>Open a book.</li></ol></dd></dl></section>\n<p class="summary" id="summary">',
    );
  });

  it('leaves out the summary parts that are null or empty', () => {
    const page = renderIndexPage({ title: 'T', summary: { shared: 'Same data.', changes: null, try: [] }, cards: [] });

    expect(page).toContain('<dl><dt>Shared</dt><dd>Same data.</dd></dl>');
    expect(page).not.toContain('Changed in this round');
    expect(page).not.toContain('Try in each');
  });

  it('leaves out the summary section when the set has none', () => {
    const page = renderIndexPage({ title: 'T', summary: null, cards: [] });

    expect(page).not.toContain('<section class="set-summary"');
  });

  it("renders a card's notes as a definition list in order, and omits the list for a card without notes", () => {
    const page = renderIndexPage({
      title: 'T',
      summary: null,
      cards: [
        {
          entry: buildEntry({
            slug: 'a',
            notes: [
              { label: 'Search', value: 'Top bar' },
              { label: 'Home', value: 'Recent items' },
            ],
          }),
          shot: null,
        },
        { entry: buildEntry({ slug: 'b' }), shot: null },
      ],
    });

    expect(page).toContain('<dl class="notes"><dt>Search</dt><dd>Top bar</dd><dt>Home</dt><dd>Recent items</dd></dl>');
    expect(page.match(/<dl class="notes">/g)).toHaveLength(1);
  });

  it('escapes summary and note text', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: { shared: '<b>', changes: '"x"', try: ['a & b'] },
      cards: [{ entry: buildEntry({ slug: 'a', notes: [{ label: '<i>', value: "it's" }] }), shot: null }],
    });

    expect(page).toContain('<dd>&lt;b&gt;</dd>');
    expect(page).toContain('<dd>&quot;x&quot;</dd>');
    expect(page).toContain('<li>a &amp; b</li>');
    expect(page).toContain('<dt>&lt;i&gt;</dt><dd>it&#39;s</dd>');
  });

  it('lists every shortcut key in the hint', () => {
    const page = renderIndexPage({ title: 'T', summary: null, cards: [] });
    const hint = /<p class="hint"[^>]*>(.*?)<\/p>/.exec(page)?.[1] ?? '';

    for (const key of SHORTCUT_KEYS) {
      expect(hint).toContain(`<kbd>${key}</kbd>`);
    }
  });

  it('embeds a script that reads the verdicts collection and cannot close its own element', () => {
    const page = renderIndexPage({ title: 'T', summary: null, cards: [] });

    expect(page).toContain(`<script>${INDEX_PAGE_SCRIPT}</script>`);
    expect(INDEX_PAGE_SCRIPT).toContain(`const COLLECTION = '${VERDICTS_COLLECTION}';`);
    expect(INDEX_PAGE_SCRIPT).not.toMatch(/<\/script/i);
    expect(() => new Script(INDEX_PAGE_SCRIPT)).not.toThrow();
  });
});

describe('local mode', () => {
  it('renders a complete document whose main element selects the HTTP verdict store', () => {
    const page = renderIndexPage({ title: 'Set', summary: null, cards: [], mode: 'local' });

    expect(page.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">')).toBe(true);
    expect(page).toContain('<title>Set - Prototypes</title>');
    expect(page).toContain(`</head>\n<body>\n<main data-verdict-store="${HTTP_VERDICT_STORE}">`);
    expect(page.endsWith('</body>\n</html>\n')).toBe(true);
  });

  it('renders a relative screenshot path and link in place of the data URI and the URL', () => {
    const page = renderIndexPage({
      title: 'T',
      summary: null,
      cards: [{ entry: buildEntry({ slug: 'dense' }), shot: 'shots/dense-v1.png', href: 'dense-v1.html' }],
      mode: 'local',
    });

    expect(page).toContain('<img src="shots/dense-v1.png" alt="Screenshot of Prototype dense">');
    expect(page).toContain('<a href="dense-v1.html" target="_blank" rel="noopener">1.1 Prototype dense</a>');
    expect(page).not.toContain('claude.ai');
  });
});

describe('static mode', () => {
  it('renders a complete document whose main element selects the static store and embeds the verdicts', () => {
    const verdict: Verdict = { rejected: false, rank: 1, winner: true, updatedAt: '2026-10-03T02:00:00Z' };
    const page = renderIndexPage({
      title: 'Set',
      summary: null,
      cards: [{ entry: buildEntry({ slug: 'a' }), shot: buildPng(4, 2) }],
      mode: 'static',
      verdicts: new Map([['a', verdict]]),
    });

    expect(page.startsWith('<!doctype html>\n<html lang="en">')).toBe(true);
    expect(page).toContain(`<body>\n<main data-verdict-store="${STATIC_VERDICT_STORE}">`);
    expect(page).toContain(
      `<script type="application/json" id="${VERDICTS_DATA_ID}">${JSON.stringify({ a: verdict })}</script>`,
    );
    expect(page).toContain('data:image/png;base64,');
    expect(page).toContain('href="https://claude.ai/artifact/a"');
  });

  it('escapes every < in the embedded verdicts so that the data cannot close its element', () => {
    const page = renderIndexPage({
      title: 'Set',
      summary: null,
      cards: [],
      mode: 'static',
      verdicts: new Map([['a', { rejected: false, rank: null, winner: false, updatedAt: '</script><b>' }]]),
    });

    const data = page.slice(page.indexOf(`id="${VERDICTS_DATA_ID}">`), page.indexOf('</script>'));
    expect(data).not.toContain('<');
    expect(data).toContain(String.raw`\u003c/script>`);
  });
});

describe(buildLocalCard, () => {
  it('links a source inside the set directory and a screenshot on disk, relative to the set directory', async () => {
    const setDir = makeSetDir();
    await mkdir(path.join(setDir, 'shots'), { recursive: true });
    await writeFile(path.join(setDir, 'shots', 'a b-v1.png'), buildPng(1, 1));

    const card = await buildLocalCard(
      setDir,
      buildEntry({ slug: 'a', url: null, source: path.join(setDir, 'a b-v1.html'), shot: 'shots/a b-v1.png' }),
    );

    expect(card).toMatchObject({ shot: 'shots/a%20b-v1.png', href: 'a%20b-v1.html' });
  });

  it('leaves out a link to a source outside the set directory, and a screenshot missing from disk', async () => {
    const setDir = makeSetDir();

    const card = await buildLocalCard(
      setDir,
      buildEntry({ slug: 'a', url: null, source: path.join(setDir, '..', 'a-v1.html'), shot: 'shots/a-v1.png' }),
    );

    expect(card).toMatchObject({ shot: null, href: null });
  });

  it('leaves out the link of an entry without a source', async () => {
    const card = await buildLocalCard(makeSetDir(), buildEntry({ slug: 'a', url: null }));

    expect(card.href).toBeNull();
  });
});

describe('render command', () => {
  it('renders only the latest version of each slug and reports the page', async () => {
    const setDir = makeSetDir();
    await mkdir(path.join(setDir, 'shots'), { recursive: true });
    await writeFile(path.join(setDir, 'shots', 'a-v2.png'), buildPng(4, 2));
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'claude-artifact',
      indexUrl: 'https://claude.ai/artifact/index',
      summary: null,
      entries: [
        buildEntry({ slug: 'a', title: 'First draft', notes: [{ label: 'Draft', value: 'First notes' }] }),
        buildEntry({ slug: 'b' }),
        buildEntry({
          slug: 'a',
          version: 2,
          title: 'Second draft',
          shot: 'shots/a-v2.png',
          notes: [{ label: 'Draft', value: 'Second notes' }],
        }),
      ],
    });
    const out = path.join(setDir, 'out', 'index.html');

    const result = await render(setDir, out);

    const page = await readFile(out, 'utf8');
    expect(result).toEqual({
      ok: true,
      command: 'render',
      path: out,
      bytes: Buffer.byteLength(page, 'utf8'),
      cards: 2,
      title: 'Set',
      indexUrl: 'https://claude.ai/artifact/index',
      missingShots: [],
    });
    expect(page).toContain('Second draft');
    expect(page).not.toContain('First draft');
    expect(page).toContain('<dd>Second notes</dd>');
    expect(page).not.toContain('First notes');
    expect(page).toContain('data:image/png;base64,');
  });

  it("renders the manifest's summary", async () => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'claude-artifact',
      indexUrl: null,
      summary: { shared: 'Same data.', changes: null, try: [] },
      entries: [buildEntry({ slug: 'a' })],
    });

    await render(setDir, path.join(setDir, 'index.html'));

    expect(await readFile(path.join(setDir, 'index.html'), 'utf8')).toContain('<dt>Shared</dt><dd>Same data.</dd>');
  });

  it('renders the placeholder for a recorded screenshot missing from disk and reports it', async () => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'claude-artifact',
      indexUrl: null,
      summary: null,
      entries: [buildEntry({ slug: 'a', shot: 'shots/a-v1.png' })],
    });

    const result = await render(setDir, path.join(setDir, 'index.html'));

    expect(result).toMatchObject({ ok: true, missingShots: ['a'] });
    expect(await readFile(path.join(setDir, 'index.html'), 'utf8')).toContain('No screenshot for v1');
  });

  it('warns about a page over the warning threshold', async () => {
    const setDir = await makeSetDirWithShotOfSize(Math.ceil((PAGE_WARN_BYTES * 3) / 4) + 1000);

    const result = await render(setDir, path.join(setDir, 'index.html'));

    expect(result).toMatchObject({
      ok: true,
      warning: expect.stringMatching(/approaching the 16000000-byte artifact cap/),
    });
  });

  it('refuses a page over the artifact cap without writing it', async () => {
    const setDir = await makeSetDirWithShotOfSize(Math.ceil((PAGE_LIMIT_BYTES * 3) / 4) + 1000);

    const result = await render(setDir, path.join(setDir, 'index.html'));

    expect(result).toMatchObject({ ok: false, error: 'page-too-large' });
    await expect(readFile(path.join(setDir, 'index.html'), 'utf8')).rejects.toThrow(/ENOENT/);
  });

  it('writes the static page with the set verdicts for a target other than claude-artifact and local', async () => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'acme-pages',
      indexUrl: null,
      summary: null,
      entries: [buildEntry({ slug: 'a', url: 'https://pages.example.com/a' })],
    });
    const verdict: Verdict = { rejected: true, rank: null, winner: false, updatedAt: '2026-10-03T02:00:00Z' };
    await writeFile(path.join(setDir, 'verdicts.json'), JSON.stringify({ a: verdict }), 'utf8');

    const result = await render(setDir, path.join(setDir, 'index.html'));

    const page = await readFile(path.join(setDir, 'index.html'), 'utf8');
    expect(result).toMatchObject({ ok: true, cards: 1 });
    expect(page).toContain(`<main data-verdict-store="${STATIC_VERDICT_STORE}">`);
    expect(page).toContain(JSON.stringify({ a: verdict }));
    expect(page).toContain('href="https://pages.example.com/a"');
  });

  it('writes the static page without verdicts when the set has no verdict file', async () => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'acme-pages',
      indexUrl: null,
      summary: null,
      entries: [buildEntry({ slug: 'a' })],
    });

    await render(setDir, path.join(setDir, 'index.html'));

    expect(await readFile(path.join(setDir, 'index.html'), 'utf8')).toContain(`id="${VERDICTS_DATA_ID}">{}</script>`);
  });

  it.each(['claude-artifact', 'local'])('writes the page without embedded verdicts for a %s set', async (target) => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target,
      indexUrl: null,
      summary: null,
      entries: [buildEntry({ slug: 'a' })],
    });
    await writeFile(path.join(setDir, 'verdicts.json'), 'not json', 'utf8');

    await render(setDir, path.join(setDir, 'index.html'));

    const page = await readFile(path.join(setDir, 'index.html'), 'utf8');
    expect(page).toBe(
      renderIndexPage({ title: 'Set', summary: null, cards: [{ entry: buildEntry({ slug: 'a' }), shot: null }] }),
    );
  });

  it('refuses a static page whose verdict file cannot be parsed, without writing it', async () => {
    const setDir = makeSetDir();
    await writeManifestFile(setDir, {
      title: 'Set',
      target: 'acme-pages',
      indexUrl: null,
      summary: null,
      entries: [buildEntry({ slug: 'a' })],
    });
    await writeFile(path.join(setDir, 'verdicts.json'), 'not json', 'utf8');

    const result = await render(setDir, path.join(setDir, 'index.html'));

    expect(result).toMatchObject({ ok: false, error: 'invalid-verdicts' });
    await expect(readFile(path.join(setDir, 'index.html'), 'utf8')).rejects.toThrow(/ENOENT/);
  });

  it('refuses a set without a manifest', async () => {
    const setDir = makeSetDir();

    await expect(render(setDir, path.join(setDir, 'index.html'))).resolves.toMatchObject({
      ok: false,
      error: 'manifest-not-found',
    });
  });
});

// region | Helpers

/** Builds a manifest entry, overriding the fixed defaults with `fields`. */
function buildEntry(fields: Partial<ManifestEntry> & { slug: string }): ManifestEntry {
  return {
    number: 1,
    version: 1,
    registeredAt: NOW.toISOString(),
    title: `Prototype ${fields.slug}`,
    url: `https://claude.ai/artifact/${fields.slug}`,
    source: null,
    lens: null,
    inputs: [],
    description: null,
    notes: [],
    shot: null,
    ...fields,
  };
}

/** Creates an empty set directory. */
function makeSetDir(): string {
  return makeScratchDir('index-prototypes-render-');
}

/** Creates a set with one prototype whose stored screenshot is `size` bytes. */
async function makeSetDirWithShotOfSize(size: number): Promise<string> {
  const setDir = makeSetDir();
  await mkdir(path.join(setDir, 'shots'), { recursive: true });
  await writeFile(path.join(setDir, 'shots', 'a-v1.png'), Buffer.alloc(size));
  await writeManifestFile(setDir, {
    title: 'Set',
    target: 'claude-artifact',
    indexUrl: null,
    summary: null,
    entries: [buildEntry({ slug: 'a', shot: 'shots/a-v1.png' })],
  });
  return setDir;
}

/** Runs the render command. */
async function render(setDir: string, out: string) {
  return runIndexPrototypes({ argv: ['render', '--set-dir', setDir, '--out', out], now: NOW });
}

/** Writes `manifest` as the set's manifest file. */
async function writeManifestFile(setDir: string, manifest: Manifest): Promise<void> {
  await writeFile(path.join(setDir, 'manifest.json'), JSON.stringify(manifest), 'utf8');
}

// endregion | Helpers
