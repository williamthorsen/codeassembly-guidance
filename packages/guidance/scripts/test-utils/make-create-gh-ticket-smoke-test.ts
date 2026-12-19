import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Puts a `gh` stand-in that accepts every call first on `PATH`, then returns an invocation that sets the parent of
 * issue 12 through it, so that the run exercises a subcommand's parsing, its `gh` call, and its JSON result without
 * contacting GitHub.
 */
export function makeCreateGhTicketSmokeTest(): SmokeTestInvocation {
  const binDir = makeSmokeScratchDir('create-gh-ticket-bin-');
  const ghPath = path.join(binDir, 'gh');
  writeFileSync(ghPath, `#!${process.execPath}\n`);
  chmodSync(ghPath, 0o755);

  return {
    args: ['relate', '--ticket-id', '12', '--ref-prefix', '#', '--parent', '#5'],
    env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env['PATH'] ?? ''}` },
    assertResult: assertParentApplied,
  };
}

// region | Helpers

/** Asserts that the parsed result reports the parent as the one applied relationship. */
function assertParentApplied(result: unknown): void {
  const applied = isRecord(result) ? result['applied'] : undefined;
  const expected = JSON.stringify([{ relationship: 'parent', target: '#5' }]);
  if (JSON.stringify(applied) !== expected) {
    throw new Error(`expected applied: ${expected}, got ${JSON.stringify(applied)}`);
  }
}

// endregion | Helpers
