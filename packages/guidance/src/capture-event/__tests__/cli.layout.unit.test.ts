import { readFile, writeFile } from 'node:fs/promises';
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
import { registerKbStore } from '../../test-utils/register-kb-store.ts';
import { snapshotStoreFiles } from '../../test-utils/snapshot-store-files.ts';
import { runCapture } from '../cli.ts';
import { makeStore } from '../test-utils/make-store.ts';
import { NO_REMOTE_GIT } from '../test-utils/no-remote-git.ts';
import { NOW } from '../test-utils/now.ts';
import type { CaptureSuccess } from '../types.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];
const MISSING_ID = '01HZZZZZZZZZZZZZZZZZZZZZZY';

describe(runCapture, () => {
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

/**
 * Builds a working directory whose git adapter lists a single named remote, from which `resolveRepo` derives an
 * `owner/name`.
 */
function buildRepoWithRemote(url: string): { cwd: string; git: SharedGit } {
  return { cwd: '/tmp/capture-cli-repo', git: makeFakeGit({ remotes: [{ name: 'origin', url }] }) };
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
