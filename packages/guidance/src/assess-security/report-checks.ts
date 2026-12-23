/** The checks that `buildReport` makes on the report notes and the finding texts before it renders anything. */
import { CommandError } from './command-error.ts';
import type { RecordedLimit } from './merge-schemas.ts';
import type { ReportFinding } from './report-finding.ts';
import type { ReportNotes } from './report-input-schemas.ts';
import { listTemplateBlocks, listTemplateSections, type ReportBlock, type ReportTemplate } from './report-template.ts';
import {
  CLIENT_RECORDS_BRIEF_VERSION,
  DELIVERABLE_BRIEF_VERSION,
  FINDING_TEXT_BRIEF_VERSION,
  type ToolRecord,
} from './schemas.ts';

/** The blocks that cite open questions by ID, which `limitations` states. */
const QUESTION_CITING_BLOCKS: readonly ReportBlock[] = ['summary-of-findings', 'detailed-findings'];

/** What `checkNotes` checks the notes against: the run's findings, tools, limits, and brief, and the template. */
export interface NotesContext {
  findings: readonly ReportFinding[];
  tools: readonly ToolRecord[];
  limits: readonly RecordedLimit[];
  template: ReportTemplate;
  briefVersion: number;
}

/**
 * Refuses notes that do not match the run's findings, tools, and limits or the template's sections, naming what
 * differs, and, from the brief that requires them, notes whose themes do not cover every final finding, whose limits
 * lack their client-facing fields, or that lack the `document` of the deliverable's cover.
 */
export function checkNotes(notes: ReportNotes, run: NotesContext): void {
  const { findings, tools, template, briefVersion } = run;
  const unlisted = findings.filter(({ condition, questions }) => condition !== null && questions.length === 0);
  if (unlisted.length > 0) {
    const ids = unlisted.map(({ id }) => id).join(', ');
    throw new CommandError('invalid-input', `no open question lists the conditional findings ${ids}`);
  }
  const finalIds = new Set(findings.map(({ id }) => id));
  const unknown = new Set(notes.questions.flatMap((question) => question.findings))
    .difference(finalIds)
    .values()
    .toArray();
  if (unknown.length > 0) {
    throw new CommandError(
      'invalid-input',
      `the open questions name rows that are not final findings: ${unknown.join(', ')}`,
    );
  }
  checkThemes(notes, finalIds, briefVersion);
  checkLimits(notes, finalIds, run);
  if (briefVersion >= DELIVERABLE_BRIEF_VERSION && notes.document === undefined) {
    throw new CommandError('invalid-input', "the report notes have no document, which states the deliverable's cover");
  }
  const toolNames = new Set(tools.map(({ name }) => name));
  const unknownTools = notes.limitations.tools.map(({ name }) => name).filter((name) => !toolNames.has(name));
  if (unknownTools.length > 0) {
    throw new CommandError('invalid-input', `the baseline does not contain the tools ${unknownTools.join(', ')}`);
  }
  const directives = listTemplateSections(template);
  const keys = new Set(notes.sections.map(({ key }) => key));
  const unfilled = directives.filter((key) => !keys.has(key));
  if (unfilled.length > 0) {
    throw new CommandError('invalid-input', `the report notes have no section ${unfilled.join(', ')}`);
  }
  const unplaced = notes.sections.map(({ key }) => key).filter((key) => !directives.includes(key));
  if (unplaced.length > 0) {
    throw new CommandError('invalid-input', `${template.file} does not place the sections ${unplaced.join(', ')}`);
  }
  const blocks = listTemplateBlocks(template);
  const citing = QUESTION_CITING_BLOCKS.filter((block) => blocks.includes(block));
  if (notes.questions.length > 0 && citing.length > 0 && !blocks.includes('limitations')) {
    throw new CommandError(
      'invalid-input',
      `${template.file} places "${citing.join('", "')}", which cites open questions, without "limitations", which states them`,
    );
  }
}

/**
 * Refuses, in a run begun under the brief that introduced finding texts, a final finding without the reviewer's
 * approved text, as the seal does. A finding not retested keeps the text of an earlier run, which a run begun under an
 * earlier brief did not record, so it shows its lens wording without one. From the brief that requires it, each such
 * text also needs a weakness, which is `invalid-input`.
 */
