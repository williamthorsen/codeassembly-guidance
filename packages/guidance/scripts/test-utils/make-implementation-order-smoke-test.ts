import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Puts a `gh` stand-in first on `PATH`, then returns an invocation that lists `acme/widgets#2` and its blocker in
 * another repository, `acme/core-lib#1`. The stand-in answers `issue view` for both, so the run exercises a fetch, a
 * cross-repository blocker, and the flat order without contacting GitHub.
 */
export function makeImplementationOrderSmokeTest(): SmokeTestInvocation {
  const binDir = makeSmokeScratchDir('implementation-order-bin-');
  const ghPath = path.join(binDir, 'gh');
  const blocker = '{"number":1,"state":"OPEN","title":"Blocker","url":"https://github.com/acme/core-lib/issues/1"}';
  const script = [
    `#!${process.execPath}`,
    `const blocker = ${blocker};`,
    'const blocked = { number: 2, state: "OPEN", title: "Blocked", url: "https://github.com/acme/widgets/issues/2" };',
    'const issue = process.argv[4] === "2" ? { ...blocked, blockedBy: { nodes: [blocker] } } : { ...blocker, blockedBy: { nodes: [] } };',
    'process.stdout.write(JSON.stringify({ ...issue, subIssuesSummary: { completed: 0, total: 0 } }));',
  ].join('\n');
  writeFileSync(ghPath, `${script}\n`);
  chmodSync(ghPath, 0o755);

  return {
    args: ['--ticket', 'acme/widgets#2', '--ticket', 'acme/core-lib#1'],
    env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env['PATH'] ?? ''}` },
    assertResult: assertBlockerListedFirst,
  };
}

// region | Helpers

/** Asserts that the parsed result lists the blocker first and the blocked ticket after it, naming its blocker. */
function assertBlockerListedFirst(result: unknown): void {
  const tickets = isRecord(result) && Array.isArray(result['tickets']) ? result['tickets'] : [];
  const summary = tickets.map((ticket: unknown) =>
    isRecord(ticket) ? `${String(ticket['label'])}: ${String(ticket['blockerLine'])}` : '',
  );
  if (summary.join(' | ') !== 'cl.1: null | wi.2:   ⛔ after cl.1') {
    throw new Error(`expected cl.1, then wi.2 after cl.1, got ${JSON.stringify(result)}`);
  }
}

// endregion | Helpers
