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
    `Challenge of ${renderList(subjects)}: ${data.verdict}${data.disposition === null ? '' : `, ${data.disposition}`}`,
  'challenges-batched': ({ data }) =>
    `Batched ${renderCount(data.rows, 'finding row')} into ${renderCount(data.batches, 'challenge batch', 'challenge batches')}`,
  'client-notified': ({ subjects, data }) => `Client notified${renderAbout(subjects)}: ${data.note}`,
  correction: ({ subjects, data }) => `Correction${renderAbout(subjects)}: ${data.note}`,
  'coverage-computed': ({ data }) =>
    `Coverage: ${data.read} of ${renderCount(data.readable, 'file')} read across ${renderCount(data.reports, 'report')}${data.complete ? ', complete' : ''}`,
  'disposition-recorded': ({ subjects, data }) =>
    `Reviewer ${data.disposition} ${data.rowType} ${renderList(subjects)}${data.severity === null ? '' : ` at ${data.severity}`}`,
  'item-merged': ({ subjects, data }) =>
    `Merged ${renderList(subjects)} (${data.label}, ${data.severities.join('/')}) from ${data.sources.join(', ')}`,
  'lead-dismissed': ({ subjects, data }) => `Dismissed ${data.tool} lead ${renderList(subjects)} (${data.rule})`,
  'lens-finding': ({ subjects, data }) =>
    `Finding ${renderList(subjects)}: ${data.label} ${data.entry}, likelihood ${data.likelihood} × impact ${data.impact}, ${data.confidence} confidence`,
  'lens-report-received': ({ subjects, data }) =>
    `Lens report ${renderList(subjects)} (${data.label}): ${renderCount(data.findings, 'finding')} over ${renderCount(data.filesRead, 'file')} read`,
  'notice-sent': ({ subjects, data }) => `Notice sent${renderAbout(subjects)}: ${data.note}`,
  'notice-withdrawn': ({ subjects, data }) => `Notice withdrawn${renderAbout(subjects)}: ${data.note}`,
  'overlap-joined': ({ subjects }) => `Joined ${renderList(subjects)} as one flaw`,
  'overlap-kept-apart': ({ subjects }) => `Kept ${renderList(subjects)} apart`,
  'personal-data-result': ({ subjects, data }) => `Personal data (${data.class}) at ${renderList(subjects)}`,
  'queue-built': ({ data }) =>
    `Built the review queue: ${renderCount(data.rows, 'row')}, ${data.recommended} recommended`,
  'reading-depth-set': ({ data }) => `Reading depth set to ${data.depth}`,
  'reading-guide-received': ({ subjects }) => `Reading guide received for ${renderList(subjects)}`,
  'reading-guides-batched': ({ data }) =>
    `Batched ${renderCount(data.files, 'sensitive file')} into ${renderCount(data.batches, 'reading-guide batch', 'reading-guide batches')}`,
  'recommendation-recorded': ({ subjects, data }) =>
    `Recommended ${data.disposition} for ${data.rowType} ${renderList(subjects)}`,
  'refutation-received': ({ subjects, data }) => `Refuter ${data.verdict} ${renderList(subjects)} at ${data.severity}`,
  'refuter-input-written': ({ data }) => `Wrote the refuter's input: ${renderCount(data.items, 'item')}`,
  'report-rendered': ({ data }) => `Rendered ${data.output} with ${renderCount(data.dispositions, 'disposition')}`,
  ruling: ({ subjects, data }) => `Ruling${renderAbout(subjects)}: ${data.note}`,
  'scan-result': ({ subjects, data }) =>
    `${data.tool} result ${renderList(subjects)} (${data.rule})${data.place === 'history' ? ` in history at ${data.commit ?? 'an unknown commit'}` : ''}, ${data.disposition}`,
  'scanner-failed': ({ data }) => `Scanner ${data.name} failed`,
  'scanner-not-run': ({ data }) => `Scanner ${data.name} did not run`,
  'scanner-ran': ({ data }) =>
    `Scanner ${data.name}${data.version === null ? '' : ` ${data.version}`} ran: ${renderCount(data.results, 'result')}`,
  'stage-ended': ({ data }) => `Stage ${data.stage} ended`,
  'stage-started': ({ data }) => `Stage ${data.stage} started`,
  'tree-exported': ({ data }) =>
    `Exported ${data.files} files of ${data.scope.join(', ')} at ${data.commit} for a ${data.purpose}`,
};

/** Renders the subjects of an agent's entry as a clause, or nothing when it has none. */
function renderAbout(subjects: readonly string[]): string {
  return subjects.length === 0 ? '' : ` on ${renderList(subjects)}`;
}

/** Renders a count with its noun, singular for one. */
function renderCount(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

/** Renders subjects as a comma-separated list. */
function renderList(subjects: readonly string[]): string {
  return subjects.join(', ');
}

/** Renders the stage column. */
function renderStage(stage: string | null): string {
  return stage === null ? 'stage –' : `stage ${stage}`;
}

// endregion | Helpers
