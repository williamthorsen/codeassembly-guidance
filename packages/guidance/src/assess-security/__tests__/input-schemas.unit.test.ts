import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { LensReportSchema, RefutationSchema, type Score, severityOf } from '../input-schemas.ts';
import { RecommendationsSchema } from '../queue-input-schemas.ts';
import { readInput } from '../read-input.ts';
import { DispositionsSchema, FindingTextsSchema } from '../report-input-schemas.ts';
import { ReportNotesSchema } from '../report-notes-schemas.ts';
import { buildClosure, buildFinding, buildFlow, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';

const QUESTION = {
  id: 'Q01',
  question: 'Can a user become an admin?',
  findings: ['M03'],
  effect: 'Impact rises to 3.',
};

const SECTION = { key: 'cvss-scores', term: 'SOW 4.2', text: 'Scores follow CVSS 4.0.' };

const THEME = { id: 'T01', rootCause: 'Tokens are trusted.', findings: ['M01'], fix: 'Verify tokens.' };

describe('severityOf', () => {
  it.each<[Score, Score, string]>([
    [3, 3, 'critical'],
    [3, 2, 'high'],
    [2, 3, 'high'],
    [3, 1, 'medium'],
    [1, 3, 'medium'],
    [2, 2, 'medium'],
    [2, 1, 'low'],
    [1, 2, 'low'],
    [1, 1, 'low'],
  ])('rates likelihood %i × impact %i as %s', (likelihood, impact, severity) => {
    expect(severityOf(likelihood, impact)).toBe(severity);
  });
});

describe('LensReportSchema', () => {
  it('accepts a valid report', () => {
    expect(LensReportSchema.safeParse(buildLensReport({ findings: [buildFinding()] })).success).toBe(true);
  });

  it('accepts a closable flow with its closing files and a report with closures', () => {
    const report = buildLensReport({
      findings: [buildFinding()],
      notTraced: [buildFlow({ findings: ['F01'] })],
      closures: [buildClosure()],
    });
    expect(LensReportSchema.safeParse(report).success).toBe(true);
  });

  it('reads an untraced flow without closing files as having none', () => {
    const flow = { file: 'a.ts', line: null, description: 'stops at a queue', findings: [], closableByRead: true };
    const parsed = LensReportSchema.parse({ ...buildLensReport(), notTraced: [flow] });
    expect(parsed.notTraced[0]?.closingFiles).toEqual([]);
  });

  it.each([
    ['a missing section', omitFilesRead(buildLensReport())],
    ['an unknown field', { ...buildLensReport(), extra: true }],
    ['a likelihood outside 1 to 3', { ...buildLensReport(), findings: [{ ...buildFinding(), likelihood: 4 }] }],
    ['a duplicate finding ID', buildLensReport({ findings: [buildFinding(), buildFinding()] })],
    ['an end line below the start line', buildLensReport({ findings: [buildFinding({ startLine: 9, endLine: 3 })] })],
    [
      'an untraced flow without closableByRead',
      {
        ...buildLensReport(),
        notTraced: [{ file: 'a.ts', line: null, description: 'stops at a queue', findings: [] }],
      },
    ],
    [
      'an untraced flow naming an unknown finding',
      buildLensReport({
        notTraced: [
          {
            file: 'a.ts',
            line: null,
            description: 'stops at a queue',
            findings: ['F09'],
            closableByRead: false,
            closingFiles: [],
          },
        ],
      }),
    ],
    [
      'closing files on a flow that a read cannot close',
      buildLensReport({ notTraced: [buildFlow({ closableByRead: false, closingFiles: ['b.ts'] })] }),
    ],
    ['a flow closed twice', buildLensReport({ closures: [buildClosure(), buildClosure()] })],
    [
      'a restated finding on a flow that the read did not close',
      buildLensReport({ closures: [buildClosure({ closed: false })] }),
    ],
    ['a malformed flow reference', buildLensReport({ closures: [buildClosure({ flow: 'owasp-01/1' })] })],
  ])('rejects %s', (_label, report) => {
    expect(LensReportSchema.safeParse(report).success).toBe(false);
  });
});

describe('RefutationSchema', () => {
  it('rejects an item that does not name a merged item', () => {
    const refutation = {
      items: [
        { item: 'F01', verdict: 'upheld', argument: 'x', fromMemory: false, likelihood: 1, impact: 1, condition: null },
      ],
    };
    expect(RefutationSchema.safeParse(refutation).success).toBe(false);
  });
});

describe('RecommendationsSchema and DispositionsSchema', () => {
  it('accept entries for every row type, with a severity on `changed` only', () => {
    const items = [
      {
        row: 'M01',
        disposition: 'changed',
        likelihood: 1,
        impact: 3,
        condition: 'when the user is an admin',
        reason: 'r',
      },
      { row: 'U01', disposition: 'confirmed', reason: 'r' },
      { row: 'C01', disposition: 'confirmed', reason: 'r' },
      { row: 'G01', disposition: 'rejected', reason: 'r' },
      { row: 'gitleaks-03', disposition: 'confirmed', reason: 'r', reviewer: 'B' },
    ];

    expect(DispositionsSchema.safeParse({ reviewer: 'A', items }).success).toBe(true);
    const recommended = items.filter(({ row }) => row !== 'C01').map(({ reviewer: _r, ...item }) => item);
    expect(
      RecommendationsSchema.safeParse({ items: recommended, reading: [{ row: 'C01', note: 'Read the login.' }] })
        .success,
    ).toBe(true);
  });

  it.each(['confirmed', 'rejected'])('refuse a recommended `%s` on a sensitive-code row', (disposition) => {
    const parsed = RecommendationsSchema.safeParse({ items: [{ row: 'C01', disposition, reason: 'r' }] });

    expect(parsed.error?.issues.map(({ message }) => message)).toEqual([
      'C01 is sensitive code, whose reading only the reviewer attests; give it a reading note instead',
    ]);
  });

  it.each([
    ['a row that is not sensitive code', [{ row: 'M01', note: 'n' }]],
    [
      'a row named twice',
      [
        { row: 'C01', note: 'n' },
        { row: 'C01', note: 'n' },
      ],
    ],
    ['an empty note', [{ row: 'C01', note: ' ' }]],
  ])('refuse a reading note for %s', (_label, reading) => {
    expect(RecommendationsSchema.safeParse({ items: [], reading }).success).toBe(false);
  });

  it.each([
    ['a row named twice', [entry('M01'), entry('M01')]],
    ['an unknown row shape', [entry('F01')]],
    ['`changed` without a severity', [{ ...entry('M01'), disposition: 'changed' }]],
    ['a severity without `changed`', [{ ...entry('M01'), likelihood: 1, impact: 1 }]],
    ['an empty reason', [{ ...entry('M01'), reason: ' ' }]],
    ['`consolidated` without `into`', [{ ...entry('M01'), disposition: 'consolidated' }]],
    ['`into` without `consolidated`', [{ ...entry('M01'), into: ['M02'] }]],
    ['a consolidation into itself', [{ ...consolidated('M01', ['M01']) }]],
    ['a consolidation that names a row twice', [{ ...consolidated('M01', ['M02', 'M02']) }]],
    ['a consolidation into a row that is not a finding', [{ ...consolidated('M01', ['U01']) }]],
    ['a consolidation with a severity', [{ ...consolidated('M01', ['M02']), likelihood: 1, impact: 1 }]],
  ])('reject %s', (_label, items) => {
    expect(RecommendationsSchema.safeParse({ items }).success).toBe(false);
    expect(DispositionsSchema.safeParse({ reviewer: 'A', items }).success).toBe(false);
  });

  it('accept a consolidation into one finding and into two', () => {
    const items = [consolidated('M01', ['M02']), consolidated('M03', ['M02', 'M04']), entry('M02'), entry('M04')];

    expect(RecommendationsSchema.safeParse({ items }).success).toBe(true);
    expect(DispositionsSchema.safeParse({ reviewer: 'A', items }).success).toBe(true);
  });

  it('accepts the sensitive files that the reviewer read, and refuses one named twice', () => {
    const items = [entry('M01')];
    expect(DispositionsSchema.safeParse({ reviewer: 'A', items, read: ['C01', 'app/a.ts'] }).success).toBe(true);
    expect(DispositionsSchema.safeParse({ reviewer: 'A', items, read: ['C01', 'C01'] }).success).toBe(false);
  });

  it('accepts an acceptance at a severity and a withdrawal without one, once per finding', () => {
    const accepted = {
      finding: 'M01',
      decision: 'accepted',
      decidedBy: 'CISO',
      decidedOn: '2026-12-01',
      severity: 'high',
    };
    const withdrawn = { finding: 'M02', decision: 'withdrawn', decidedBy: 'CISO', decidedOn: '2026-12-01' };
    const parse = (acceptances: unknown[]) => DispositionsSchema.safeParse({ reviewer: 'A', items: [], acceptances });

    expect(parse([accepted, withdrawn]).success).toBe(true);
    expect(parse([accepted, accepted]).success).toBe(false);
    expect(parse([{ ...accepted, severity: undefined }]).success).toBe(false);
    expect(parse([{ ...withdrawn, severity: 'low' }]).success).toBe(false);
    expect(parse([{ ...accepted, decidedOn: 'last week' }]).success).toBe(false);
  });

  it('requires a reviewer on the dispositions', () => {
    expect(DispositionsSchema.safeParse({ items: [entry('M01')] }).success).toBe(false);
  });
});

describe('FindingTextsSchema', () => {
  const text = { row: 'M01', title: 'Anyone can read every record', description: 'D.', attackPath: 'A.', fix: 'F.' };

  it('accepts a text per finding row, with an optional reviewer', () => {
    expect(
      FindingTextsSchema.safeParse({ reviewer: 'Ada', texts: [text, { ...text, row: 'M02', reviewer: 'Bo' }] }).success,
    ).toBe(true);
  });

  it.each([
    ['a row that is not a finding row', [{ ...text, row: 'U01' }], 'a finding text names a finding row'],
    ['a row named twice', [text, text], 'duplicate row M01'],
    ['a title longer than 120 characters', [{ ...text, title: 'x'.repeat(121) }], '120'],
  ])('refuses %s', (_label, texts, message) => {
    const parsed = FindingTextsSchema.safeParse({ reviewer: 'Ada', texts });

    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toContain(message);
  });
});

describe('ReportNotesSchema', () => {
  it('accepts notes with themes, and notes without them', () => {
    const themed = buildReportNotes({ themes: [THEME, { ...THEME, id: 'T02', findings: ['M03'] }] });

    expect(ReportNotesSchema.safeParse(themed).success).toBe(true);
    expect(ReportNotesSchema.safeParse(buildReportNotes()).success).toBe(true);
  });

  it('accepts notes with questions, a rating rule, limitations, and sections', () => {
    const notes = buildReportNotes({
      questions: [QUESTION],
      ratingRule: 'A finding takes the severity of the likelier answer.',
      limitations: {
        tools: [{ name: 'semgrep', reason: null, term: 'SOW 3.1' }],
        other: [{ subject: 'Dynamic testing', reason: 'Not in scope.', term: null }],
      },
      sections: [SECTION],
    });

    expect(ReportNotesSchema.safeParse(notes).success).toBe(true);
  });

  it.each([
    ['open questions without a rating rule', buildReportNotes({ questions: [QUESTION] })],
    [
      'a duplicate question ID',
      buildReportNotes({ questions: [QUESTION, { ...QUESTION, findings: ['M01'] }], ratingRule: 'Rule.' }),
    ],
    ['a question ID that is not Q and two digits', buildReportNotes({ questions: [{ ...QUESTION, id: 'Q1' }] })],
    ['a question without findings', buildReportNotes({ questions: [{ ...QUESTION, findings: [] }] })],
    ['a section key that is not kebab-case', buildReportNotes({ sections: [{ ...SECTION, key: 'CVSS scores' }] })],
    ['a duplicate section key', buildReportNotes({ sections: [SECTION, SECTION] })],
    ['an unknown overall risk', { ...buildReportNotes(), summary: { overallRisk: 'severe', text: 'x' } }],
    ['a duplicate theme ID', buildReportNotes({ themes: [THEME, { ...THEME, findings: ['M03'] }] })],
    ['a theme ID that is not T and two digits', buildReportNotes({ themes: [{ ...THEME, id: 'T1' }] })],
    ['a theme without findings', buildReportNotes({ themes: [{ ...THEME, findings: [] }] })],
    ['a finding in two themes', buildReportNotes({ themes: [THEME, { ...THEME, id: 'T02' }] })],
  ])('refuses %s', (_label, notes) => {
    expect(ReportNotesSchema.safeParse(notes).success).toBe(false);
  });
});

describe('readInput', () => {
  it('names the file and the failing field', () => {
    const file = path.join(makeScratchDir('security-input-'), 'report.json');
    writeFileSync(file, JSON.stringify(buildLensReport({ batch: '' })));

    expect(() => readInput(file, LensReportSchema)).toThrow(expect.objectContaining({ code: 'invalid-input' }));
    expect(() => readInput(file, LensReportSchema)).toThrow(/report\.json: batch:/);
  });

  it.each([
    ['a missing file', undefined],
    ['a file that is not JSON', '{'],
  ])('reports invalid-input for %s', (_label, content) => {
    const file = path.join(makeScratchDir('security-input-'), 'report.json');
    if (content !== undefined) writeFileSync(file, content);

    expect(() => readInput(file, LensReportSchema)).toThrow(expect.objectContaining({ code: 'invalid-input' }));
  });
});

// region | Helpers

/** Builds an entry that consolidates `row` into the rows of `into`. */
function consolidated(row: string, into: string[]): Record<string, unknown> {
  return { row, disposition: 'consolidated', into, reason: 'The same flaw as the absorbing finding.' };
}

/** Builds a confirmed entry for `row`. */
function entry(row: string): Record<string, unknown> {
  return { row, disposition: 'confirmed', reason: 'Checked against the code.' };
}

/** Returns the report without its `filesRead` section. */
function omitFilesRead(report: ReturnType<typeof buildLensReport>): Record<string, unknown> {
  const { filesRead: _filesRead, ...rest } = report;
  return rest;
}

// endregion | Helpers
