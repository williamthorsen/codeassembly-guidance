import type { LensFinding, LensReport } from '../input-schemas.ts';

/** Builds a valid lens report for the OWASP Top 10 lens, with any section replaced. */
export function buildLensReport(overrides: Partial<LensReport> = {}): LensReport {
  return {
    lens: { path: 'lenses/owasp-top-10.md', standard: 'OWASP Top 10', edition: '2025', label: 'OWASP Top 10:2025' },
    categories: null,
    passing: [],
    batch: 'app',
    findings: [],
    entriesWithoutFindings: [],
    dismissedLeads: [],
    notTraced: [],
    filesRead: [],
    searchHitsOnly: [],
    ...overrides,
  };
}

/** Builds a valid finding at `file:startLine`, with any field replaced. */
export function buildFinding(overrides: Partial<LensFinding> = {}): LensFinding {
  return {
    id: 'F01',
    entry: 'A01',
    likelihood: 2,
    impact: 3,
    condition: null,
    file: 'app/server.ts',
    startLine: 10,
    endLine: 12,
    flaw: 'The handler returns any account without checking its owner.',
    attackPath: 'An authenticated user requests another account by ID.',
    fix: 'Check that the account belongs to the session user.',
    confidence: 'high',
    seenInPassing: false,
    ...overrides,
  };
}

/** The supplementary lens's header, for a report whose label loses to a standard's. */
export const SUPPLEMENTARY_LENS: LensReport['lens'] = {
  path: 'lenses/supplementary.md',
  standard: 'Supplementary',
  edition: 'ASVS 5.0.0; CWE Top 25 2025',
  label: 'Supplementary',
};