export function checkTexts(findings: readonly ReportFinding[], briefVersion: number): void {
  if (briefVersion < FINDING_TEXT_BRIEF_VERSION) return;
  const checked = findings.filter(({ followUp }) => followUp?.status !== 'not-retested');
  const untexted = checked.filter(({ text }) => text === null).map(({ id }) => id);
  if (untexted.length > 0) {
    throw new CommandError(
      'missing-finding-texts',
      `findings without an approved finding text: ${untexted.join(', ')}`,
      {
        findings: untexted,
      },
    );
  }
  if (briefVersion < CLIENT_RECORDS_BRIEF_VERSION) return;
  const unclassified = checked.filter(({ text }) => text !== null && text.weakness === undefined).map(({ id }) => id);
  if (unclassified.length > 0) {
    throw new CommandError('invalid-input', `finding texts without a weakness: ${unclassified.join(', ')}`);
  }
}

// region | Helpers

/**
 * Refuses limits that name a row that is not a final finding, or a recorded limit that the run does not contain, and,
 * from brief 27, a limit without its client-facing fields and a recorded limit without its entry.
 */
function checkLimits(notes: ReportNotes, finalIds: ReadonlySet<string>, { limits, briefVersion }: NotesContext): void {
  const { other, recorded = [] } = notes.limitations;
  const named = new Set([...other, ...recorded].flatMap(({ findings = [] }) => findings));
  const unknown = named.difference(finalIds).values().toArray();
  if (unknown.length > 0) {
    throw new CommandError('invalid-input', `the limits name rows that are not final findings: ${unknown.join(', ')}`);
  }
  const recordedIds = new Set(limits.map(({ id }) => id));
  const unrecorded = recorded.map(({ limit }) => limit).filter((limit) => !recordedIds.has(limit));
  if (unrecorded.length > 0) {
    throw new CommandError('invalid-input', `the run did not record the limits ${unrecorded.join(', ')}`);
  }
  if (briefVersion < CLIENT_RECORDS_BRIEF_VERSION) return;
  const incomplete = other.filter((entry) => !hasClientFields(entry)).map(({ subject }) => subject);
  if (incomplete.length > 0) {
    throw new CommandError(
      'invalid-input',
      `limits without an area, findings, and who can answer them: ${incomplete.join('; ')}`,
    );
  }
  const stated = new Set(recorded.filter((entry) => hasClientFields(entry)).map(({ limit }) => limit));
  const unstated = limits.map(({ id }) => id).filter((id) => !stated.has(id));
  if (unstated.length > 0) {
    throw new CommandError(
      'invalid-input',
      `the report notes do not state an area, findings, and who can answer the recorded limits ${unstated.join(', ')}`,
    );
  }
}

/** Refuses themes that name a row that is not a final finding, and, from brief 27, a final finding in no theme. */
function checkThemes(notes: ReportNotes, finalIds: ReadonlySet<string>, briefVersion: number): void {
  const themed = new Set((notes.themes ?? []).flatMap(({ findings }) => findings));
  const unknown = themed.difference(finalIds).values().toArray();
  if (unknown.length > 0) {
    throw new CommandError('invalid-input', `the themes name rows that are not final findings: ${unknown.join(', ')}`);
  }
  if (briefVersion < CLIENT_RECORDS_BRIEF_VERSION) return;
  if (notes.themes === undefined) throw new CommandError('invalid-input', 'the report notes have no themes');
  const unthemed = finalIds.difference(themed).values().toArray();
  if (unthemed.length > 0) {
    throw new CommandError('invalid-input', `no theme lists the final findings ${unthemed.join(', ')}`);
  }
}

/** Returns whether a limit states its area, its dependent findings, and who can answer it. */
function hasClientFields(limit: {
  area?: string | undefined;
  findings?: string[] | undefined;
  answeredBy?: string | undefined;
}): boolean {
  return limit.area !== undefined && limit.findings !== undefined && limit.answeredBy !== undefined;
}

// endregion | Helpers
