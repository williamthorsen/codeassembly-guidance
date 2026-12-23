/** The checks of the client-facing prose of the report notes, and the engagement terms that the notes cite. */
import type { DeliverableProblem } from './deliverable-facts.ts';
import { SEVERITIES } from './input-schemas.ts';
import type { ReportResult } from './report.ts';
import type { ReportNotes } from './report-input-schemas.ts';

/** An engagement term that the deliverable cites, with the field of the report notes that cites it. */
export interface TermCitation {
  where: string;
  term: string;
}

/** What the prose is checked against besides the report: the run's lens slugs and the names of its tools. */
export interface ProseContext {
  report: ReportResult;
  lensSlugs: readonly string[];
  toolNames: readonly string[];
}

/** The words that name a step or a part of the review, which a client cannot resolve, each matched with its plural. */
export const PROCESS_WORDS: readonly string[] = [
  'assessor',
  'batch',
  'challenger',
  'disposition',
  'lens',
  'mapper',
  'queue',
  'refutation',
  'refuter',
  'run directory',
  'stage',
];

/**
 * Checks each client-facing text of the notes, in the order of the notes' fields, for a count of findings that
 * disagrees with the deliverable's counts, a finding ID that names no finding of the report, an identifier of the run
 * other than a finding ID, and a process word.
 */
export function checkProse(notes: ReportNotes, context: ProseContext): DeliverableProblem[] {
  const known = new Set([...context.report.findings, ...context.report.resolved].map(({ id }) => id));
  const internal = buildInternalPattern(context);
  return listTexts(notes).flatMap(([where, text]) => [
    ...checkCounts(where, text, context.report),
    ...text
      .matchAll(FINDING_ID_PATTERN)
      .map(([id]) => id)
      .filter((id) => !known.has(id))
      .map((id) => ({ kind: 'unknown-finding' as const, where, found: id })),
    ...text.matchAll(internal).map(([id]) => ({ kind: 'internal-id' as const, where, found: id })),
    ...text.matchAll(PROCESS_WORD_PATTERN).map(([word]) => ({ kind: 'process-word' as const, where, found: word })),
  ]);
}

/** Lists each engagement term that the notes cite, with its field, in the order of the notes' fields. */
export function listCitations(notes: ReportNotes): TermCitation[] {
  const { tools, other } = notes.limitations;
  const cited = [
    ...tools.map(({ term }, index) => ({ where: `limitations.tools[${index}].term`, term })),
    ...other.map(({ term }, index) => ({ where: `limitations.other[${index}].term`, term })),
    ...notes.sections.map(({ term }, index) => ({ where: `sections[${index}].term`, term })),
  ];
  return cited.filter((citation): citation is TermCitation => citation.term !== null);
}

// region | Helpers

/** A finding ID as a whole token. */
const FINDING_ID_PATTERN = /(?<![A-Za-z0-9])M\d{2,}(?![A-Za-z0-9])/g;

/** The ID of a run's observation, sensitive-code row, coverage group, untraced flow, limit, question, or theme. */
const RUN_ID_SOURCE = '[OCGULQT]\\d{2,}';

/** The number words that a count may be written in, by value. */
const NUMBER_WORDS: readonly string[] = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];

/** A number as a whole word: digits or a number word. */
const NUMBER_PATTERN = new RegExp(String.raw`(?<![\w.-])(\d+|${NUMBER_WORDS.join('|')})(?![\w.-])`, 'gi');

/** A word that is a number, as `NUMBER_PATTERN` matches one. */
const WHOLE_NUMBER_PATTERN = new RegExp(String.raw`^(?:\d+|${NUMBER_WORDS.join('|')})$`, 'i');

/** The endings with which a severity's word names it: `high`, `high-severity`, `high-risk`. */
const SEVERITY_SUFFIXES: readonly string[] = ['', '-severity', '-risk'];

/** How many words after a number the noun that it counts may appear. */
const COUNT_WINDOW = 3;

const PROCESS_WORD_PATTERN = new RegExp(
  `(?<![A-Za-z])(?:${PROCESS_WORDS.map((word) => buildPluralSource(word)).join('|')})(?![A-Za-z])`,
  'gi',
);

/**
 * Builds the pattern of the run's identifiers other than finding IDs, as whole tokens. A lens slug without a hyphen
 * is an ordinary word, such as `supplementary`, and is left out.
 */
function buildInternalPattern({ lensSlugs, toolNames }: ProseContext): RegExp {
  const leads = toolNames.map((name) => String.raw`${escapeRegExp(name)}-\d{2,}`);
  const slugs = lensSlugs.filter((slug) => slug.includes('-')).map((slug) => escapeRegExp(slug));
  return new RegExp(`(?<![A-Za-z0-9-])(?:${[RUN_ID_SOURCE, ...leads, ...slugs].join('|')})(?![A-Za-z0-9-])`, 'g');
}

