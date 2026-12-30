import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { readNoteContent } from '@williamthorsen/kb/note-io';
import { parseEvent } from '@williamthorsen/kb/records';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { registerKbStore } from '../../test-utils/register-kb-store.ts';
import { snapshotStoreFiles } from '../../test-utils/snapshot-store-files.ts';
import { buildHelp, parseArgs, runUpdate } from '../cli.ts';

const EVENT_ID = '01HZCEVENTAAAAAAAAAAAAAAAA';
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];
// A ULID, which a memex store requires of an id.
const OBSERVATION_ID = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const MISSING_ID = '01HZZZZZZZZZZZZZZZZZZZZZZY';

/** Creates a temp event store plus an isolated home that registers it under `name` and marks it `default_kb`. */
async function makeStore(name: string): Promise<{ storePath: string; home: string }> {
  const storePath = makeScratchDir('update-events-store-');
  await mkdir(join(storePath, '.kb'), { recursive: true });

  const home = makeScratchDir('update-events-home-');
  await mkdir(join(home, '.agents'), { recursive: true });
  await writeFile(
    join(home, '.agents', 'kb.yaml'),
    `default_kb: ${name}\nkbs:\n  ${name}:\n    path: ${storePath}\n`,
    'utf8',
  );

  return { storePath, home };
}

