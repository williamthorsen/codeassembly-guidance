import { describe, expect, it } from 'vitest';

import { parseProbeOutput, type ProbeRequest } from '../probe-schema.ts';
import { type RecordProbeInput, runRecordProbe } from '../record-probe.ts';
import type { ScopeRecords } from '../store.ts';
import type { GitResult, GitRunner } from '../sync.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

const NOW = new Date('2027-01-01T00:00:00Z');
const OK: GitResult = { ok: true, stdout: '' };

/** A clone in which `packages/old`, one file at the base, was renamed to `packages/new`. */
const movedGit = fakeGit({
  'cat-file -e HEAD:packages/old': { ok: false, message: 'no' },
  'ls-tree -r -z --name-only HEAD': { ok: true, stdout: 'packages/new/a.ts\0' },
  'ls-tree': { ok: true, stdout: 'packages/old/a.ts\0' },
  'diff -z --name-status': { ok: true, stdout: 'R100\0packages/old/a.ts\0packages/new/a.ts\0' },
});

describe(runRecordProbe, () => {
  it('reports the inventory and every recorded scope, with a never-assessed scope unmeasured', () => {
    const output = runRecordProbe(
      makeInput({ scopes: ['packages/a', 'packages/b'], records: [recorded('packages/c')] }),
    );

    expect(output.scopes.map((scope) => [scope.scope, scope.lastRecord === null])).toEqual([
      ['packages/a', true],
      ['packages/b', true],
      ['packages/c', false],
    ]);
    expect(output.scopes[0]?.signals).toEqual({});
    expect(parseProbeOutput(output).ok).toBe(true);
  });

  it('counts changed rulebook versions and leaves uncomparable ones out', () => {
    const record = buildRunRecord({
      rulebooks: [
        { slug: 'changed', version: '2' },
        { slug: 'same', version: '4' },
        { slug: 'undeclared', version: null },
        { slug: 'gone', version: '1' },
      ],
    });
    const output = runRecordProbe(
      makeInput({
        records: [{ scope: 'packages/guidance', newest: record, warnings: [] }],
        currentRulebooks: new Map([
          ['changed', '3'],
          ['same', '4'],
          ['undeclared', '1'],
        ]),
      }),
    );

    expect(output.scopes[0]?.signals['rulebook-versions']).toEqual({ value: 1, detail: 'changed 2 → 3' });
  });

  it('makes the rulebook signal unknown for a record without rulebook versions', () => {
    const output = runRecordProbe(
      makeInput({ records: [{ scope: 'packages/guidance', newest: buildRunRecord({ rulebooks: [] }), warnings: [] }] }),
    );

    expect(output.scopes[0]?.signals['rulebook-versions']?.value).toBeNull();
  });

  it('reports a scope missing at HEAD without signals, and a signal that it does not measure as unknown', () => {
    const missing = runRecordProbe(
      makeInput({
        records: [recorded('packages/gone')],
        git: fakeGit({ 'cat-file -e HEAD:': { ok: false, message: 'no' } }),
      }),
    );
    const unmeasured = runRecordProbe(
      makeInput({ records: [recorded('packages/guidance')], signals: { size: { threshold: 1, exclude: [] } } }),
    );

    expect(missing.scopes[0]).toMatchObject({ exists: false, signals: {} });
    expect(missing.warnings).toEqual([
      { scope: 'packages/gone', message: 'the scope packages/gone does not exist at HEAD' },
    ]);
    expect(unmeasured.scopes[0]?.signals['size']?.value).toBeNull();
  });

  it('makes churn and age unknown, with warnings, when neither the commit nor an earlier commit exists', () => {
    const git = fakeGit({
      [`cat-file -e ${'a'.repeat(40)}`]: { ok: false, message: 'bad object' },
      'rev-list -1': { ok: true, stdout: '' },
    });
    const output = runRecordProbe(makeInput({ records: [recorded('packages/guidance')], git }));

    expect(output.scopes[0]?.signals['churn']?.value).toBeNull();
    expect(output.scopes[0]?.signals['age']?.value).toBeNull();
    expect(output.warnings.map((warning) => warning.message)).toEqual([
      expect.stringContaining('is not reachable'),
      expect.stringContaining('no commit precedes'),
    ]);
  });

  it("measures a moved scope from its record when the record is newer than the current path's own", () => {
    const moved = buildRunRecord({ scope: 'packages/old', time: '2026-06-01T00:00:00Z' });
    const own = buildRunRecord({ scope: 'packages/new', time: '2026-01-01T00:00:00Z' });
    const output = runRecordProbe(
      makeInput({
        scopes: ['packages/new'],
        records: [
          { scope: 'packages/new', newest: own, warnings: [] },
          { scope: 'packages/old', newest: moved, warnings: ['a stale record does not parse'] },
        ],
        git: movedGit,
      }),
    );

    expect(output.scopes.map((scope) => [scope.scope, scope.movedFrom, scope.lastRecord?.time])).toEqual([
      ['packages/new', 'packages/old', moved.time],
    ]);
    expect(output.warnings).toContainEqual({ scope: 'packages/new', message: 'a stale record does not parse' });
  });

  it("keeps the current path's own record when it is newer, and drops the moved path", () => {
    const moved = buildRunRecord({ scope: 'packages/old', time: '2026-01-01T00:00:00Z' });
    const own = buildRunRecord({ scope: 'packages/new', time: '2026-06-01T00:00:00Z' });
    const output = runRecordProbe(
      makeInput({
        records: [
          { scope: 'packages/new', newest: own, warnings: [] },
          { scope: 'packages/old', newest: moved, warnings: [] },
        ],
        git: movedGit,
      }),
    );

    expect(output.scopes).toHaveLength(1);
    expect(output.scopes[0]).toMatchObject({ scope: 'packages/new', lastRecord: own });
    expect(output.scopes[0]).not.toHaveProperty('movedFrom');
  });

  it('passes on the warnings that reading a scope raised', () => {
    const output = runRecordProbe(
      makeInput({
        records: [{ scope: 'packages/guidance', newest: undefined, warnings: ['a record does not parse'] }],
      }),
    );

    expect(output.warnings).toEqual([{ scope: 'packages/guidance', message: 'a record does not parse' }]);
    expect(output.scopes[0]?.lastRecord).toBeNull();
  });
});

