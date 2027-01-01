import { describe, expect, it } from 'vitest';

import type { GitResult } from '../sync.ts';
import {
  type GhRunner,
  ISSUE_LIST_LIMIT,
  listOpenRunTickets,
  normalizeUnit,
  parseRunUnit,
  readIssueState,
  toIssueUrl,
} from '../ticket-state.ts';

describe(parseRunUnit, () => {
  it('reads the unit of a first line that schedules the skill, with or without backticks', () => {
    expect(
      parseRunUnit('Run `assess-code-health` on `packages/guidance/`.\n\nWindow: 90 days', 'assess-code-health'),
    ).toBe('packages/guidance');
    expect(parseRunUnit('Run assess-code-health on ./src.', 'assess-code-health')).toBe('src');
  });

  it('ignores another skill, a later line, and a skill name used as a pattern', () => {
    expect(parseRunUnit('Run `assess-security` on `src`.', 'assess-code-health')).toBeUndefined();
    expect(parseRunUnit('Context\n\nRun `assess-code-health` on `src`.', 'assess-code-health')).toBeUndefined();
    expect(parseRunUnit('Run `assess-codexhealth` on `src`.', 'assess-code.health')).toBeUndefined();
  });
});

describe(normalizeUnit, () => {
  it('maps the repository root to "."', () => {
    expect(normalizeUnit('`.`')).toBe('.');
    expect(normalizeUnit('./')).toBe('.');
  });
});

describe(listOpenRunTickets, () => {
  it('returns the matching open tickets and flags a listing that reached the limit', () => {
    const issues = [
      { number: 1, url: 'https://github.com/o/r/issues/1', body: 'Run `assess-code-health` on `pkg`.' },
      { number: 2, url: 'https://github.com/o/r/issues/2', body: 'Fix a typo' },
    ];
    const short = listOpenRunTickets('o/r', 'assess-code-health', answering(JSON.stringify(issues)));
    const full = listOpenRunTickets(
      'o/r',
      'assess-code-health',
      answering(JSON.stringify(Array.from({ length: ISSUE_LIST_LIMIT }, () => issues[1]))),
    );

    expect(short).toEqual({
      ok: true,
      tickets: [{ url: 'https://github.com/o/r/issues/1', unit: 'pkg' }],
      truncated: false,
    });
    expect(full).toMatchObject({ ok: true, truncated: true });
  });

  it('reports a failed gh call', () => {
    const failing: GhRunner = () => ({ ok: false, message: 'gh: not logged in' });
    expect(listOpenRunTickets('o/r', 'assess-code-health', failing)).toEqual({
      ok: false,
      message: 'gh: not logged in',
    });
  });
});

describe(readIssueState, () => {
  it('reads an issue URL or a #N ref, and refuses another form without calling gh', () => {
    const calls: string[][] = [];
    const gh: GhRunner = (args) => {
      calls.push([...args]);
      return { ok: true, stdout: '{"state":"OPEN"}' };
    };

    expect(readIssueState('#7', 'o/r', gh)).toEqual({ ok: true, open: true });
    expect(calls[0]).toEqual(['issue', 'view', 'https://github.com/o/r/issues/7', '--json', 'state']);
    expect(readIssueState('PROJ-12', 'o/r', gh)).toEqual({
      ok: false,
      message: 'the ticket PROJ-12 is not a GitHub issue',
    });
    expect(calls).toHaveLength(1);
  });

  it('reads a closed issue as not open', () => {
    expect(readIssueState('https://github.com/x/y/issues/3', 'o/r', answering('{"state":"CLOSED"}'))).toEqual({
      ok: true,
      open: false,
    });
  });
});

describe(toIssueUrl, () => {
  it('accepts an issue URL in any repository and rejects a pull request', () => {
    expect(toIssueUrl('https://github.com/x/y/issues/3', 'o/r')).toBe('https://github.com/x/y/issues/3');
    expect(toIssueUrl('https://github.com/x/y/pull/3', 'o/r')).toBeUndefined();
  });
});

// region | Helpers

function answering(stdout: string): GhRunner {
  return (): GitResult => ({ ok: true, stdout });
}

// endregion | Helpers