/** Writes an event record under `content/events/{id}.md`, with optional extra frontmatter lines, returning its path. */
async function seedEvent(storePath: string, id: string, extraFields: string[] = []): Promise<string> {
  const dir = join(storePath, 'content', 'events');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${id}.md`);
  const front = [
    'recordType: event',
    `id: ${id}`,
    'captured-at: 2026-06-18T09:41:02Z',
    'session: session-abc',
    'cwd: /tmp/work',
    'summary: Noticed a thing',
    ...extraFields,
  ];
  await writeFile(path, `---\n${front.join('\n')}\n---\n\nBody.\n`, 'utf8');
  return path;
}

/** Re-reads a written event file and parses it back to a typed record, asserting it round-trips. */
async function readBackEvent(path: string): Promise<ReturnType<typeof parseEvent>> {
  const written = await readFile(path, 'utf8');
  const { fields, body } = readNoteContent(written);
  return parseEvent(fields, body);
}

describe(buildHelp, () => {
  it.each(['--store', '--add-addressed-by', '--add-tag', '--retag', '--set-impact', '--help'])('names %s', (flag) => {
    expect(buildHelp()).toContain(flag);
  });
});

describe(parseArgs, () => {
  it('parses an add-addressed-by invocation with a store and ids', () => {
    const parsed = parseArgs(['--store', 'codeassembly', '--add-addressed-by', '#849,#850', EVENT_ID]);
    expect(parsed).toEqual({
      operation: 'add-addressed-by',
      store: 'codeassembly',
      ids: [EVENT_ID],
      references: ['#849', '#850'],
    });
  });

  it('parses a retag invocation with multiple ids', () => {
    const parsed = parseArgs(['--store', 'codeassembly', '--retag', 'fix, observation', EVENT_ID, 'id-two']);
    expect(parsed).toEqual({
      operation: 'retag',
      store: 'codeassembly',
      ids: [EVENT_ID, 'id-two'],
      tags: ['fix', 'observation'],
    });
  });

  it('parses an add-tag invocation, splitting and trimming the list', () => {
    const parsed = parseArgs(['--store', 'codeassembly', '--add-tag=obsolete, review', EVENT_ID]);
    expect(parsed).toEqual({
      operation: 'add-tag',
      store: 'codeassembly',
      ids: [EVENT_ID],
      tags: ['obsolete', 'review'],
    });
  });

  it('parses a set-impact invocation with multiple ids', () => {
    const parsed = parseArgs(['--store', 'codeassembly', '--set-impact', 'high', EVENT_ID, 'id-two']);
    expect(parsed).toEqual({
      operation: 'set-impact',
      store: 'codeassembly',
      ids: [EVENT_ID, 'id-two'],
      impact: 'high',
    });
  });

  it('accepts the inline --flag=value form', () => {
    const parsed = parseArgs(['--store=codeassembly', '--add-addressed-by=#849', EVENT_ID]);
    expect(parsed.store).toBe('codeassembly');
  });

  it('binds an inline =value verbatim even when it begins with --', () => {
    const parsed = parseArgs(['--store', 's', '--add-addressed-by=--weird-ref', EVENT_ID]);
    expect(parsed).toEqual({
      operation: 'add-addressed-by',
      store: 's',
      ids: [EVENT_ID],
      references: ['--weird-ref'],
    });
  });

  it('leaves store null when --store is omitted, deferring the refusal to the resolver', () => {
    const parsed = parseArgs(['--add-addressed-by', '#849', EVENT_ID]);
    expect(parsed.store).toBeNull();
  });

  it.each([
    { argv: ['--store', 's', EVENT_ID], pattern: /one operation flag is required/ },
    { argv: ['--store', 's', '--add-addressed-by', '#1', '--retag', 'fix', EVENT_ID], pattern: /mutually exclusive/ },
    {
      argv: ['--store', 's', '--add-addressed-by', '#1', '--set-impact', 'high', EVENT_ID],
      pattern: /mutually exclusive/,
    },
    { argv: ['--store', 's', '--add-tag', 'x', '--add-addressed-by', '#1', EVENT_ID], pattern: /mutually exclusive/ },
    { argv: ['--store', 's', '--add-tag', 'x', '--retag', 'y', EVENT_ID], pattern: /mutually exclusive/ },
    { argv: ['--store', 's', '--add-tag', 'x', '--set-impact', 'high', EVENT_ID], pattern: /mutually exclusive/ },
    { argv: ['--store', 's', '--add-tag', '', EVENT_ID], pattern: /--add-tag requires at least one tag/ },
    { argv: ['--store', 's', '--set-impact', 'urgent', EVENT_ID], pattern: /--set-impact must be one of/ },
    { argv: ['--store', 's', '--add-addressed-by', '#1'], pattern: /at least one event id/ },
    { argv: ['--store', 's', '--add-addressed-by', '', EVENT_ID], pattern: /at least one reference/ },
    { argv: ['--store', 's', '--bogus', 'x', EVENT_ID], pattern: /unknown flag/ },
    { argv: ['--store', '--add-addressed-by', '#1', EVENT_ID], pattern: /--store requires a value/ },
  ])('throws on $pattern', ({ argv, pattern }) => {
    expect(() => parseArgs(argv)).toThrow(pattern);
  });
});

describe(runUpdate, () => {
  it('marks an event addressed-by a reference, without injecting any assertion fields', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-addressed-by', '#849', EVENT_ID], home });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results).toEqual([{ ok: true, id: EVENT_ID, path }]);

    const written = await readFile(path, 'utf8');
    expect(written).not.toMatch(/^(title|created|updated):/m);

    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.addressedBy).toEqual(['#849']);
  });

  it('de-duplicates addressed-by across existing and new entries', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID, ["addressed-by: ['#789']"]);

    const result = await runUpdate({
      argv: ['--store', 'codeassembly', '--add-addressed-by', '#789,#999', EVENT_ID],
      home,
    });

    expect(result.ok).toBe(true);
    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.addressedBy).toEqual(['#789', '#999']);
  });

  it('retags an event, replacing its tags', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID, ['tags: [old]']);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--retag', 'fix,observation', EVENT_ID], home });

    expect(result.ok).toBe(true);
    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.tags).toEqual(['fix', 'observation']);
  });

  it('adds tags to an event, keeping its existing tags and canonicalizing the added ones', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    await writeFile(join(storePath, '.kb', 'tag-aliases.yaml'), 'aliases:\n  obsolete: [stale]\n', 'utf8');
    const path = await seedEvent(storePath, EVENT_ID, ['tags: [fix, observation]']);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-tag', 'stale', EVENT_ID], home });

    expect(result.ok).toBe(true);
    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.tags).toEqual(['fix', 'observation', 'obsolete']);
  });

  it('leaves the file untouched when every added tag is already present', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID, ['tags: [fix, obsolete]']);
    const before = await readFile(path, 'utf8');
    const { ino } = await stat(path);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-tag', 'obsolete', EVENT_ID], home });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results).toEqual([{ ok: true, id: EVENT_ID, path }]);
    expect(await readFile(path, 'utf8')).toBe(before);
    expect((await stat(path)).ino).toBe(ino);
  });

  it('sets impact on a previously unrated event', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--set-impact', 'high', EVENT_ID], home });

    expect(result.ok).toBe(true);
    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.impact).toBe('high');
  });

  it('replaces a prior impact value', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID, ['impact: low']);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--set-impact', 'critical', EVENT_ID], home });

    expect(result.ok).toBe(true);
    const parsed = await readBackEvent(path);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.impact).toBe('critical');
  });

  it('reports per-event success and failure across a mixed batch', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const goodPath = await seedEvent(storePath, EVENT_ID);
    const missingId = '01HZCEVENTBBBBBBBBBBBBBBBB';

    const result = await runUpdate({
      argv: ['--store', 'codeassembly', '--add-addressed-by', '#849', EVENT_ID, missingId],
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toEqual({ ok: true, id: EVENT_ID, path: goodPath });
    expect(result.results[1]?.ok).toBe(false);
    const failure = result.results[1];
    if (failure === undefined || failure.ok) return;
    expect(failure.error).toBe('not-found');

    const parsed = await readBackEvent(goodPath);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.record.addressedBy).toEqual(['#849']);
  });

  it('rejects an id containing a path separator as invalid-id', async () => {
    const { home } = await makeStore('codeassembly');

    const result = await runUpdate({
      argv: ['--store', 'codeassembly', '--add-addressed-by', '#849', '../escape'],
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results[0]?.ok).toBe(false);
    const failure = result.results[0];
    if (failure === undefined || failure.ok) return;
    expect(failure.error).toBe('invalid-id');
  });

  it('returns missing-store when --store is omitted', async () => {
    const { home } = await makeStore('codeassembly');

    const result = await runUpdate({ argv: ['--add-addressed-by', '#849', EVENT_ID], home });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('missing-store');
  });

  it('returns store-not-registered for an unknown store', async () => {
    const { home } = await makeStore('codeassembly');

    const result = await runUpdate({ argv: ['--store', 'ghost', '--add-addressed-by', '#849', EVENT_ID], home });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('store-not-registered');
  });

  it('writes an edited event that still validates as an event record', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const path = await seedEvent(storePath, EVENT_ID);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-addressed-by', '#849', EVENT_ID], home });
    expect(result.ok).toBe(true);

    const written = await readFile(path, 'utf8');
    const { fields, body } = readNoteContent(written);
    expect(parseEvent(fields, body).ok).toBe(true);
  });
});

describe('runUpdate in each store layout', () => {
  it.each(LAYOUTS)('edits a %s observation through every operation', async (layout) => {
    const { root, home, path } = await makeLayoutStore(layout);
    const run = (operation: string[]) =>
      runUpdate({ argv: ['--store', 'codeassembly', ...operation, OBSERVATION_ID], home });

    for (const operation of [
      ['--add-tag', 'review'],
      ['--retag', 'fix, review'],
      ['--add-addressed-by', '#849'],
      ['--set-impact', 'high'],
    ]) {
      expect(await run(operation)).toMatchObject({ ok: true, results: [{ ok: true, id: OBSERVATION_ID, path }] });
    }

    const observation = await (await openKbStore({ root })).getObservation(OBSERVATION_ID);
    expect(observation).toMatchObject({
      title: 'Noticed a thing',
      createdAt: '2026-06-18T09:41:02Z',
      tags: ['fix', 'review'],
      addressedBy: ['#849'],
      impact: 'high',
      body: 'Body.\n',
    });
  });

  it.each(LAYOUTS)('does not rewrite a %s observation that the operation leaves unchanged', async (layout) => {
    const { root, home, path } = await makeLayoutStore(layout);
    const before = await snapshotStoreFiles(root);
    const { mtimeMs } = await stat(path);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-tag', 'fix', OBSERVATION_ID], home });

    expect(result).toMatchObject({ ok: true, results: [{ ok: true, path }] });
    expect(await snapshotStoreFiles(root)).toEqual(before);
    expect((await stat(path)).mtimeMs).toBe(mtimeMs);
  });

  it('reports the path of a memex record whose file name leads with a slug', async () => {
    const { root, home, path } = await makeLayoutStore('memex');
    const slugged = join(dirname(path), `noticed-a-thing--${OBSERVATION_ID}.md`);
    await rename(path, slugged);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-tag', 'review', OBSERVATION_ID], home });

    expect(result).toMatchObject({ ok: true, results: [{ ok: true, path: slugged }] });
    const observation = await (await openKbStore({ root })).getObservation(OBSERVATION_ID);
    expect(observation?.tags).toEqual(['fix', 'review']);
  });

  it.each(LAYOUTS)('reports not-found for an id that a %s store does not contain, writing nothing', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const before = await snapshotStoreFiles(root);

    const result = await runUpdate({ argv: ['--store', 'codeassembly', '--add-tag', 'review', MISSING_ID], home });

    const message =
      layout === 'memex'
        ? `could not find an observation with the id ${MISSING_ID} in store "codeassembly"`
        : `could not find an event at ${join(root, 'content', 'events', `${MISSING_ID}.md`)}`;
    expect(result).toMatchObject({ ok: true, results: [{ ok: false, id: MISSING_ID, error: 'not-found', message }] });
    expect(await snapshotStoreFiles(root)).toEqual(before);
  });

  it.each(LAYOUTS)(
    'reports parse for a %s record that does not read as an observation, writing nothing',
    async (layout) => {
      const { root, home, path } = await makeLayoutStore(layout);
      await writeFile(path, (await readFile(path, 'utf8')).replace(/^cwd: .*\n/m, ''), 'utf8');
      const before = await snapshotStoreFiles(root);

      const result = await runUpdate({
        argv: ['--store', 'codeassembly', '--add-tag', 'review', OBSERVATION_ID],
        home,
      });

      expect(result).toMatchObject({
        ok: true,
        results: [{ ok: false, id: OBSERVATION_ID, error: 'parse', message: expect.stringContaining('cwd') }],
      });
      expect(await snapshotStoreFiles(root)).toEqual(before);
    },
  );
});

// region | Helpers

/**
 * Creates a store of `layout` that contains one observation tagged `fix`, and a scratch home that registers the store
 * as the default, and returns the observation's absolute path.
 */
async function makeLayoutStore(layout: StoreLayout): Promise<{ root: string; home: string; path: string }> {
  const fixture = await createKbStoreFixture({
    layout,
    records: [
      {
        key: 'observation',
        kind: 'observation',
        observation: {
          id: OBSERVATION_ID,
          createdAt: '2026-06-18T09:41:02Z',
          session: 'session-abc',
          cwd: '/tmp/work',
          title: 'Noticed a thing',
          tags: ['fix'],
          addressedBy: [],
          extra: {},
          body: 'Body.\n',
        },
      },
    ],
  });
  const path = fixture.paths.get('observation');
  if (path === undefined) {
    throw new Error('the fixture did not write its observation');
  }
  return { root: fixture.root, home: await registerKbStore({ name: 'codeassembly', storePath: fixture.root }), path };
}

// endregion | Helpers