// region | Helpers

/** Builds a scope whose newest record is a valid code-health record. */
function recorded(scope: string): ScopeRecords {
  return { scope, newest: buildRunRecord({ scope }), warnings: [] };
}

/** Builds a git runner that answers by the longest matching argument prefix, and succeeds silently otherwise. */
function fakeGit(answers: Record<string, GitResult>): GitRunner {
  return (_cwd, args) => {
    const joined = args.join(' ');
    const key = Object.keys(answers)
      .filter((prefix) => joined.startsWith(prefix))
      .toSorted((a, b) => b.length - a.length)[0];
    return key === undefined ? OK : (answers[key] ?? OK);
  };
}

/** Builds the probe's input, with a request for the three code-health signals unless overridden. */
function makeInput(input: {
  scopes?: string[];
  records?: ScopeRecords[];
  signals?: ProbeRequest['signals'];
  currentRulebooks?: Map<string, string | null>;
  git?: GitRunner;
}): RecordProbeInput {
  return {
    request: {
      repositoryPath: '/repo',
      repository: 'owner/repo',
      kind: 'code-health',
      scopes: input.scopes ?? [],
      signals: input.signals ?? {
        churn: { threshold: 0.25, exclude: [] },
        age: { threshold: 180, exclude: [] },
        'rulebook-versions': { threshold: 1, exclude: [] },
      },
    },
    records: input.records ?? [],
    currentRulebooks: input.currentRulebooks ?? new Map(),
    now: NOW,
    git: input.git ?? fakeGit({}),
  };
}

// endregion | Helpers
