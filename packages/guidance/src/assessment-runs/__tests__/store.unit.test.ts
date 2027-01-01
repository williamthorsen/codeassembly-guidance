import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { buildRecordPath, listScopeRecords, resolveRunStore, toHomeForm, writeRecordFile } from '../store.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

describe(buildRecordPath, () => {
  it('places a record by repository, kind, encoded scope, and time', () => {
    expect(buildRecordPath('/kb', buildRunRecord())).toBe(
      '/kb/content/assessment-runs/owner/repo/code-health/packages%2Fguidance/20270101-152627Z.json',
    );
  });

  it('gives the whole repository and scopes that look alike directories of their own', () => {
    const directories = ['.', '_root', 'a/b', 'a--b'].map((scope) =>
      path.dirname(buildRecordPath('/kb', buildRunRecord({ scope }))),
    );
    expect(new Set(directories).size).toBe(4);
    expect(directories[0]).toMatch(/\/%2E$/);
  });
});

describe(resolveRunStore, () => {
  it('resolves the store that the global preferences name through the registry', async () => {
    const home = await makeHome({
      store: 'assessment-records',
      registry: 'kbs:\n  assessment-records:\n    path: /kb\n',
    });
    expect(await resolveRunStore(home)).toEqual({ ok: true, name: 'assessment-records', path: '/kb' });
  });

  it('refuses an unset preference, an unregistered name, and a read-only store', async () => {
    const unset = await makeHome({ registry: 'kbs: {}\n' });
    const unknown = await makeHome({ store: 'missing', registry: 'kbs: {}\n' });
    const readonly = await makeHome({
      store: 'assessment-records',
      registry: 'kbs:\n  assessment-records:\n    path: /kb\n    readonly: true\n',
    });
    const errors = await Promise.all([unset, unknown, readonly].map(async (home) => resolveRunStore(home)));
    expect(errors.map((outcome) => (outcome.ok ? 'ok' : outcome.error))).toEqual([
      'store-not-configured',
      'unknown-store',
      'readonly-store',
    ]);
  });
});

describe('resolveRunStore in read mode', () => {
  it('resolves a read-only store', async () => {
    const home = await makeHome({
      store: 'assessment-records',
      registry: 'kbs:\n  assessment-records:\n    path: /kb\n    readonly: true\n',
    });
    expect(await resolveRunStore(home, 'read')).toEqual({ ok: true, name: 'assessment-records', path: '/kb' });
  });
});

describe(listScopeRecords, () => {
  it('decodes each scope key and returns its newest valid record, warning about a newer unparsable one', () => {
    const store = makeScratchDir('assessment-runs-list-');
    const older = buildRunRecord({ time: '2026-06-01T00:00:00Z' });
    const newer = buildRunRecord({ time: '2026-09-01T00:00:00Z' });
    const root = buildRunRecord({ scope: '.', time: '2026-07-01T00:00:00Z' });
    for (const record of [older, newer, root]) writeRecordFile(buildRecordPath(store, record), record);
    const broken = path.join(path.dirname(buildRecordPath(store, newer)), '20261201-000000Z.json');
    writeFileSync(broken, '{"schemaVersion": 1}');
    writeRecordFile(buildRecordPath(store, buildRunRecord({ kind: 'security' })), buildRunRecord({ kind: 'security' }));

    const scopes = listScopeRecords(store, 'owner/repo', 'code-health');

    expect(scopes.map(({ scope, newest }) => [scope, newest?.time])).toEqual([
      ['.', '2026-07-01T00:00:00Z'],
      ['packages/guidance', '2026-09-01T00:00:00Z'],
    ]);
    expect(scopes[1]?.warnings).toEqual([
      { code: 'record-unparseable', message: expect.stringContaining('20261201-000000Z.json') },
    ]);
  });

  it('returns nothing for a repository or kind without records', () => {
    expect(listScopeRecords(makeScratchDir('assessment-runs-list-'), 'owner/repo', 'code-health')).toEqual([]);
  });
});

describe(toHomeForm, () => {
  it('rewrites a path under the home directory and leaves another as given', () => {
    expect(toHomeForm('/home/me/ai-artifacts/f.md', '/home/me')).toBe('~/ai-artifacts/f.md');
    expect(toHomeForm('/home/meta/f.md', '/home/me')).toBe('/home/meta/f.md');
  });
});

describe(writeRecordFile, () => {
  it('writes a new file and refuses to overwrite it', () => {
    const file = path.join(makeScratchDir('assessment-runs-write-'), 'nested', 'record.json');
    const record = buildRunRecord();
    expect(writeRecordFile(file, record)).toBe(true);
    expect(writeRecordFile(file, buildRunRecord({ outcome: { findings: 9 } }))).toBe(false);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(record);
    expect(existsSync(file)).toBe(true);
  });
});

// region | Helpers

/** Creates a scratch home with a global preferences file, naming `store` when given, and the registry `registry`. */
async function makeHome(input: { store?: string; registry: string }): Promise<string> {
  const home = makeScratchDir('assessment-runs-home-');
  const agents = path.join(home, '.agents');
  await mkdir(agents, { recursive: true });
  await writeFile(path.join(agents, 'kb.yaml'), input.registry, 'utf8');
  const preferences = input.store === undefined ? '' : `assessment_records:\n  store: ${input.store}\n`;
  await writeFile(path.join(agents, 'preferences.yaml'), preferences, 'utf8');
  return home;
}

// endregion | Helpers
