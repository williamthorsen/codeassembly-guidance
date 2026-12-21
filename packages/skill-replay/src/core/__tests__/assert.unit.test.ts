import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import { evaluateTrial, type TrialEvidence } from '../assert.ts';
import type { LogRecord } from '../call-log.ts';
import type { Assertion } from '../scenario.ts';

const CREATE: LogRecord = {
  type: 'call',
  program: 'gh',
  argv: [
    'issue',
    'create',
    '--title',
    'Add a widget export',
    '--label',
    'enhancement',
    '--label',
    'scope:cli',
    '--body-file',
    'body.md',
  ],
  cwd: '/repo',
  time: '2026-01-01T00:00:00Z',
  files: { '--body-file': '## Problem\n\nWidgets cannot be exported.\n' },
  rule: 0,
};
const EDIT: LogRecord = { ...CREATE, argv: ['issue', 'edit', '12', '--add-blocked-by', '7'], files: {} };

describe(evaluateTrial, () => {
  it('passes the baseline checks for a completed trial with a clean log', () => {
    const results = evaluateTrial([], makeEvidence({ records: [CREATE] }));

    expect(results.map(({ check, passed }) => [check, passed])).toEqual([
      ['the run completed', true],
      ['every stubbed call matched a rule', true],
      ['every program was stubbed or allowlisted', true],
    ]);
  });

  it('fails a trial that ended early, called an unmatched stub, or ran a missing program', () => {
    const records: LogRecord[] = [
      { ...CREATE, type: 'unmatched', argv: ['issue', 'view', '9'] },
      { type: 'missing', program: 'vercel', argv: ['deploy'], cwd: '/repo', time: '2026-01-01T00:00:00Z' },
    ];

    const results = evaluateTrial([], makeEvidence({ records, endReason: 'turn-limit' }));

    expect(results.map(({ passed, evidence }) => [passed, evidence])).toEqual([
      [false, 'ended with turn-limit'],
      [false, 'unmatched: gh issue view 9'],
      [false, 'missing: vercel deploy'],
    ]);
  });

  it.each<[string, Assertion, boolean]>([
    [
      'called with a flag value',
      { called: { ...call('issue', 'create'), ...flags({ flagValue: { '--label': 'enhancement' } }) } },
      true,
    ],
    [
      'called with one of a repeated flag value',
      { called: { ...call('issue', 'create'), ...flags({ flagValue: { '--label': 'scope:cli' } }) } },
      true,
    ],
    [
      'called with a flag value by pattern',
      { called: { ...call('issue', 'create'), ...flags({ flagValue: { '--title': { regex: '^Add' } } }) } },
      true,
    ],
    [
      'called with a wrong flag value',
      { called: { ...call('issue', 'create'), ...flags({ flagValue: { '--label': 'bug' } }) } },
      false,
    ],
    ['called with a flag', { called: { ...call('issue', 'create'), ...flags({ hasFlag: ['--body-file'] }) } }, true],
    [
      'called without a present flag',
      { called: { ...call('issue', 'create'), ...flags({ lacksFlag: ['--label'] }) } },
      false,
    ],
    ['called once', { called: { ...call('issue'), ...flags({ times: 2 }) } }, true],
    ['called a wrong number of times', { called: { ...call('issue', 'create'), ...flags({ times: 2 }) } }, false],
    ['not called', { notCalled: call('issue', 'comment') }, true],
    ['not called, but called', { notCalled: call('issue', 'edit') }, false],
    ['in order', { order: { before: call('issue', 'create'), after: call('issue', 'edit') } }, true],
    ['out of order', { order: { before: call('issue', 'edit'), after: call('issue', 'create') } }, false],
    [
      'body contains',
      { bodyFile: { ...call('issue', 'create'), flag: '--body-file', contains: ['## Problem'], lacks: [] } },
      true,
    ],
    [
      'body lacks',
      { bodyFile: { ...call('issue', 'create'), flag: '--body-file', contains: [], lacks: ['Problem'] } },
      false,
    ],
    ['output line present', { output: { line: '^Created #12$', present: true } }, true],
    ['output line absent', { output: { line: '^Error', present: false } }, true],
    ['output line missing', { output: { line: '^Labels:', present: true } }, false],
  ])('evaluates %s', (_name, assertion, expected) => {
    const [result] = evaluateTrial([assertion], makeEvidence({ records: [CREATE, EDIT] })).slice(3);

    expect(result?.passed).toBe(expected);
  });

  it('names the calls that it saw when a called assertion fails', () => {
    const assertion: Assertion = { called: { ...call('issue', 'create'), ...flags({ lacksFlag: ['--label'] }) } };

    const [result] = evaluateTrial([assertion], makeEvidence({ records: [CREATE] })).slice(3);

    expect(result).toMatchObject({ check: 'gh issue create without --label is called', passed: false });
    expect(result?.evidence).toContain('0 satisfying of 1 gh calls: gh issue create --title');
  });

  it('finds an artifact under the trial home by glob and content', () => {
    const { dir } = disposeOnTestFinished(
      createTempTree({ 'ai-artifacts/projects/demo/tickets/12/20260101-000000Z_widget_ticket.md': '# #12: Widget' }),
    );
    const assertions: Assertion[] = [
      { artifact: { glob: 'projects/demo/tickets/12/*_ticket.md', contains: ['# #12'] } },
      { artifact: { glob: 'projects/demo/tickets/13/*_ticket.md', contains: [] } },
    ];

    const results = evaluateTrial(assertions, makeEvidence({ home: dir })).slice(3);

    expect(results.map(({ passed }) => passed)).toEqual([true, false]);
    expect(results[1]?.evidence).toBe('no artifact matches');
  });

  it('matches only files when the glob also names a directory', () => {
    const { dir } = disposeOnTestFinished(
      createTempTree({ 'ai-artifacts/projects/demo/tickets/12/20260101-000000Z_widget_ticket.md': '# #12: Widget' }),
    );
    const assertion: Assertion = { artifact: { glob: 'projects/demo/tickets/**', contains: ['# #12'] } };

    const [result] = evaluateTrial([assertion], makeEvidence({ home: dir })).slice(3);

    expect(result?.passed).toBe(true);
    expect(result?.evidence).toBe('matched: projects/demo/tickets/12/20260101-000000Z_widget_ticket.md; satisfying: 1');
  });
});

// region | Helpers

/** Returns a `gh` call matcher with the given argv prefix. */
function call(...args: string[]): { program: string; args: string[] } {
  return { program: 'gh', args };
}

/** Returns the flag conditions of a `called` assertion, defaulting each to none. */
function flags(conditions: {
  times?: number;
  hasFlag?: string[];
  lacksFlag?: string[];
  flagValue?: Record<string, string | { regex: string }>;
}): { times?: number; hasFlag: string[]; lacksFlag: string[]; flagValue: Record<string, string | { regex: string }> } {
  return { hasFlag: [], lacksFlag: [], flagValue: {}, ...conditions };
}

/** Returns trial evidence for a completed run with a final message naming the created ticket. */
function makeEvidence(overrides: Partial<TrialEvidence>): TrialEvidence {
  return {
    records: [],
    home: '/nonexistent',
    finalText: 'Created #12\nhttps://github.com/example-org/example-repo/issues/12',
    endReason: 'completed',
    ...overrides,
  };
}

// endregion | Helpers
