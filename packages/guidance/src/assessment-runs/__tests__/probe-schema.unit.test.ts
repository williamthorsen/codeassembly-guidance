import { describe, expect, it } from 'vitest';

import { parseProbeOutput, PROBE_VERSION } from '../probe-schema.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

describe(parseProbeOutput, () => {
  it('accepts a conforming output with known and unknown signals', () => {
    const output = {
      probeVersion: PROBE_VERSION,
      kind: 'code-health',
      repository: 'owner/repo',
      scopes: [
        {
          scope: 'packages/guidance',
          exists: true,
          lastRun: { time: '2026-06-01T12:00:00Z', ticket: '#1' },
          lastRecord: buildRunRecord(),
          signals: { churn: { value: 0.4 }, 'rulebook-versions': { value: null, detail: 'no rulebooks recorded' } },
        },
        { scope: 'packages/other', exists: true, lastRun: null, signals: {} },
      ],
      warnings: [{ scope: 'packages/other', message: 'never assessed' }],
    };

    expect(parseProbeOutput(output)).toStrictEqual({ ok: true, output });
  });

  it('accepts a warning code from the probe codes and rejects any other', () => {
    const output = { probeVersion: PROBE_VERSION, kind: 'code-health', repository: 'owner/repo', scopes: [] };

    expect(parseProbeOutput({ ...output, warnings: [{ code: 'scope-moved', message: 'moved' }] }).ok).toBe(true);
    expect(
      parseProbeOutput({ ...output, warnings: [{ code: 'store-not-refreshed', message: 'stale' }] }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('warnings.0.code'),
    });
  });

  it('accepts a last run at a calendar date or an instant, without a ledger record, and rejects any other time', () => {
    const output = (time: string) => ({
      probeVersion: PROBE_VERSION,
      kind: 'prose',
      repository: 'owner/repo',
      scopes: [{ scope: '.', exists: true, lastRun: { time }, signals: {} }],
      warnings: [],
    });

    expect(parseProbeOutput(output('2026-12-27')).ok).toBe(true);
    expect(parseProbeOutput(output('2026-12-27T08:00:00Z')).ok).toBe(true);
    expect(parseProbeOutput(output('2026-12-27T08:00Z'))).toMatchObject({
      ok: false,
      message: expect.stringContaining('scopes.0.lastRun.time'),
    });
    expect(parseProbeOutput(output('2026-13-45')).ok).toBe(false);
  });

  it('names each issue of a non-conforming output', () => {
    const result = parseProbeOutput({
      probeVersion: 1,
      kind: 'code-health',
      repository: 'owner/repo',
      scopes: [{ scope: 'a', exists: true, lastRun: null, signals: { churn: { value: -1 } } }],
      warnings: [],
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.message).toMatch(/probeVersion.*scopes\.0\.signals\.churn\.value/s);
  });
});
