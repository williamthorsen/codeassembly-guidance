import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readAssignments } from '../read-assignments.ts';
import { getCodingDir, getFileSourceDir } from '../run-files.ts';
import { buildConversationLines, makePreparedRun, SOURCE_ID } from '../test-utils/prepared-source.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };

describe(readAssignments, () => {
  it('returns the assignments while conversations.jsonl keeps its bytes, even when rewritten', async () => {
    const runDir = await makePlannedRun();
    const conversations = getConversationsPath(runDir);
    writeFileSync(conversations, readFileSync(conversations));

    expect(readAssignments(runDir, SOURCE_ID).pilot).toHaveLength(5);
  });

  it('refuses with stale-assignments, naming plan-coding, after conversations.jsonl changes', async () => {
    const runDir = await makePlannedRun();
    writeFileSync(getConversationsPath(runDir), `${readFileSync(getConversationsPath(runDir), 'utf8')}\n`);

    expect(() => readAssignments(runDir, SOURCE_ID)).toThrow(
      expect.objectContaining({ code: 'stale-assignments', message: expect.stringContaining('plan-coding') }),
    );
  });

  it('refuses with missing-assignments before plan-coding runs', () => {
    const runDir = makePreparedRun(buildConversationLines(5));

    expect(() => readAssignments(runDir, SOURCE_ID)).toThrow(expect.objectContaining({ code: 'missing-assignments' }));
  });

  it('refuses an assignments file that fails its schema with invalid-input', async () => {
    const runDir = await makePlannedRun();
    writeFileSync(path.join(getCodingDir(runDir, SOURCE_ID), 'assignments.json'), '{"seed": "1"}');

    expect(() => readAssignments(runDir, SOURCE_ID)).toThrow(expect.objectContaining({ code: 'invalid-input' }));
  });

  it('refuses with missing-conversations when conversations.jsonl is absent', async () => {
    const runDir = await makePlannedRun();
    rmSync(getConversationsPath(runDir));

    expect(() => readAssignments(runDir, SOURCE_ID)).toThrow(
      expect.objectContaining({ code: 'missing-conversations' }),
    );
  });
});

// region | Helpers

/** Returns the path of the prepared source's `conversations.jsonl`. */
function getConversationsPath(runDir: string): string {
  return path.join(getFileSourceDir(runDir, SOURCE_ID), 'conversations.jsonl');
}

/** Creates a prepared run of 5 conversations and runs `plan-coding` on it. */
async function makePlannedRun(): Promise<string> {
  const runDir = makePreparedRun(buildConversationLines(5));
  await runCli(['plan-coding', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
  return runDir;
}

// endregion | Helpers
