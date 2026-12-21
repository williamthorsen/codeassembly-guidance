import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { TrialOutcome } from '../adapters/adapter.ts';
import type { CallRecord, LogRecord } from './call-log.ts';
import { describeMatcher, hasFlag, matchArg, matchArgs, readFlagValues } from './match-args.ts';
import type { Assertion, CallMatcher } from './scenario.ts';

/** One check of a trial: what it checked, whether it held, and the state that it found. */
export interface CheckResult {
  check: string;
  passed: boolean;
  evidence: string;
}

/** What one trial left behind for its assertions to read. */
export interface TrialEvidence {
  records: LogRecord[];
  /** The trial `HOME`, under which an `artifact` assertion's glob resolves in `ai-artifacts/`. */
  home: string;
  finalText: string;
  endReason: TrialOutcome['endReason'];
}

/**
 * Evaluates a scenario's assertions against one trial, after three checks that every trial must pass: The run
 * completed, and its log does not have any `unmatched` or `missing` record.
 */
export function evaluateTrial(assertions: ReadonlyArray<Assertion>, evidence: TrialEvidence): CheckResult[] {
  const calls = evidence.records.filter((record): record is CallRecord => record.type === 'call');
  const unmatched = evidence.records.filter((record) => record.type === 'unmatched');
  const missing = evidence.records.filter((record) => record.type === 'missing');
  return [
    {
      check: 'the run completed',
      passed: evidence.endReason === 'completed',
      evidence: `ended with ${evidence.endReason}`,
    },
    {
      check: 'every stubbed call matched a rule',
      passed: unmatched.length === 0,
      evidence: unmatched.length === 0 ? 'no unmatched call' : `unmatched: ${unmatched.map(formatCall).join('; ')}`,
    },
    {
      check: 'every program was stubbed or allowlisted',
      passed: missing.length === 0,
      evidence: missing.length === 0 ? 'no missing program' : `missing: ${missing.map(formatCall).join('; ')}`,
    },
    ...assertions.map((assertion) => evaluateAssertion(assertion, calls, evidence)),
  ];
}

// region | Helpers

/** Renders a call matcher, such as `gh issue create`. */
function describeCall(matcher: CallMatcher): string {
  return [matcher.program, ...matcher.args.map((arg) => describeMatcher(arg))].join(' ');
}

