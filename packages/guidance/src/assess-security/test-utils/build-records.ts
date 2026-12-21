import type { MatchRecordInput, RecordInput } from '../records-schemas.ts';

type InputOf<Type extends RecordInput['type']> = Extract<RecordInput, { type: Type }>;

/** The reviewer, as a person who rules. */
export const REVIEWER = { kind: 'person', name: 'Reviewer' } as const;

/** An agent, which writes observations and advisory records. */
export const AGENT = { kind: 'agent', name: 'assess-security' } as const;

/** Builds the reviewer's transcription of the client's acceptance of M01 at `high`. */
export function buildAcceptance(overrides: Partial<InputOf<'acceptance'>> = {}): InputOf<'acceptance'> {
  return {
    type: 'acceptance',
    by: REVIEWER,
    finding: 'M01',
    decision: 'accepted',
    decidedBy: 'Client CISO',
    decidedOn: '2026-12-01',
    severity: 'high',
    supersedes: null,
    ...overrides,
  };
}

/** Builds the reviewer's approved client-facing text for the finding that `O01` reports. */
export function buildFindingText(overrides: Partial<InputOf<'finding-text'>> = {}): InputOf<'finding-text'> {
  return {
    type: 'finding-text',
    by: REVIEWER,
    observation: 'O01',
    title: 'Anyone can read every customer record',
    description: 'An unauthenticated visitor can download every customer record through the search endpoint.',
    attackPath: 'Send a search request with a crafted term; the server runs it without checking the session.',
    fix: 'Require a session on the search endpoint and bind the term as a query parameter.',
    supersedes: null,
    ...overrides,
  };
}

/** Builds a challenge that agrees with the recommendation on an observation. */
export function buildChallenge(overrides: Partial<InputOf<'challenge'>> = {}): InputOf<'challenge'> {
  return {
    type: 'challenge',
    by: AGENT,
    observation: 'O01',
    verdict: 'agree',
    argument: 'The input reaches the query unescaped.',
    evidence: ['src/db.ts:12'],
    ...overrides,
  };
}

/** Builds a follow-up of an earlier finding, `open` on `O01` by default. */
export function buildFollowUp(overrides: Partial<InputOf<'follow-up'>> = {}): InputOf<'follow-up'> {
  return {
    type: 'follow-up',
    by: REVIEWER,
    finding: 'M01',
    outcome: 'open',
    observation: 'O01',
    duplicateOf: null,
    reason: 'The flaw is still present.',
    supersedes: null,
    ...overrides,
  };
}

/** Builds the helper's link of the earlier finding M01 to `O01`. */
export function buildMatch(overrides: Partial<MatchRecordInput> = {}): MatchRecordInput {
  return {
    type: 'match',
    by: AGENT,
    kind: 'link',
    finding: 'M01',
    observation: 'O01',
    reason: 'The observation reports the same unescaped query.',
    ...overrides,
  };
}

/** Builds a lens observation at `src/db.ts:12`. */
export function buildObservation(overrides: Partial<InputOf<'observation'>> = {}): InputOf<'observation'> {
  return {
    type: 'observation',
    by: AGENT,
    observation: 'O01',
    label: 'SQL injection in the search query',
    entry: 'A03',
    file: 'src/db.ts',
    startLine: 12,
    endLine: 14,
    flaw: 'The search term is concatenated into SQL.',
    attackPath: 'A user submits a crafted search term.',
    fix: 'Pass the term as a bound parameter.',
    references: ['CWE-89'],
    sources: ['injection-01/F01'],
    carriedFrom: null,
    ...overrides,
  };
}

/** Builds the reviewer's ruling that confirms `O01` at likelihood 2 × impact 3. */
export function buildRuling(overrides: Partial<InputOf<'observation-ruling'>> = {}): InputOf<'observation-ruling'> {
  return {
    type: 'observation-ruling',
    by: REVIEWER,
    observation: 'O01',
    ruling: { decision: 'confirmed', likelihood: 2, impact: 3, condition: null },
    reason: 'The query is reachable without authentication.',
    supersedes: null,
    ...overrides,
  };
}

/** Builds the manifest of a first review. */
export function buildRunInput(overrides: Partial<InputOf<'run'>> = {}): InputOf<'run'> {
  return {
    type: 'run',
    by: AGENT,
    commit: 'a'.repeat(40),
    scope: ['src'],
    exclude: [],
    predecessor: null,
    ...overrides,
  };
}
