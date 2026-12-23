import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { CodingAssignmentsSchema } from '../coding-schemas.ts';
import { ConversationLineSchema } from '../conversation-schemas.ts';
import { getCodingDir, getUnthemedPath } from '../run-files.ts';
import {
  buildConversationLines,
  makePreparedRun,
  SOURCE_ID,
  writePreparedSource,
} from '../test-utils/prepared-source.ts';
import { writeInputs } from '../test-utils/run-fixture.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };

describe('plan-coding', () => {
  it('puts every conversation in exactly one first-coder batch, in ID order', async () => {
    const runDir = makePreparedRun(buildConversationLines(60));

    const result = await run(runDir, '--batch-size', '25');

    expect(result).toMatchObject({ ok: true, conversations: 60, pilot: 30, firstBatches: 3 });
    const assignments = readAssignmentsFile(runDir);
    const ids = assignments.first.flatMap((batch) => batch.conversations);
    expect(ids).toEqual(buildConversationLines(60).map((line) => line.id));
    expect(assignments.first.map((batch) => batch.conversations.length)).toEqual([25, 25, 10]);
    expect(readBatchIds(runDir, 'first/batch-03.jsonl')).toEqual(assignments.first[2]?.conversations);
  });

  it('writes identical files on a second run over the same conversations', async () => {
    const runDir = makePreparedRun(buildConversationLines(90));
    await run(runDir);
    const before = snapshotCodingDir(runDir);

    await run(runDir);

    expect(snapshotCodingDir(runDir)).toEqual(before);
  });

  it('draws the shared subset outside the pilot when enough conversations remain', async () => {
    const runDir = makePreparedRun(buildConversationLines(90));

    const result = await run(runDir);

    expect(result).toMatchObject({ ok: true, pilot: 30, shared: 50, sharedExcludesPilot: true, secondBatches: 2 });
    const assignments = readAssignmentsFile(runDir);
    const shared = assignments.second.flatMap((batch) => batch.conversations);
    expect(shared.filter((id) => assignments.pilot.includes(id))).toEqual([]);
    expect(readBatchIds(runDir, 'pilot.jsonl')).toEqual(assignments.pilot);
  });

  it('draws the shared subset from the whole sample when too few remain outside the pilot', async () => {
    const runDir = makePreparedRun(buildConversationLines(60));

    const result = await run(runDir);

    expect(result).toMatchObject({ ok: true, pilot: 30, shared: 50, sharedExcludesPilot: false });
    expect(readAssignmentsFile(runDir).sharedExcludesPilot).toBe(false);
  });

  it('takes the whole sample as the pilot and the shared subset when it is smaller than both', async () => {
    const runDir = makePreparedRun(buildConversationLines(12));

    const result = await run(runDir);

    expect(result).toMatchObject({ ok: true, pilot: 12, shared: 12, sharedExcludesPilot: false, secondBatches: 1 });
  });

  it('does not leave a batch file or an unthemed file of an earlier plan with a larger sample', async () => {
    const runDir = makePreparedRun(buildConversationLines(90));
    await run(runDir);
    writeFileSync(getUnthemedPath(runDir, SOURCE_ID, 1), '');
    writePreparedSource(runDir, buildConversationLines(20));

    await run(runDir);

    expect(existsSync(getUnthemedPath(runDir, SOURCE_ID, 1))).toBe(false);
    expect(readdirSync(path.join(getCodingDir(runDir, SOURCE_ID), 'first')).toSorted()).toEqual(['batch-01.jsonl']);
    expect(readdirSync(path.join(getCodingDir(runDir, SOURCE_ID), 'second')).toSorted()).toEqual(['batch-01.jsonl']);
  });

  it('records the SHA-256 of conversations.jsonl', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));

    await run(runDir);

    expect(readAssignmentsFile(runDir).conversationsDigest).toMatch(/^[\da-f]{64}$/);
  });

  it('refuses with coding-started once a codings file exists', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));
    await run(runDir);
    writeFileSync(path.join(getCodingDir(runDir, SOURCE_ID), 'first', 'batch-01.codings.json'), '{}');

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'coding-started' });
  });

  it.each([
    ['--batch-size', '0'],
    ['--pilot-size', '-3'],
    ['--shared-size', '2.5'],
  ])('refuses %s %s with invalid-args', async (flag, value) => {
    const runDir = makePreparedRun(buildConversationLines(5));

    expect(await run(runDir, flag, value)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('refuses with missing-conversations before the source is prepared', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));
    writeInputs(runDir, [
      `{ id: other, kind: file, domain: support, name: Other, access: export, format: intercom-conversations }`,
    ]);

    expect(await runCli(['plan-coding', '--run-dir', runDir, '--source', 'other'], CONTEXT)).toMatchObject({
      ok: false,
      error: 'missing-conversations',
    });
  });

  it('refuses a conversations file without a conversation with invalid-input', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));
    writeFileSync(path.join(runDir, 'file', SOURCE_ID, 'conversations.jsonl'), '');

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it('refuses a source that is not a support source in the intercom-conversations format', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));
    writeInputs(runDir, [
      `{ id: dump, kind: file, domain: billing, name: Dump, access: dump.sql, format: postgres-plain }`,
      `{ id: zendesk, kind: file, domain: support, name: Zendesk, access: export, format: other }`,
    ]);

    expect(await runCli(['plan-coding', '--run-dir', runDir, '--source', 'dump'], CONTEXT)).toMatchObject({
      ok: false,
      error: 'not-support-source',
    });
    expect(await runCli(['plan-coding', '--run-dir', runDir, '--source', 'zendesk'], CONTEXT)).toMatchObject({
      ok: false,
      error: 'unsupported-format',
      message: expect.stringContaining('plan-coding'),
    });
  });

  it('reports paths and counts without any message text', async () => {
    const runDir = makePreparedRun(buildConversationLines(5));

    const result = await run(runDir);

    expect(JSON.stringify(result)).not.toMatch(/invoice|report/i);
  });
});

// region | Helpers

/** Reads the source's `assignments.json`. */
function readAssignmentsFile(runDir: string) {
  return CodingAssignmentsSchema.parse(
    JSON.parse(readFileSync(path.join(getCodingDir(runDir, SOURCE_ID), 'assignments.json'), 'utf8')),
  );
}

/** Returns the conversation IDs of a JSON Lines file under the source's coding directory. */
function readBatchIds(runDir: string, relative: string): string[] {
  const file = path.join(getCodingDir(runDir, SOURCE_ID), relative);
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => ConversationLineSchema.parse(JSON.parse(line)).id);
}

/** Runs `plan-coding` on the prepared source with any extra flags. */
async function run(runDir: string, ...flags: string[]) {
  return runCli(['plan-coding', '--run-dir', runDir, '--source', SOURCE_ID, ...flags], CONTEXT);
}

/** Returns every file under the source's coding directory with its content, by relative path. */
function snapshotCodingDir(runDir: string): Record<string, string> {
  const dir = getCodingDir(runDir, SOURCE_ID);
  if (!existsSync(dir)) return {};
  const snapshot: Record<string, string> = {};
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    snapshot[path.relative(dir, file)] = readFileSync(file, 'utf8');
  }
  return snapshot;
}

// endregion | Helpers
