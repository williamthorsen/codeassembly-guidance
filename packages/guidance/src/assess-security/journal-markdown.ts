/** Renders the run's journal as `journal.md`: one timestamped sentence per entry. */
import { type EntryRenderers, renderEntry } from '@williamthorsen/readout-journal';

import type { JournalEvents, RunJournalEntry } from './journal-schemas.ts';

/** Renders every entry of the journal, in the order in which it was recorded. */
export function renderJournal(entries: readonly RunJournalEntry[]): string {
  const lines = entries.map((entry) => `- \`${entry.at}\` ${renderStage(entry.data.stage)}: ${renderSentence(entry)}`);
  return ['# Journal', '', ...lines, ''].join('\n');
}

/** Renders one entry's sentence, without its time and stage. */
export function renderSentence(entry: RunJournalEntry): string {
  return renderEntry(entry, SENTENCES);
}

// region | Helpers

/** The sentence of each event type. */
const SENTENCES: EntryRenderers<JournalEvents> = {
  'challenge-received': ({ subjects, data }) =>
    `Challenge of ${list(subjects)}: ${data.verdict}${data.disposition === null ? '' : `, ${data.disposition}`}`,
  'challenges-batched': ({ data }) => `Batched ${data.rows} finding rows into ${data.batches} challenges`,
  'client-notified': ({ subjects, data }) => `Client notified${about(subjects)}: ${data.note}`,
  correction: ({ subjects, data }) => `Correction${about(subjects)}: ${data.note}`,
  'coverage-computed': ({ data }) =>
    `Coverage: ${data.read} of ${data.readable} files read across ${data.reports} reports${data.complete ? ', complete' : ''}`,
  'disposition-recorded': ({ subjects, data }) =>
    `Reviewer ${data.disposition} ${data.rowType} ${list(subjects)}${data.severity === null ? '' : ` at ${data.severity}`}`,
  'item-merged': ({ subjects, data }) =>
    `Merged ${list(subjects)} (${data.label}, ${data.severities.join('/')}) from ${data.sources.join(', ')}`,
  'lead-dismissed': ({ subjects, data }) => `Dismissed ${data.tool} lead ${list(subjects)} (${data.rule})`,
  'lens-finding': ({ subjects, data }) =>
    `Finding ${list(subjects)}: ${data.label} ${data.entry}, likelihood ${data.likelihood} × impact ${data.impact}, ${data.confidence} confidence`,
  'lens-report-received': ({ subjects, data }) =>
    `Lens report ${list(subjects)} (${data.label}): ${data.findings} findings over ${data.filesRead} files read`,
  'notice-sent': ({ subjects, data }) => `Notice sent${about(subjects)}: ${data.note}`,
  'notice-withdrawn': ({ subjects, data }) => `Notice withdrawn${about(subjects)}: ${data.note}`,
  'overlap-joined': ({ subjects }) => `Joined ${list(subjects)} as one flaw`,
  'overlap-kept-apart': ({ subjects }) => `Kept ${list(subjects)} apart`,
  'personal-data-result': ({ subjects, data }) => `Personal data (${data.class}) at ${list(subjects)}`,
  'queue-built': ({ data }) => `Built the review queue: ${data.rows} rows, ${data.recommended} recommended`,
  'reading-depth-set': ({ data }) => `Reading depth set to ${data.depth}`,
  'reading-guide-received': ({ subjects }) => `Reading guide received for ${list(subjects)}`,
  'reading-guides-batched': ({ data }) => `Batched ${data.files} sensitive files into ${data.batches} reading guides`,
  'recommendation-recorded': ({ subjects, data }) =>
    `Recommended ${data.disposition} for ${data.rowType} ${list(subjects)}`,
  'refutation-received': ({ subjects, data }) => `Refuter ${data.verdict} ${list(subjects)} at ${data.severity}`,
  'refuter-input-written': ({ data }) => `Wrote the refuter's input: ${data.items} items`,
  'report-rendered': ({ data }) => `Rendered ${data.output} with ${data.dispositions} dispositions`,
  ruling: ({ subjects, data }) => `Ruling${about(subjects)}: ${data.note}`,
  'scan-result': ({ subjects, data }) =>
    `${data.tool} result ${list(subjects)} (${data.rule})${data.place === 'history' ? ` in history at ${data.commit ?? 'an unknown commit'}` : ''}, ${data.disposition}`,
  'scanner-failed': ({ data }) => `Scanner ${data.name} failed`,
  'scanner-not-run': ({ data }) => `Scanner ${data.name} did not run`,
  'scanner-ran': ({ data }) =>
    `Scanner ${data.name}${data.version === null ? '' : ` ${data.version}`} ran: ${data.results} results`,
  'stage-ended': ({ data }) => `Stage ${data.stage} ended`,
  'stage-started': ({ data }) => `Stage ${data.stage} started`,
  'tree-exported': ({ data }) =>
    `Exported ${data.files} files of ${data.scope.join(', ')} at ${data.commit} for a ${data.purpose}`,
};

/** Renders the subjects of an agent's entry as a clause, or nothing when it has none. */
function about(subjects: readonly string[]): string {
  return subjects.length === 0 ? '' : ` on ${list(subjects)}`;
}

/** Renders subjects as a comma-separated list. */
function list(subjects: readonly string[]): string {
  return subjects.join(', ');
}

/** Renders the stage column. */
function renderStage(stage: string | null): string {
  return stage === null ? 'stage –' : `stage ${stage}`;
}

// endregion | Helpers
