/** Builds a run whose support source has a theme file, and findings that cite its themes. */
import path from 'node:path';

import type { Themes } from '../coding-schemas.ts';
import type { Finding } from '../finding-schemas.ts';
import { mergeFindings } from '../merge.ts';
import { getFileSourceDir, writeJsonFile } from '../run-files.ts';
import { INVOICE_EXCERPT } from './coding-fixture.ts';
import { buildConversationLines, makePreparedRun, SOURCE_ID } from './prepared-source.ts';
import { buildFinding, buildThemeEvidence, UNTESTED_SECOND_SOURCE, WINDOW } from './run-fixture.ts';

const AGREED = { both: 10, firstOnly: 0, secondOnly: 0, neither: 30, percentAgreement: 100, kappa: 1 };

/**
 * Returns a theme file of 60 coded conversations, 48 of them customer conversations: an invoice problem in the
 * billing area with two excerpts, and a request outside every area.
 */
export function buildThemes(overrides: Partial<Themes> = {}): Themes {
  return {
    source: SOURCE_ID,
    codebookVersion: 2,
    population: 60,
    sample: { size: 60, method: 'whole' },
    coded: 60,
    notCustomer: 12,
    customerConversations: 48,
    withoutTheme: 6,
    themes: [
      {
        id: 'T01',
        name: 'Invoice errors',
        kind: 'problem',
        area: 'billing',
        conversations: 12,
        percentOfCustomer: 25,
        excerpts: [
          { conversation: 'C0001', text: INVOICE_EXCERPT },
          { conversation: 'C0002', text: 'the invoice total is wrong again' },
        ],
      },
      {
        id: 'T03',
        name: 'Dark mode',
        kind: 'request',
        area: null,
        conversations: 3,
        percentOfCustomer: 6.3,
        excerpts: [{ conversation: 'C0003', text: 'please add a dark theme' }],
      },
    ],
    agreement: {
      sharedSize: 50,
      sharedExcludesPilot: true,
      sharedInRevision: 0,
      customerConversation: { both: 40, firstOnly: 1, secondOnly: 1, neither: 8, percentAgreement: 96, kappa: 0.86 },
      themeBase: 40,
      overall: { both: 12, firstOnly: 2, secondOnly: 2, neither: 64, percentAgreement: 95, kappa: 0.83 },
      themes: [
        { id: 'T01', ...AGREED },
        { id: 'T03', ...AGREED, both: 2, neither: 38 },
      ],
    },
    talliedAt: '2026-12-22T00:00:00.000Z',
    ...overrides,
  };
}

/** Returns a finding of the problems-and-needs lens that cites the invoice theme and quotes its first excerpt. */
export function buildThemeFinding(overrides: Partial<Finding> = {}): Finding {
  return buildFinding({
    id: 'PN-F01',
    lens: 'Problems and needs',
    claim: 'Wrong invoice totals are the most reported billing problem.',
    metric: { name: 'conversations that report a wrong invoice', counts: 'conversations', window: WINDOW, value: '12' },
    evidence: [buildThemeEvidence()],
    ...overrides,
  });
}

/**
 * Creates a run whose support source `intercom` is prepared and has a theme file, with those findings as the
 * problems-and-needs lens's. Returns the run directory.
 */
export function makeThemedRun(findings: readonly Finding[], themes: Themes = buildThemes()): string {
  const runDir = makePreparedRun(buildConversationLines(3));
  writeThemes(runDir, themes);
  writeJsonFile(path.join(runDir, 'lenses', 'problems-and-needs.json'), { lens: 'Problems and needs', findings });
  return runDir;
}

/** Writes the theme file of the source `intercom`. */
export function writeThemes(runDir: string, themes: Themes = buildThemes()): void {
  writeJsonFile(path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json'), themes);
}

/**
 * Creates a themed run whose one finding quotes two excerpts of the invoice theme, the second with the given text,
 * merged and refuted, with a confirming recommendation. Returns the run directory.
 */
export function makeRefutedThemedRun(secondExcerpt = 'the invoice total is wrong again'): string {
  const excerpts = [
    { conversation: 'C0001', text: INVOICE_EXCERPT },
    { conversation: 'C0002', text: secondExcerpt },
  ];
  const base = buildThemes();
  const themes = {
    ...base,
    themes: base.themes.map((theme) => (theme.id === 'T01' ? { ...theme, excerpts } : theme)),
  };
  const runDir = makeThemedRun([buildThemeFinding({ evidence: [buildThemeEvidence({ excerpts })] })], themes);
  mergeFindings({ runDir, joins: [] });
  writeJsonFile(path.join(runDir, 'refutation.json'), {
    refutations: [
      {
        finding: 'PN-F01',
        tests: [{ test: 'coding-reliability', result: 'passes', argument: 'Each kappa is at least 0.6.' }],
        verdict: 'upheld',
        strength: 'moderate',
        argument: 'The count holds.',
        secondSource: UNTESTED_SECOND_SOURCE,
      },
    ],
  });
  writeJsonFile(path.join(runDir, 'recommendations.json'), {
    recommendations: [{ finding: 'PN-F01', disposition: 'confirmed', reason: 'Plausible.' }],
  });
  return runDir;
}
