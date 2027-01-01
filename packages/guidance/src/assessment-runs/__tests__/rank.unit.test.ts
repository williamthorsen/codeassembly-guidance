import { describe, expect, it } from 'vitest';

import type { ProbeScope } from '../probe-schema.ts';
import { classifyScope, orderEntries, type ScopeInput } from '../rank.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

const SIGNALS = {
  churn: { threshold: 0.25, exclude: [] },
  age: { threshold: 180, exclude: [] },
  'rulebook-versions': { threshold: 1, exclude: [] },
};

describe(classifyScope, () => {
  it('scores a scope by its highest ratio, so that several signals below threshold are not due', () => {
    const entry = classifyScope(
      input({ signals: { churn: { value: 0.2 }, age: { value: 170 }, 'rulebook-versions': { value: 0 } } }),
    );

    expect(entry).toMatchObject({ status: 'scored', due: false });
    expect(entry.score).toBeCloseTo(170 / 180);
    expect(entry.signals.map((signal) => signal.name)).toEqual(['age', 'churn', 'rulebook-versions']);
  });

  it('never lets an unknown signal raise a score, and scores null when every signal is unknown', () => {
    const partly = classifyScope(input({ signals: { churn: { value: 0.5 }, 'rulebook-versions': { value: null } } }));
    const unknown = classifyScope(input({ signals: { 'rulebook-versions': { value: null } } }));

    expect(partly).toMatchObject({ score: 2, due: true });
    expect(partly.signals.find((signal) => signal.name === 'age')).toEqual({
      name: 'age',
      value: null,
      threshold: 180,
      ratio: null,
    });
    expect(unknown).toMatchObject({ status: 'scored', score: null, due: false });
  });

  it('sets apart a missing scope, a gated scope, and a pending scope, in that order of precedence', () => {
    const openTicket = [{ url: 'https://github.com/owner/repo/issues/9', unit: 'packages/guidance' }];

    expect(classifyScope(input({ exists: false, lastTicket: 'open' })).status).toBe('missing');
    expect(classifyScope(input({ lastTicket: 'open', openTickets: openTicket })).status).toBe('gated');
    expect(classifyScope(input({ openTickets: openTicket })).status).toBe('pending');
    expect(classifyScope(input({ lastRun: null, openTickets: openTicket })).status).toBe('pending');
  });

  it('sets apart a moved scope as pending when an open ticket names its earlier path, and keeps that path', () => {
    const openTicket = [{ url: 'https://github.com/owner/repo/issues/9', unit: 'packages/old' }];
    const entry = classifyScope(input({ movedFrom: 'packages/old', openTickets: openTicket }));

    expect(entry).toMatchObject({ status: 'pending', movedFrom: 'packages/old' });
  });

  it('does not count the ticket that the last record cites as pending', () => {
    const cited = [{ url: 'https://github.com/owner/repo/issues/1', unit: 'packages/guidance' }];

    expect(classifyScope(input({ openTickets: cited, lastTicket: 'closed' })).status).toBe('scored');
  });

  it('ranks a scope whose ticket lookups failed on its signals', () => {
    const entry = classifyScope(
      input({ openTickets: undefined, lastTicket: 'unknown', signals: { churn: { value: 0.5 } } }),
    );

    expect(entry).toMatchObject({ status: 'scored', score: 2 });
  });

  it('scores a scope whose last run has neither a ticket nor a ledger record, and never gates it', () => {
    const lastRun = { time: '2026-12-27' };
    const entry = classifyScope(input({ lastRun, lastTicket: 'none', signals: { churn: { value: 0.5 } } }));

    expect(entry).toMatchObject({ status: 'scored', score: 2, lastRun, lastRecord: null });
  });

  it("names the skill of the entry's kind", () => {
    expect(classifyScope(input({})).skill).toBe('assess-code-health');
  });

  it('reports a never-assessed scope without a score', () => {
    expect(classifyScope(input({ lastRun: null, signals: {} }))).toMatchObject({
      status: 'never-assessed',
      score: null,
      due: false,
    });
  });
});

describe(orderEntries, () => {
  it('puts never-assessed scopes above every scored scope, then orders by score with null last', () => {
    const entries = [
      classifyScope(input({ scope: 'packages/low', signals: { churn: { value: 0.1 } } })),
      classifyScope(input({ scope: 'packages/unknown', signals: {} })),
      classifyScope(input({ scope: 'packages/high', signals: { churn: { value: 10 } } })),
      classifyScope(input({ scope: 'packages/new', lastRun: null, signals: {} })),
    ];

    expect(orderEntries(entries).map((entry) => entry.scope)).toEqual([
      'packages/new',
      'packages/high',
      'packages/low',
      'packages/unknown',
    ]);
  });
});

// region | Helpers

/** Builds a classifier input for an existing, recorded scope without open tickets, with `overrides` applied. */
function input(overrides: {
  scope?: string;
  exists?: boolean;
  lastRun?: ProbeScope['lastRun'];
  signals?: ProbeScope['signals'];
  openTickets?: ScopeInput['openTickets'];
  lastTicket?: ScopeInput['lastTicket'];
  movedFrom?: string;
}): ScopeInput {
  const scope = overrides.scope ?? 'packages/guidance';
  return {
    repository: 'owner/repo',
    kind: 'code-health',
    skill: 'assess-code-health',
    probed: {
      scope,
      exists: overrides.exists ?? true,
      ...recordedRun(scope, overrides.lastRun),
      signals: overrides.signals ?? {},
      ...(overrides.movedFrom !== undefined && { movedFrom: overrides.movedFrom }),
    },
    signals: SIGNALS,
    openTickets: 'openTickets' in overrides ? overrides.openTickets : [],
    lastTicket: overrides.lastTicket ?? 'closed',
  };
}

/** States a recorded scope's last run from a built record, or the given last run without a ledger record. */
function recordedRun(
  scope: string,
  lastRun: ProbeScope['lastRun'] | undefined,
): Pick<ProbeScope, 'lastRecord' | 'lastRun'> {
  if (lastRun !== undefined) return { lastRun };
  const record = buildRunRecord({ scope });
  return { lastRun: { time: record.time, ticket: record.ticket }, lastRecord: record };
}

// endregion | Helpers