/** Builds the pattern source of a process word or its plural, with any whitespace between its words. */
function buildPluralSource(word: string): string {
  const spaced = word.replaceAll(' ', String.raw`\s+`);
  return spaced.endsWith('y') ? `${spaced.slice(0, -1)}(?:y|ies)` : `${spaced}(?:e?s)?`;
}

/**
 * Checks each number in the text that counts a severity or findings within `COUNT_WINDOW` words against the
 * deliverable's count of that severity or of every finding. A number followed by `of` is not a count.
 */
function checkCounts(where: string, text: string, report: ReportResult): DeliverableProblem[] {
  const problems: DeliverableProblem[] = [];
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    const value = parseNumber(match[0]);
    const after = text.slice(match.index + match[0].length);
    const noun = findCountedNoun(after);
    if (noun === undefined) continue;
    const expected =
      noun === 'findings' ? report.findings.length : report.findings.filter(({ severity }) => severity === noun).length;
    if (value === expected) continue;
    const label = noun === 'findings' ? 'findings' : `${noun} findings`;
    problems.push({ kind: 'count', where, found: `${match[0]} ${label}`, expected: `${expected} ${label}` });
  }
  return problems;
}

/** Escapes the characters of a string that a regular expression treats as syntax. */
function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Returns the severity, or `findings`, that the first words of the text name, within `COUNT_WINDOW` words, or
 * undefined when `of` or another number comes first or none does.
 */
function findCountedNoun(text: string): (typeof SEVERITIES)[number] | 'findings' | undefined {
  const words = text
    .trimStart()
    .split(/\s+/, COUNT_WINDOW)
    .map((word) => word.toLowerCase().replaceAll(/[^a-z0-9-]/g, ''));
  for (const [index, word] of words.entries()) {
    if (index === 0 && word === 'of') return undefined;
    if (WHOLE_NUMBER_PATTERN.test(word)) return undefined;
    const severity = SEVERITIES.find((value) => SEVERITY_SUFFIXES.some((suffix) => word === `${value}${suffix}`));
    if (severity !== undefined) return severity;
    if (word === 'finding' || word === 'findings') return 'findings';
  }
  return undefined;
}

/** Lists each client-facing text of the notes, with its field, in the order of the notes' fields. */
function listTexts(notes: ReportNotes): Array<[string, string]> {
  const { tools, other, recorded = [] } = notes.limitations;
  return [
    ['summary.text', notes.summary.text],
    ...notes.questions.flatMap((question, index): Array<[string, string]> => [
      [`questions[${index}].question`, question.question],
      [`questions[${index}].effect`, question.effect],
    ]),
    ...optional('ratingRule', notes.ratingRule),
    ...tools.flatMap(({ reason }, index) => optional(`limitations.tools[${index}].reason`, reason)),
    ...other.flatMap((limit, index): Array<[string, string]> => [
      [`limitations.other[${index}].subject`, limit.subject],
      [`limitations.other[${index}].reason`, limit.reason],
      ...optional(`limitations.other[${index}].area`, limit.area),
      ...optional(`limitations.other[${index}].answeredBy`, limit.answeredBy),
    ]),
    ...recorded.flatMap((limit, index): Array<[string, string]> => [
      ...optional(`limitations.recorded[${index}].reason`, limit.reason),
      ...optional(`limitations.recorded[${index}].area`, limit.area),
      ...optional(`limitations.recorded[${index}].answeredBy`, limit.answeredBy),
    ]),
    ...(notes.themes ?? []).flatMap((theme, index): Array<[string, string]> => [
      [`themes[${index}].rootCause`, theme.rootCause],
      [`themes[${index}].fix`, theme.fix],
    ]),
    ...notes.recommendations.first.map((text, index): [string, string] => [`recommendations.first[${index}]`, text]),
    ...notes.recommendations.furtherWork.map((text, index): [string, string] => [
      `recommendations.furtherWork[${index}]`,
      text,
    ]),
    ...notes.sections.map(({ text }, index): [string, string] => [`sections[${index}].text`, text]),
  ];
}

/** Returns the field and its text as one entry, or none when the field has no text. */
function optional(where: string, text: string | null | undefined): Array<[string, string]> {
  return text === null || text === undefined ? [] : [[where, text]];
}

/** Returns the value of a number written in digits or as a number word. */
function parseNumber(word: string): number {
  const index = NUMBER_WORDS.indexOf(word.toLowerCase());
  return index === -1 ? Number(word) : index;
}

// endregion | Helpers
