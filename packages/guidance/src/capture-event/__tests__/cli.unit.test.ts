import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { renderNote } from '@williamthorsen/kb/note-io';
import { renderEvent } from '@williamthorsen/kb/records';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import type { SharedGit } from '../../shared/git.ts';
import { createKbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { makeBodyStream } from '../../test-utils/make-body-stream.ts';
import { makeFakeGit } from '../../test-utils/make-fake-git.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { registerKbStore } from '../../test-utils/register-kb-store.ts';
import { snapshotStoreFiles } from '../../test-utils/snapshot-store-files.ts';
import { parseArgs, runCapture } from '../cli.ts';
import { makeStore } from '../test-utils/make-store.ts';
import { NO_REMOTE_GIT } from '../test-utils/no-remote-git.ts';
import { NOW } from '../test-utils/now.ts';
import type { CaptureSuccess } from '../types.ts';

const ID = '01HZZZZZZZZZZZZZZZZZZZZZZZZ';
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];
const MISSING_ID = '01HZZZZZZZZZZZZZZZZZZZZZZY';

describe(parseArgs, () => {
  it('parses every value-bearing flag in long form', () => {
    const parsed = parseArgs([
      '--store',
      'codeassembly',
      '--summary',
      'A summary',
      '--skill',
      'kb-retrieve',
      '--model',
      'claude-opus-4-8',
      '--harness',
      'claude',
      '--tags',
      'one, two,three',
      '--impact',
      'high',
    ]);

    expect(parsed).toEqual({
      store: 'codeassembly',
      summary: 'A summary',
      skill: 'kb-retrieve',
      model: 'claude-opus-4-8',
      harness: 'claude',
      tags: ['one', 'two', 'three'],
      impact: 'high',
      amend: null,
      shared: false,
    });
  });

  it('parses --shared, defaulting to false', () => {
    expect(parseArgs(['--summary', 'x', '--shared']).shared).toBe(true);
    expect(parseArgs(['--summary', 'x']).shared).toBe(false);
  });

  it('parses --amend', () => {
    const parsed = parseArgs(['--summary', 'x', '--amend', ID]);
    expect(parsed.amend).toBe(ID);
  });

  it('leaves amend null when omitted', () => {
    const parsed = parseArgs(['--summary', 'x']);
    expect(parsed.amend).toBeNull();
  });

  it('rejects an --amend id that is not a bare filename stem', () => {
    expect(() => parseArgs(['--summary', 'x', '--amend', '../escape'])).toThrow(/bare filename stem/);
  });

  it('leaves the store null and optional flags null or empty when omitted', () => {
    const parsed = parseArgs(['--summary', 'Noticed']);

    expect(parsed.store).toBeNull();
    expect(parsed.skill).toBeNull();
    expect(parsed.model).toBeNull();
    expect(parsed.harness).toBeNull();
    expect(parsed.tags).toEqual([]);
    expect(parsed.impact).toBeNull();
  });

  it('throws on an out-of-enum --impact', () => {
    expect(() => parseArgs(['--summary', 'x', '--impact', 'urgent'])).toThrow(/--impact must be one of/);
  });

  it('throws when --summary is missing', () => {
    expect(() => parseArgs(['--store', 'codeassembly'])).toThrow(/--summary is required/);
  });

  it('rejects the retired --type flag as unknown', () => {
    expect(() => parseArgs(['--type', 'observation', '--summary', 'x'])).toThrow(/unknown flag/);
  });

  it('rejects the retired --correction flag as unknown', () => {
    expect(() => parseArgs(['--correction', 'Do it differently', '--summary', 'x'])).toThrow(/unknown flag/);
  });

  it('throws on an unknown flag', () => {
    expect(() => parseArgs(['--bogus', 'x'])).toThrow(/unknown flag/);
  });

  it('binds an inline =value verbatim even when it begins with --', () => {
    expect(parseArgs(['--summary', 'x', '--skill=--odd-skill']).skill).toBe('--odd-skill');
  });

  it('rejects an empty value for an optional flag rather than writing an empty field', () => {
    expect(() => parseArgs(['--summary', 'x', '--skill='])).toThrow(/--skill requires a value/);
  });

  it('rejects an empty --store rather than deferring the failure to store resolution', () => {
    expect(() => parseArgs(['--summary', 'x', '--store='])).toThrow(/--store requires a value/);
  });

  it('rejects an unexpected positional argument', () => {
    expect(() => parseArgs(['--summary', 'x', 'stray'])).toThrow(/unexpected argument/);
  });
});