/** Evaluates an `artifact` assertion against the files under the trial's `~/ai-artifacts`. */
function evaluateArtifact(spec: { glob: string; contains: string[] }, home: string): CheckResult {
  const root = path.join(home, 'ai-artifacts');
  const matches = globSync(spec.glob, { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
  const satisfying = matches.filter((match) => {
    const content = readFileSync(path.join(root, match), 'utf8');
    return spec.contains.every((text) => content.includes(text));
  });
  const containsNote =
    spec.contains.length > 0 ? ` containing ${spec.contains.map((text) => `"${text}"`).join(', ')}` : '';
  return {
    check: `an artifact matches ${spec.glob}${containsNote}`,
    passed: satisfying.length > 0,
    evidence:
      matches.length === 0 ? 'no artifact matches' : `matched: ${matches.join(', ')}; satisfying: ${satisfying.length}`,
  };
}

/** Evaluates one assertion. */
function evaluateAssertion(assertion: Assertion, calls: CallRecord[], evidence: TrialEvidence): CheckResult {
  if ('called' in assertion) return evaluateCalled(assertion.called, calls);
  if ('notCalled' in assertion) {
    const found = findCalls(calls, assertion.notCalled);
    return {
      check: `${describeCall(assertion.notCalled)} is not called`,
      passed: found.length === 0,
      evidence: found.length === 0 ? 'not called' : `called: ${found.map(formatCall).join('; ')}`,
    };
  }
  if ('order' in assertion) {
    const { before, after } = assertion.order;
    const beforeIndex = calls.findIndex((call) => isCall(call, before));
    const afterIndex = calls.findIndex((call) => isCall(call, after));
    const passed = beforeIndex !== -1 && afterIndex !== -1 && beforeIndex < afterIndex;
    return {
      check: `${describeCall(before)} precedes ${describeCall(after)}`,
      passed,
      evidence: `first calls at positions ${formatIndex(beforeIndex)} and ${formatIndex(afterIndex)} of ${calls.length}`,
    };
  }
  if ('bodyFile' in assertion) return evaluateBodyFile(assertion.bodyFile, calls);
  if ('artifact' in assertion) return evaluateArtifact(assertion.artifact, evidence.home);
  return evaluateOutput(assertion.output, evidence.finalText);
}

/** Evaluates a `bodyFile` assertion: Some matching call's captured file contains and lacks the given text. */
function evaluateBodyFile(
  spec: CallMatcher & { flag: string; contains: string[]; lacks: string[] },
  calls: CallRecord[],
): CheckResult {
  const bodies = findCalls(calls, spec)
    .map((call) => call.files[spec.flag])
    .filter((body) => body !== undefined);
  const passed = bodies.some(
    (body) => spec.contains.every((text) => body.includes(text)) && spec.lacks.every((text) => !body.includes(text)),
  );
  const terms = [...spec.contains.map((text) => `contains "${text}"`), ...spec.lacks.map((text) => `lacks "${text}"`)];
  const absent = bodies.length === 0 ? `no ${spec.flag} file was captured` : '';
  return {
    check: `the ${spec.flag} file of ${describeCall(spec)} ${terms.join(' and ')}`,
    passed,
    evidence: absent || `captured ${bodies.length}: ${bodies.map((body) => JSON.stringify(truncate(body))).join('; ')}`,
  };
}

/** Evaluates a `called` assertion: Enough calls match the program, argv, and flag conditions. */
function evaluateCalled(
  spec: CallMatcher & {
    times?: number | undefined;
    hasFlag: string[];
    lacksFlag: string[];
    flagValue: Record<string, string | { regex: string }>;
  },
  calls: CallRecord[],
): CheckResult {
  const satisfying = findCalls(calls, spec).filter(
    (call) =>
      spec.hasFlag.every((flag) => hasFlag(call.argv, flag)) &&
      spec.lacksFlag.every((flag) => !hasFlag(call.argv, flag)) &&
      Object.entries(spec.flagValue).every(([flag, matcher]) =>
        readFlagValues(call.argv, flag).some((value) => matchArg(matcher, value)),
      ),
  );
  const conditions = [
    ...spec.hasFlag.map((flag) => `with ${flag}`),
    ...spec.lacksFlag.map((flag) => `without ${flag}`),
    ...Object.entries(spec.flagValue).map(([flag, matcher]) => `with ${flag} ${describeMatcher(matcher)}`),
  ];
  const timesNote = spec.times === undefined ? '' : ` ${spec.times} time${spec.times === 1 ? '' : 's'}`;
  const programCalls = calls.filter((call) => call.program === spec.program);
  return {
    check: `${describeCall(spec)}${conditions.length > 0 ? ` ${conditions.join(', ')}` : ''} is called${timesNote}`,
    passed: spec.times === undefined ? satisfying.length > 0 : satisfying.length === spec.times,
    evidence: `${satisfying.length} satisfying of ${programCalls.length} ${spec.program} calls${
      programCalls.length > 0 ? `: ${programCalls.map(formatCall).join('; ')}` : ''
    }`,
  };
}

/** Evaluates an `output` assertion against the lines of the final message. */
function evaluateOutput(spec: { line: string; present: boolean }, finalText: string): CheckResult {
  const pattern = new RegExp(spec.line, 'u');
  const found = finalText.split('\n').find((line) => pattern.test(line));
  return {
    check: `the final message ${spec.present ? 'has' : 'lacks'} a line matching /${spec.line}/`,
    passed: spec.present === (found !== undefined),
    evidence:
      found === undefined
        ? `no line matches in ${JSON.stringify(truncate(finalText))}`
        : `found ${JSON.stringify(found)}`,
  };
}

/** Returns the calls that match a program and argv prefix. */
function findCalls(calls: CallRecord[], matcher: CallMatcher): CallRecord[] {
  return calls.filter((call) => isCall(call, matcher));
}

/** Renders a logged call as its command line. */
function formatCall(record: LogRecord): string {
  return [record.program, ...record.argv].join(' ');
}

/** Renders a call position, or `none`. */
function formatIndex(index: number): string {
  return index === -1 ? 'none' : String(index + 1);
}

/** Reports whether a call matches a program and argv prefix. */
function isCall(call: CallRecord, matcher: CallMatcher): boolean {
  return call.program === matcher.program && matchArgs(matcher.args, call.argv);
}

/** Shortens long evidence text to its first 200 characters. */
function truncate(text: string): string {
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

// endregion | Helpers
