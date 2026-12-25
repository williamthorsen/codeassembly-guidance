/** Checks the report notes against the disposed findings of the run. */
import { CommandError } from '../assess-security/command-error.ts';
import type { ReportNotes } from './report-notes-schemas.ts';
import type { RankedFinding } from './review.ts';

/**
 * Returns a pattern that matches any ID of the given findings, the joined lens findings' included, as a whole token:
 * Neither a letter nor a digit precedes or follows it. Returns null when there is no finding.
 */
export function buildFindingIdPattern(findings: readonly RankedFinding[]): RegExp | null {
  const ids = findings.flatMap(({ finding }) => [finding.id, ...finding.sources]);
  if (ids.length === 0) return null;
  return new RegExp(`(?<![A-Za-z0-9])(?:${[...new Set(ids)].join('|')})(?![A-Za-z0-9])`);
}

/**
 * Refuses notes that name a finding that is not confirmed or changed (`unknown-finding`), notes without a caveat entry
 * for a confirmed or changed finding (`missing-caveat`), and notes whose text contains one of the run's finding IDs,
 * the rejected and the joined lens findings included (`finding-id-in-text`). Reports the first violation, checking
 * the categories in that order and each category in the order of the notes' fields.
 */
export function checkReportNotes(
  notes: ReportNotes,
  findings: { ranked: readonly RankedFinding[]; rejected: readonly RankedFinding[] },
): void {
  const disposed = new Set(findings.ranked.map((entry) => entry.finding.id));
  for (const [field, id] of listReferences(notes)) {
    if (!disposed.has(id)) {
      throw new CommandError(
        'unknown-finding',
        `report-notes.json names ${id} in ${field}, which is not a confirmed or changed finding`,
      );
    }
  }
  const withCaveat = new Set(notes.caveats.map((entry) => entry.finding));
  for (const id of disposed) {
    if (!withCaveat.has(id)) {
      throw new CommandError('missing-caveat', `report-notes.json does not contain a caveat entry for ${id}`);
    }
  }
  const pattern = buildFindingIdPattern([...findings.ranked, ...findings.rejected]);
  if (pattern === null) return;
  for (const [field, text] of listTexts(notes)) {
    const match = pattern.exec(text);
    if (match !== null) {
      throw new CommandError(
        'finding-id-in-text',
        `report-notes.json contains the finding ID ${match[0]} in ${field}; name findings through ID lists only`,
      );
    }
  }
}

// region | Helpers

/** Lists each finding ID that the notes name, with its field, in the order of the notes' fields. */
function listReferences(notes: ReportNotes): Array<[string, string]> {
  const lists = [
    ...notes.researchQuestions.map((entry, index) => [`researchQuestions[${index}].findings`, entry.findings] as const),
    ...notes.caveats.map((entry, index) => [`caveats[${index}].finding`, [entry.finding]] as const),
    ...notes.terms.map((entry, index) => [`terms[${index}].findings`, entry.findings] as const),
    ...notes.recommendations.map((entry, index) => [`recommendations[${index}].findings`, entry.findings] as const),
    ...notes.openQuestions.map((entry, index) => [`openQuestions[${index}].findings`, entry.findings] as const),
  ];
  return lists.flatMap(([field, ids]) => ids.map((id): [string, string] => [field, id]));
}

/** Lists each client-facing text of the notes, with its field, in the order of the notes' fields. */
export function listTexts(notes: ReportNotes): Array<[string, string]> {
  return [
    ['executiveSummary', notes.executiveSummary],
    ...notes.researchQuestions.flatMap((entry, index): Array<[string, string]> => [
      [`researchQuestions[${index}].question`, entry.question],
      [`researchQuestions[${index}].answer`, entry.answer],
    ]),
    ...notes.caveats.flatMap((entry, index): Array<[string, string]> =>
      entry.caveat === null ? [] : [[`caveats[${index}].caveat`, entry.caveat]],
    ),
    ...notes.terms.flatMap((entry, index): Array<[string, string]> => [
      [`terms[${index}].term`, entry.term],
      [`terms[${index}].definition`, entry.definition],
    ]),
    ...notes.studyLimitations.map((text, index): [string, string] => [`studyLimitations[${index}]`, text]),
    ...notes.recommendations.map((entry, index): [string, string] => [
      `recommendations[${index}].recommendation`,
      entry.recommendation,
    ]),
    ...notes.openQuestions.map((entry, index): [string, string] => [
      `openQuestions[${index}].question`,
      entry.question,
    ]),
    ...Object.entries(notes.sections).map(([key, text]): [string, string] => [`sections.${key}`, text]),
  ];
}

// endregion | Helpers
