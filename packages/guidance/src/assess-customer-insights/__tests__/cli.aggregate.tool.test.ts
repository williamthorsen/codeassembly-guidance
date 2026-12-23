import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readJsonFile, writeJsonFile } from '../run-files.ts';
import { AnswersSchema } from '../schemas.ts';
import { buildAggregateCoverage, buildAggregatePlan, FEATURE_AREAS } from '../test-utils/aggregate-plan.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/aggregate-dump.sql');
const NOW = new Date('2026-12-20T12:00:00.000Z');

describe('runCli aggregate', () => {
  it('computes the plan of a profiled, confirmed dump source and writes its answers', async () => {
    const runDir = makeRunDir();
    writeInputs(
      runDir,
      [
        `{ id: app-dump, kind: file, domain: application, name: App dump, access: "${FIXTURE}", format: postgres-plain }`,
      ],
      undefined,
      FEATURE_AREAS,
    );
    writeJsonFile(path.join(runDir, 'coverage.json'), { entries: buildAggregateCoverage() });
    const context = { root: runDir, now: () => NOW };
    const run = (...args: string[]) => runCli([...args, '--run-dir', runDir, '--source', 'app-dump'], context);

    expect(await run('profile')).toMatchObject({ ok: true });
    expect(await run('confirm-classification', '--by', 'Dana')).toMatchObject({ ok: true });
    writeJsonFile(path.join(runDir, 'file/app-dump/plan.json'), buildAggregatePlan());

    const answersPath = path.join(runDir, 'file/app-dump/answers.json');
    expect(await run('aggregate')).toEqual({
      ok: true,
      path: answersPath,
      aggregates: 1,
      figures: 1,
      suppressedGroups: 0,
      declined: 0,
      excludedAccounts: 0,
      unmatchedMarkers: [],
    });
    expect(readJsonFile(answersPath, AnswersSchema, 'missing').answers).toHaveLength(1);
  });
});
