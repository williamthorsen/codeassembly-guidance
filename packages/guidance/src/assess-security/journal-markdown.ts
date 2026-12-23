/** Renders the run's journal as `journal.md`: one timestamped sentence per entry. */
import { type EntryRenderers, renderEntry } from '@williamthorsen/readout-journal';
import { pluralizeWithCount } from '@williamthorsen/toolbelt.strings';

import type { JournalEvents, RunJournalEntry } from './journal-schemas.ts';

/** Renders every entry of the journal, in the order in which it was recorded. */
export function renderJournal(entries: readonly RunJournalEntry[]): string {
  const lines = entries.map((entry) => `- \`${entry.at}\` ${renderStage(entry.data.stage)}: ${renderSentence(entry)}`);
  return ['# Journal', '', ...lines, ''].join('\n');
}

/** Renders one entry's sentence, without its time and stage. */
export function renderSentence(entry: RunJournalEntry): string {
  return renderEntry(entry, SENTENCE_RENDERERS);
}

// region | Helpers

/** The renderer of each event type's sentence. */
const SENTENCE_RENDERERS: EntryRenderers<JournalEvents> = {
  'attestation-recorded': ({ subjects, data: { counts } }) =>
    `Reviewer read ${counts.filesRead} of ${pluralizeWithCount(counts.files, 'file')} of ${renderList(subjects)}`,
  'challenge-received': ({ subjects, data }) =>
    `Challenge of ${renderList(subjects)}: ${data.verdict}${data.disposition === null ? '' : `, ${data.disposition}`}`,
  'challenges-batched': ({ data: { counts } }) =>
    `Batched ${pluralizeWithCount(counts.rows, 'finding row')} into ${pluralizeWithCount(counts.batches, 'challenge batch', 'challenge batches')}`,
  'client-notified': ({ subjects, data }) => `Client notified${renderAbout(subjects)}: ${data.note}`,
  correction: ({ subjects, data }) => `Correction${renderAbout(subjects)}: ${data.note}`,
  'coverage-computed': ({ data: { counts, complete } }) =>
    `Coverage: ${counts.filesRead} of ${pluralizeWithCount(counts.readableFiles, 'file')} read across ${pluralizeWithCount(counts.reports, 'report')}${complete ? ', complete' : ''}`,
  'deliverable-checked': ({ data: { passed, counts } }) =>
    `Checked the deliverable: ${passed ? 'passed' : pluralizeWithCount(counts.problems, 'problem')}${counts.skippedBlocks > 0 ? `, ${pluralizeWithCount(counts.skippedBlocks, 'block')} not placed` : ''}`,
  'disposition-recorded': ({ subjects, data }) =>
    `Reviewer ${data.disposition} ${data.rowType} ${renderList(subjects)}${data.severity === null ? '' : ` at ${data.severity}`}`,
  'finding-added': ({ subjects, data }) => `Reviewer added ${renderList(subjects)} in round ${data.round}`,
  'finding-carried': ({ subjects }) =>
    `Carried ${renderList(subjects.slice(0, 1))} into ${renderList(subjects.slice(1))}`,
  'finding-linked': ({ subjects }) => `Linked ${renderList(subjects.slice(0, 1))} to ${renderList(subjects.slice(1))}`,
  'finding-outside-export': ({ subjects }) => `${renderList(subjects)} is outside the export`,
  'item-merged': ({ subjects, data }) =>
    `Merged ${renderList(subjects)} (${data.label}, ${data.severities.join('/')}) from ${data.sources.join(', ')}`,
  'lead-dismissed': ({ subjects, data }) => `Dismissed ${data.tool} lead ${renderList(subjects)} (${data.rule})`,
  'lens-finding': ({ subjects, data }) =>
    `Finding ${renderList(subjects)}: ${data.label} ${data.standardEntry}, likelihood ${data.likelihood} × impact ${data.impact}, ${data.confidence} confidence`,
  'lens-report-received': ({ subjects, data }) =>
    `Lens report ${renderList(subjects)} (${data.label}): ${pluralizeWithCount(data.counts.findings, 'finding')} over ${pluralizeWithCount(data.counts.filesRead, 'file')} read`,
  'limit-added': ({ subjects, data }) => `Reviewer recorded ${renderList(subjects)} in round ${data.round}`,
  'match-input-written': ({ data }) =>
    `Wrote the match input: ${pluralizeWithCount(data.counts.items, 'item')} and ${pluralizeWithCount(data.counts.findings, 'earlier finding')}`,
  'notice-sent': ({ subjects, data }) => `Notice sent${renderAbout(subjects)}: ${data.note}`,
  'notice-withdrawn': ({ subjects, data }) => `Notice withdrawn${renderAbout(subjects)}: ${data.note}`,
  'overlap-joined': ({ subjects }) => `Joined ${renderList(subjects)} as one flaw`,
  'overlap-kept-apart': ({ subjects }) => `Kept ${renderList(subjects)} apart`,
  'personal-data-result': ({ subjects, data }) => `Personal data (${data.class}) at ${renderList(subjects)}`,
  'queue-built': ({ data: { counts } }) =>
    `Built the review queue: ${pluralizeWithCount(counts.rows, 'row')}, ${counts.recommendedRows} recommended`,
  'reading-depth-set': ({ data }) => `Reading depth set to ${data.depth}`,
  'reading-guide-received': ({ subjects }) => `Reading guide received for ${renderList(subjects)}`,
  'reading-guides-batched': ({ data: { counts } }) =>
    `Batched ${pluralizeWithCount(counts.files, 'sensitive file')} into ${pluralizeWithCount(counts.batches, 'reading-guide batch', 'reading-guide batches')}`,
  'record-appended': ({ subjects, data }) =>
    `Recorded ${data.recordType} ${renderList(subjects)}, by ${data.authorKind === 'person' ? 'a person' : 'an agent'}`,
  'recommendation-recorded': ({ subjects, data }) =>
    `Recommended ${data.disposition} for ${data.rowType} ${renderList(subjects)}`,
  'refutation-received': ({ subjects, data }) => `Refuter ${data.verdict} ${renderList(subjects)} at ${data.severity}`,
  'refuter-input-written': ({ data }) => `Wrote the refuter's input: ${pluralizeWithCount(data.counts.items, 'item')}`,
  'report-rendered': ({ data }) =>
    `Rendered ${data.outputFile} with ${pluralizeWithCount(data.counts.dispositions, 'disposition')}`,
  ruling: ({ subjects, data }) => `Ruling${renderAbout(subjects)}: ${data.note}`,
  'run-sealed': ({ subjects, data }) =>
    `Sealed the run in ${subjects[0] ?? 'its records'}, minting ${pluralizeWithCount(data.counts.minted, 'finding')}${data.counts.minted > 0 ? `: ${renderList(subjects.slice(1))}` : ''}`,
  'scan-result': ({ subjects, data }) =>
    `${data.tool} result ${renderList(subjects)} (${data.rule})${data.place === 'history' ? ` in history at ${data.commit ?? 'an unknown commit'}` : ''}, ${data.disposition}`,
  'scanner-failed': ({ data }) => `Scanner ${data.name} failed`,
  'scanner-not-run': ({ data }) => `Scanner ${data.name} did not run`,
  'scanner-ran': ({ data }) =>
    `Scanner ${data.name}${data.version === null ? '' : ` ${data.version}`} ran: ${pluralizeWithCount(data.counts.results, 'result')}${(data.counts.visible ?? 0) > 0 ? `, ${data.counts.visible} visible in show` : ''}`,
  'stage-ended': ({ data }) => `Stage ${data.stage} ended`,
  'stage-started': ({ data }) => `Stage ${data.stage} started`,
  'traces-batched': ({ data: { counts } }) =>
    `Grouped ${pluralizeWithCount(counts.flows, 'closable untraced flow')} into ${pluralizeWithCount(counts.groups, 'trace-closure group')}${counts.ungroupedFlows > 0 ? `; ${pluralizeWithCount(counts.ungroupedFlows, 'flow')} named no closing file` : ''}`,
  'tree-exported': ({ data }) =>
    `Exported ${pluralizeWithCount(data.counts.files, 'file')} of ${data.scopePaths.join(', ')} at ${data.commit} for a ${data.purpose}${data.revealFlagged === true ? ', with flagged lines revealed' : ''}`,
};

/** Renders the subjects of an agent's entry as a clause, or nothing when it has none. */
function renderAbout(subjects: readonly string[]): string {
  return subjects.length === 0 ? '' : ` on ${renderList(subjects)}`;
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
