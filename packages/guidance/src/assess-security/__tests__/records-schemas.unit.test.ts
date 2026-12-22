import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { RecordInputSchema, StoredRecordSchema } from '../records-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  AGENT,
  buildAcceptance,
  buildChallenge,
  buildFindingText,
  buildFollowUp,
  buildMatch,
  buildObservation,
  buildRuling,
  buildRunInput,
  REVIEWER,
} from '../test-utils/build-records.ts';

const STORED = { id: 'r-1', at: '2026-12-19T10:00:00.000Z' };
const RUN_ID = '0b5f3c1e-7d2a-4c8b-9e6f-1a2b3c4d5e6f';

describe('RecordInputSchema', () => {
  it.each([
    ['a run', buildRunInput()],
    ['an observation', buildObservation()],
    ['a carried observation without sources', buildObservation({ sources: [], carriedFrom: 'M01' })],
    ['an observation that the reviewer added', buildObservation({ by: REVIEWER, sources: [], addedBy: REVIEWER.name })],
    [
      'a refutation',
      {
        type: 'refutation',
        by: AGENT,
        observation: 'O01',
        verdict: 'upheld',
        argument: 'A guard upstream may filter the term.',
        fromMemory: false,
        likelihood: 2,
        impact: 3,
        condition: null,
      },
    ],
    [
      'a recommendation',
      { type: 'recommendation', by: AGENT, observation: 'O01', disposition: 'confirmed', reason: 'Reachable.' },
    ],
    ['a challenge', buildChallenge()],
    ['a confirming ruling', buildRuling()],
    ['a rejecting ruling', buildRuling({ ruling: { decision: 'rejected' } })],
    ['a consolidating ruling', buildRuling({ ruling: { decision: 'consolidated', into: ['O02', 'O03'] } })],
    [
      'a consolidating recommendation',
      {
        type: 'recommendation',
        by: AGENT,
        observation: 'O01',
        disposition: 'consolidated',
        into: ['M02'],
        reason: 'Same flaw.',
      },
    ],
    ['an open follow-up', buildFollowUp()],
    ['a fixed follow-up', buildFollowUp({ outcome: 'fixed' })],
    ['a not-retested follow-up', buildFollowUp({ outcome: 'not-retested', observation: null })],
    ['a duplicate follow-up', buildFollowUp({ outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' })],
    ['an acceptance', buildAcceptance()],
    ['a withdrawal', buildAcceptance({ decision: 'withdrawn', severity: null })],
    ['a finding text', buildFindingText()],
    [
      'a finding text with approved locations and a weakness',
      buildFindingText({
        locations: [{ file: 'src/db.ts', startLine: 12, endLine: null }],
        weakness: { cwe: 'CWE-89', name: 'SQL Injection' },
      }),
    ],
  ])('accepts %s', (_label, record) => {
    expect(RecordInputSchema.safeParse(record).success).toBe(true);
  });

  it.each([
    ['a ruling by an agent', buildRuling({ by: AGENT }), 'only a person rules'],
    ['a follow-up by an agent', buildFollowUp({ by: AGENT }), 'only a person rules'],
    ['an acceptance by an agent', buildAcceptance({ by: AGENT }), 'only a person rules'],
    ['a finding text by an agent', buildFindingText({ by: AGENT }), 'only a person rules'],
    ['a finding text with an empty fix', buildFindingText({ fix: ' ' }), ''],
    ['a title longer than a heading takes', buildFindingText({ title: 'x'.repeat(121) }), ''],
    ['a finding text with an empty list of locations', buildFindingText({ locations: [] }), ''],
    [
      'an approved location whose end is above its start',
      buildFindingText({ locations: [{ file: 'src/db.ts', startLine: 12, endLine: 3 }] }),
      'is below startLine',
    ],
    [
      'a weakness that is not a CWE',
      buildFindingText({ weakness: { cwe: 'OWASP-A03', name: 'Injection' } }),
      'expected CWE- followed by digits',
    ],
    ['an acceptance without a severity', buildAcceptance({ severity: null }), '`accepted` needs the severity'],
    ['a withdrawal with a severity', buildAcceptance({ decision: 'withdrawn' }), '`withdrawn` takes no severity'],
    ['an acceptance dated with a time', buildAcceptance({ decidedOn: '2026-12-01T10:00:00Z' }), ''],
    ['`open` without an observation', buildFollowUp({ observation: null }), '`open` needs an observation'],
    [
      '`not-retested` with an observation',
      buildFollowUp({ outcome: 'not-retested' }),
      '`not-retested` takes no observation',
    ],
    ['`not-retested` without a reason', buildFollowUp({ outcome: 'not-retested', observation: null, reason: ' ' }), ''],
    [
      '`duplicate-of` without a target',
      buildFollowUp({ outcome: 'duplicate-of', observation: null }),
      '`duplicate-of` needs the finding',
    ],
    [
      'a finding that duplicates itself',
      buildFollowUp({ outcome: 'duplicate-of', observation: null, duplicateOf: 'M01' }),
      'cannot duplicate itself',
    ],
    ['a duplicate target on `fixed`', buildFollowUp({ outcome: 'fixed', duplicateOf: 'M02' }), 'only `duplicate-of`'],
    ['an observation without sources', buildObservation({ sources: [] }), 'names its sources'],
    [
      'an added observation by an agent',
      buildObservation({ sources: [], addedBy: AGENT.name }),
      'is by the person who added it',
    ],
    [
      'an added observation by another person',
      buildObservation({ by: REVIEWER, sources: [], addedBy: 'Someone Else' }),
      'is by the person who added it',
    ],
    [
      'an added observation with lens sources',
      buildObservation({ by: REVIEWER, addedBy: REVIEWER.name }),
      'has no lens sources',
    ],
    ['an end line below the start line', buildObservation({ endLine: 3 }), 'is below startLine'],
    [
      'a disagreeing challenge without a disposition',
      buildChallenge({ verdict: 'disagree' }),
      '`disagree` needs a disposition',
    ],
    [
      'a `changed` recommendation without a severity',
      { type: 'recommendation', by: AGENT, observation: 'O01', disposition: 'changed', reason: 'Lower.' },
      '`changed` needs likelihood and impact',
    ],
    ['a consolidating ruling without a target', buildRuling({ ruling: { decision: 'consolidated', into: [] } }), ''],
    [
      'a recommendation that consolidates its observation into its own row',
      {
        type: 'recommendation',
        by: AGENT,
        observation: 'O01',
        disposition: 'consolidated',
        into: ['M01'],
        reason: 'Same flaw.',
      },
      'M01 cannot be consolidated into itself',
    ],
    ['a record ID from the caller', { ...buildRuling(), id: 'r-4' }, 'Unrecognized key'],
    ['a seal from the caller', { type: 'seal', by: REVIEWER, minted: [] }, ''],
  ])('refuses %s', (_label, record, message) => {
    const parsed = RecordInputSchema.safeParse(record);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message).join('; ')).toContain(message);
  });
});

describe('the match record', () => {
  it('is stored, and is refused as a record that `record` appends', () => {
    expect(StoredRecordSchema.safeParse({ ...STORED, ...buildMatch() }).success).toBe(true);
    expect(RecordInputSchema.safeParse(buildMatch()).success).toBe(false);
  });

  it.each([
    ['a link without an observation', buildMatch({ observation: null })],
    ['an outside-export match with an observation', buildMatch({ kind: 'outside-export' })],
  ])('refuses %s', (_label, record) => {
    expect(StoredRecordSchema.safeParse({ ...STORED, ...record }).success).toBe(false);
  });
});

describe('StoredRecordSchema', () => {
  it('accepts a run with a resolved predecessor, and a seal that mints a finding', () => {
    const records = [
      { ...STORED, ...buildRunInput(), runId: RUN_ID, predecessor: { path: '/runs/one', runId: RUN_ID } },
      {
        ...STORED,
        type: 'seal',
        by: AGENT,
        minted: [{ finding: 'M03', observation: 'O01', evidence: withoutRecordFields(buildObservation()) }],
      },
    ];

    expect(records.map((record) => StoredRecordSchema.safeParse(record).success)).toEqual([true, true]);
  });

  it('refuses a stored record without its ID and time', () => {
    expect(StoredRecordSchema.safeParse(buildRuling()).success).toBe(false);
  });
});

describe('schema and validate', () => {
  it.each(['record', 'stored-record'])('prints the union of record types for --kind %s', (kind) => {
    const result = runCli(['schema', '--kind', kind], buildContext('/'));

    expect(result).toMatchObject({ ok: true, kind, schema: { oneOf: expect.any(Array) } });
  });

  it('validates a record file and names the failing field of an invalid one', () => {
    const dir = makeScratchDir('security-record-kind-');
    const valid = path.join(dir, 'valid.json');
    const invalid = path.join(dir, 'invalid.json');
    writeFileSync(valid, JSON.stringify(buildFollowUp()));
    writeFileSync(invalid, JSON.stringify(buildFollowUp({ observation: null })));

    expect(runCli(['validate', '--kind', 'record', '--file', valid], buildContext(dir))).toMatchObject({ ok: true });
    expect(runCli(['validate', '--kind', 'record', '--file', invalid], buildContext(dir))).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('observation: `open` needs an observation'),
    });
  });
});

// region | Helpers

/** Returns an observation input without the fields that a seal's evidence does not copy. */
function withoutRecordFields(record: ReturnType<typeof buildObservation>): Omit<typeof record, 'by' | 'type'> {
  const { by: _by, type: _type, ...evidence } = record;
  return evidence;
}

// endregion | Helpers