describe(runCapture, () => {
  it('writes recordType: event and returns a ULID id and second-precision capturedAt', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(result.capturedAt).toBe('2026-06-04T06:57:22Z');
    expect(result.store).toBe('codeassembly');
    const written = await readFile(result.path, 'utf8');
    expect(written).toMatch(/^recordType: event$/m);
    expect(written).not.toMatch(/^type:/m);
    expect(written).toContain('summary: Noticed a thing');
    expect(written).toContain('session: session-xyz');
    expect(written).toContain('repo: williamthorsen/codeassembly');
    expect(written).not.toMatch(/^harness:/m);
  });

  it('captures an event without a session field when the harness does not expose a session id', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: {},
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).not.toMatch(/^session:/m);
    expect(written).toContain('summary: Noticed a thing');
  });

  it('treats a blank session id as a missing one', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: '' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).not.toMatch(/^session:/m);
  });

  it('amends an event stored with an empty session, dropping the empty field', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    await mkdir(join(storePath, 'content', 'events'), { recursive: true });
    await writeFile(
      join(storePath, 'content', 'events', `${ID}.md`),
      `---\nrecordType: event\nid: ${ID}\ncaptured-at: 2026-06-04T06:57:22Z\nsession: ''\ncwd: /tmp/work\nsummary: Original summary\nharness: rovo\n---\n\nOriginal body.\n`,
      'utf8',
    );

    const amended = await runCapture({
      git: NO_REMOTE_GIT,
      argv: ['--store', '@default', '--amend', ID, '--summary', 'Corrected summary'],
      stdin: makeBodyStream('Corrected body.'),
      cwd: '/tmp/different-cwd',
      env: {},
      now: NOW,
      home,
    });

    expect(amended.ok).toBe(true);
    if (!amended.ok) return;

    const written = await readFile(amended.path, 'utf8');
    expect(written).not.toMatch(/^session:/m);
    expect(written).toContain('summary: Corrected summary');
    expect(written).toContain('harness: rovo');
    expect(written).toContain('cwd: /tmp/work');
  });

  it('writes the impact field when --impact is supplied', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing', '--impact', 'high'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).toMatch(/^impact: high$/m);
  });

  it('writes the harness field when --harness is supplied', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing', '--harness', 'claude'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).toMatch(/^harness: claude$/m);
  });

  it('resolves repo via the first-remote fallback when origin is absent', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git', 'upstream');

    const result = await runCapture({
      argv: ['--store', '@default', '--summary', 'Noticed a thing'],
      stdin: makeBodyStream('Body text.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).toContain('repo: williamthorsen/codeassembly');
  });

  it('writes an event with repo absent when cwd does not have a git remote', async () => {
    const { home } = await makeStore('codeassembly');
    const bareDir = makeScratchDir('capture-cli-norepo-');

    const result = await runCapture({
      git: NO_REMOTE_GIT,
      argv: ['--store', '@default', '--summary', 'Noticed a thing'],
      stdin: makeBodyStream('Body text.'),
      cwd: bareDir,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = await readFile(result.path, 'utf8');
    expect(written).not.toMatch(/^repo:/m);
  });

  it('returns invalid-args when a required flag is missing', async () => {
    const { home } = await makeStore('codeassembly');

    const result = await runCapture({
      git: NO_REMOTE_GIT,
      argv: ['--store', 'codeassembly'],
      stdin: makeBodyStream(''),
      cwd: '/tmp/elsewhere',
      env: {},
      now: NOW,
      home,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('invalid-args');
    }
  });

  it('amends an event, editing content while preserving provenance and unsupplied fields', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const created = await runCapture({
      argv: ['--store', '@default', '--summary', 'Original summary', '--tags', 'one', '--impact', 'high'],
      stdin: makeBodyStream('Original body.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-original' },
      now: NOW,
      home,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const amended = await runCapture({
      git: NO_REMOTE_GIT,
      argv: ['--store', '@default', '--amend', created.id, '--summary', 'Corrected summary'],
      stdin: makeBodyStream('Corrected body.'),
      cwd: '/tmp/different-cwd',
      env: { CLAUDE_CODE_SESSION_ID: 'session-later' },
      now: new Date('2027-01-01T00:00:00.000Z'),
      home,
    });

    expect(amended.ok).toBe(true);
    if (!amended.ok) return;

    expect(amended.id).toBe(created.id);
    expect(amended.capturedAt).toBe(created.capturedAt);

    const written = await readFile(amended.path, 'utf8');
    expect(written).toContain('summary: Corrected summary');
    expect(written).toContain('Corrected body.');
    expect(written).not.toContain('Original body.');

    // Provenance comes from the original capture, not the amending invocation.
    expect(written).toContain(`captured-at: ${created.capturedAt}`);
    expect(written).toContain('session: session-original');
    expect(written).toContain(`cwd: ${repo}`);
    expect(written).toContain('repo: williamthorsen/codeassembly');

    // Curatorial fields that the amend did not restate keep their existing values.
    expect(written).toMatch(/^tags: \[one\]$/m);
    expect(written).toMatch(/^impact: high$/m);
  });

  it('overrides curatorial fields on amend only when their flag is supplied', async () => {
    const { home } = await makeStore('codeassembly');
    const { cwd: repo, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const created = await runCapture({
      argv: ['--store', '@default', '--summary', 'Original', '--tags', 'one', '--impact', 'high'],
      stdin: makeBodyStream('Body.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-original' },
      now: NOW,
      home,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const amended = await runCapture({
      argv: ['--store', '@default', '--amend', created.id, '--summary', 'Original', '--tags', 'two', '--impact', 'low'],
      stdin: makeBodyStream('Body.'),
      cwd: repo,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-original' },
      now: NOW,
      home,
    });

    expect(amended.ok).toBe(true);
    if (!amended.ok) return;

    const written = await readFile(amended.path, 'utf8');
    expect(written).toMatch(/^tags: \[two\]$/m);
    expect(written).toMatch(/^impact: low$/m);
  });

  it('returns amend-not-found when the target event does not exist', async () => {
    const { home } = await makeStore('codeassembly');

    const result = await runCapture({
      git: NO_REMOTE_GIT,
      argv: ['--store', '@default', '--amend', ID, '--summary', 'x'],
      stdin: makeBodyStream('body'),
      cwd: '/tmp/elsewhere',
      env: {},
      now: NOW,
      home,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('amend-not-found');
    }
  });
});

describe('runCapture in each store layout', () => {
  it('writes the same legacy event that the event renderer produces', async () => {
    const { storePath, home } = await makeStore('codeassembly');
    const { cwd, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: CAPTURE_ARGV,
      stdin: makeBodyStream('Body text.\n'),
      cwd,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path).toBe(join(storePath, 'content', 'events', `${result.id}.md`));
    const rendered = renderEvent({
      recordType: 'event',
      id: result.id,
      capturedAt: '2026-06-04T06:57:22Z',
      session: 'session-xyz',
      cwd,
      summary: 'Noticed a thing',
      tags: ['one'],
      addressedBy: [],
      impact: 'high',
      extra: { repo: 'williamthorsen/codeassembly', skill: 'kb-retrieve', model: 'claude-opus-4-8', harness: 'claude' },
      body: 'Body text.\n',
    });
    expect(await readFile(result.path, 'utf8')).toBe(renderNote(rendered.fields, rendered.body));
  });

  it.each(LAYOUTS)('writes a %s record that the store reads back as the captured observation', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const { cwd, git } = buildRepoWithRemote('git@github.com:williamthorsen/codeassembly.git');

    const result = await runCapture({
      argv: CAPTURE_ARGV,
      stdin: makeBodyStream('Body text.\n'),
      cwd,
      git,
      env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.capturedAt).toBe('2026-06-04T06:57:22Z');
    const observation = await (await openKbStore({ root })).getObservation(result.id);
    expect(observation).toMatchObject({
      createdAt: '2026-06-04T06:57:22Z',
      title: 'Noticed a thing',
      session: 'session-xyz',
      cwd,
      tags: ['one'],
      impact: 'high',
      extra: { repo: 'williamthorsen/codeassembly', skill: 'kb-retrieve', model: 'claude-opus-4-8', harness: 'claude' },
    });
    expect(observation === undefined ? undefined : join(root, observation.path)).toBe(result.path);
  });

  it('names the memex type and fields in a memex record', async () => {
    const { home } = await makeLayoutStore('memex');

    const result = await runCapture({
      argv: CAPTURE_ARGV,
      stdin: makeBodyStream('Body text.\n'),
      cwd: '/tmp/capture-cli-repo',
      git: NO_REMOTE_GIT,
      env: {},
      now: NOW,
      home,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const written = await readFile(result.path, 'utf8');
    expect(written).toMatch(/^record-type: observation$/m);
    expect(written).toMatch(/^created-at: 2026-06-04T06:57:22Z$/m);
    expect(written).toMatch(/^title: Noticed a thing$/m);
    expect(written).not.toMatch(/^(recordType|captured-at|summary):/m);
  });

  it.each(LAYOUTS)('amends a %s record in place, keeping its file and its provenance', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const created = await captureInto(home);

    const amended = await runCapture({
      argv: ['--store', '@default', '--amend', created.id, '--summary', 'Corrected summary', '--impact', 'low'],
      stdin: makeBodyStream('Corrected body.\n'),
      cwd: '/tmp/different-cwd',
      git: NO_REMOTE_GIT,
      env: { CLAUDE_CODE_SESSION_ID: 'session-later' },
      now: new Date('2027-01-01T00:00:00.000Z'),
      home,
    });

    expect(amended).toEqual({ ...created, ok: true });
    const observation = await (await openKbStore({ root })).getObservation(created.id);
    expect(observation).toMatchObject({
      createdAt: created.capturedAt,
      title: 'Corrected summary',
      session: 'session-xyz',
      cwd: '/tmp/capture-cli-repo',
      tags: ['one'],
      impact: 'low',
      body: 'Corrected body.\n',
    });
  });

  it.each(LAYOUTS)('reports amend-not-found for an id that a %s store does not contain', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const before = await snapshotStoreFiles(root);

    const result = await runCapture({
      argv: ['--store', '@default', '--amend', MISSING_ID, '--summary', 'x'],
      stdin: makeBodyStream('body'),
      cwd: '/tmp/elsewhere',
      git: NO_REMOTE_GIT,
      env: {},
      now: NOW,
      home,
    });

    expect(result).toEqual({
      ok: false,
      error: 'amend-not-found',
      message:
        layout === 'memex'
          ? `could not find an observation with the id ${MISSING_ID} in store "codeassembly"`
          : `could not find an event to amend at ${join(root, 'content', 'events', `${MISSING_ID}.md`)}`,
    });
    expect(await snapshotStoreFiles(root)).toEqual(before);
  });

  it.each(LAYOUTS)('reports amend-parse for a %s record that does not read as an observation', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const created = await captureInto(home);
    await writeFile(created.path, (await readFile(created.path, 'utf8')).replace(/^cwd: .*\n/m, ''), 'utf8');
    const before = await snapshotStoreFiles(root);

    const result = await runCapture({
      argv: ['--store', '@default', '--amend', created.id, '--summary', 'x'],
      stdin: makeBodyStream('body'),
      cwd: '/tmp/elsewhere',
      git: NO_REMOTE_GIT,
      env: {},
      now: NOW,
      home,
    });

    expect(result).toMatchObject({ ok: false, error: 'amend-parse' });
    expect(result.ok ? '' : result.message).toContain('missing required field: cwd');
    expect(await snapshotStoreFiles(root)).toEqual(before);
  });

  it.each(LAYOUTS)('reports a %s record that kb refuses as schema-validation and writes nothing', async (layout) => {
    const { root, home } = await makeLayoutStore(layout);
    const before = await snapshotStoreFiles(root);

    const result = await runCapture({
      argv: CAPTURE_ARGV,
      stdin: makeBodyStream('Body text.'),
      cwd: '',
      git: NO_REMOTE_GIT,
      env: {},
      now: NOW,
      home,
    });

    expect(result).toMatchObject({ ok: false, error: 'schema-validation', errors: ['missing required field: cwd'] });
    expect(await snapshotStoreFiles(root)).toEqual(before);
  });
});

// region | Helpers

const CAPTURE_ARGV = [
  '--store',
  '@default',
  '--summary',
  'Noticed a thing',
  '--tags',
  'one',
  '--impact',
  'high',
  '--skill',
  'kb-retrieve',
  '--model',
  'claude-opus-4-8',
  '--harness',
  'claude',
];

/** Builds a working directory whose git adapter lists a single named remote, from which `resolveRepo` derives an `owner/name`. */
function buildRepoWithRemote(url: string, name = 'origin'): { cwd: string; git: SharedGit } {
  return { cwd: '/tmp/capture-cli-repo', git: makeFakeGit({ remotes: [{ name, url }] }) };
}

/** Captures an observation with the shared fixture argv into the default store that `home` registers. */
async function captureInto(home: string): Promise<CaptureSuccess> {
  const result = await runCapture({
    argv: CAPTURE_ARGV,
    stdin: makeBodyStream('Original body.\n'),
    cwd: '/tmp/capture-cli-repo',
    git: NO_REMOTE_GIT,
    env: { CLAUDE_CODE_SESSION_ID: 'session-xyz' },
    now: NOW,
    home,
  });
  if (!result.ok) {
    throw new Error(`fixture capture failed: ${result.message}`);
  }
  return result;
}

/** Creates an empty store of `layout` and a scratch home that registers it as the default store. */
async function makeLayoutStore(layout: StoreLayout): Promise<{ root: string; home: string }> {
  const { root } = await createKbStoreFixture({ layout, records: [] });
  return { root, home: await registerKbStore({ name: 'codeassembly', storePath: root }) };
}

// endregion | Helpers
