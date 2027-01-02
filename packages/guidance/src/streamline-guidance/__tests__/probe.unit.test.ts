import { mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseProbeOutput, type ProbeOutput } from '../../assessment-runs/probe-schema.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runProbe } from '../probe.ts';
import { RECORD_PATH } from '../record.ts';
import { makeFakeGit } from '../test-utils/make-fake-git.ts';

const GROWN = 'lib/skills/grown/SKILL.md';
const SHRUNK = 'lib/skills/shrunk/SKILL.md';
const UNMEASURED = 'lib/skills/unmeasured/SKILL.md';
const OUTSIDE = 'docs/guide.md';
const DELETED = 'lib/skills/deleted/SKILL.md';
const SIGNALS = { growth: { threshold: 0.25, exclude: [] } };

describe(runProbe, () => {
  it('reports no scopes for a clone without a review record', async () => {
    const root = makeRepository({});

    const output = expectOutput(await probe(root));

    expect(output.scopes).toStrictEqual([]);
    expect(output.warnings).toStrictEqual([]);
  });

  it('measures growth past the baseline, and floors a file that shrank at 0', async () => {
    const root = makeRepository({ [GROWN]: 'x'.repeat(150), [SHRUNK]: 'x'.repeat(80) });
    writeRecord(root, [review(SHRUNK, '2026-11-15', 100), review(GROWN, '2026-11-07', 100)]);

    const output = expectOutput(await probe(root));

    expect(output.scopes).toStrictEqual([
      {
        scope: GROWN,
        exists: true,
        lastRun: { time: '2026-11-07' },
        signals: { growth: { value: 0.5, detail: '100 → 150 bytes' } },
      },
      {
        scope: SHRUNK,
        exists: true,
        lastRun: { time: '2026-11-15' },
        signals: { growth: { value: 0, detail: '100 → 80 bytes' } },
      },
    ]);
  });

  it('reports growth as unknown without a baseline, at a baseline of 0, and for a file that it cannot measure', async () => {
    const root = makeRepository({ [UNMEASURED]: 'text', [OUTSIDE]: 'text', [SHRUNK]: 'text' });
    writeRecord(root, [
      review(UNMEASURED, '2026-11-15'),
      review(OUTSIDE, '2026-11-15', 10),
      review(SHRUNK, '2026-11-15', 0),
    ]);

    const output = expectOutput(await probe(root));

    expect(output.scopes.map(({ scope, signals }) => [scope, signals['growth']])).toStrictEqual([
      [OUTSIDE, { value: null, detail: 'the file cannot be measured now' }],
      [SHRUNK, { value: null, detail: 'the review recorded 0 bytes' }],
      [UNMEASURED, { value: null, detail: 'the review did not record a byte count' }],
    ]);
  });

  it('reports a reviewed file that no longer exists as missing', async () => {
    const root = makeRepository({});
    writeRecord(root, [review(DELETED, '2026-11-15', 100)]);

    const output = expectOutput(await probe(root));

    expect(output.scopes).toStrictEqual([
      {
        scope: DELETED,
        exists: false,
        lastRun: { time: '2026-11-15' },
        signals: { growth: { value: null, detail: 'the file no longer exists' } },
      },
    ]);
  });

  it('reports a signal that it does not measure as unknown', async () => {
    const root = makeRepository({ [GROWN]: 'text' });
    writeRecord(root, [review(GROWN, '2026-11-15', 4)]);

    const output = expectOutput(await probe(root, { ...SIGNALS, age: { threshold: 90, exclude: [] } }));

    expect(output.scopes[0]?.signals['age']).toStrictEqual({
      value: null,
      detail: 'the streamline-guidance probe does not measure age',
    });
  });

  it('warns about a record that does not parse and reports no scopes', async () => {
    const root = makeRepository({});
    mkdirSync(path.join(root, '.agents'), { recursive: true });
    writeFileSync(path.join(root, RECORD_PATH), 'reviewed: [not, entries]\n');

    const output = expectOutput(await probe(root));

    expect(output.scopes).toStrictEqual([]);
    expect(output.warnings).toMatchObject([{ code: 'record-unparseable' }]);
  });

  it('prints its help without reading the request', async () => {
    const result = await runProbe({
      argv: ['--help'],
      readStdin: () => Promise.reject(new Error('read')),
      git: makeFakeGit({}),
    });

    expect(result).toMatchObject({ kind: 'help' });
  });

  it('exits 2 on an unexpected argument or an invalid request, and 1 outside a working tree', async () => {
    const git = makeFakeGit({});
    const request = JSON.stringify({
      repositoryPath: '/nowhere',
      repository: 'o/r',
      kind: 'streamline',
      scopes: [],
      signals: SIGNALS,
    });

    expect(await runProbe({ argv: ['extra'], readStdin: () => Promise.resolve(request), git })).toMatchObject({
      kind: 'failure',
      exitCode: 2,
    });
    expect(await runProbe({ argv: [], readStdin: () => Promise.resolve('{}'), git })).toMatchObject({
      kind: 'failure',
      exitCode: 2,
    });
    expect(await runProbe({ argv: [], readStdin: () => Promise.resolve(request), git })).toMatchObject({
      kind: 'failure',
      exitCode: 1,
    });
  });
});

// region | Helpers

/** Returns the output of a probe result, failing the test when the result is not a conforming output. */
function expectOutput(result: Awaited<ReturnType<typeof runProbe>>): ProbeOutput {
  if (result.kind !== 'output') throw new Error(`expected an output, got ${result.kind}`);
  const parsed = parseProbeOutput(result.output);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.output;
}

/** Creates a scratch repository with a content root under `lib/` and the given files, returning its real path. */
function makeRepository(files: Record<string, string>): string {
  const root = realpathSync(makeScratchDir('streamline-probe-'));
  const contents = { 'lib/codeassembly-content.yaml': 'format: 2\n', ...files };
  for (const [file, content] of Object.entries(contents)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content, 'utf8');
  }
  return root;
}

/** Runs the probe over a repository whose git lists the files that exist in it. */
async function probe(root: string, signals: Record<string, unknown> = SIGNALS): ReturnType<typeof runProbe> {
  const request = { repositoryPath: root, repository: 'owner/repo', kind: 'streamline', scopes: [], signals };
  const files = listFiles(root);
  return runProbe({
    argv: [],
    readStdin: () => Promise.resolve(JSON.stringify(request)),
    git: makeFakeGit({ topLevel: root, files }),
  });
}

/** Builds one review entry of the record. */
function review(file: string, reviewedAt: string, deployedBytes?: number): string {
  const bytes = deployedBytes === undefined ? '' : `\n    deployed-bytes: ${String(deployedBytes)}`;
  return `  - file: ${file}\n    reviewed-at: ${reviewedAt}${bytes}`;
}

/** Writes the record with the given review entries. */
function writeRecord(root: string, reviews: readonly string[]): void {
  mkdirSync(path.join(root, '.agents'), { recursive: true });
  writeFileSync(path.join(root, RECORD_PATH), `declined: []\nreviewed:\n${reviews.join('\n')}\n`);
}

/** Lists every file under a repository, repository-relative. */
function listFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
    statSync(path.join(root, file)).isFile(),
  );
}

// endregion | Helpers
