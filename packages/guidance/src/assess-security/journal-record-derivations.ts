/** The journal entries of the records that `add`, `match`, `record`, `rule`, and `seal` append. */
import { readAddedItems } from './add.ts';
import { buildDraft, type CommandAction, type Draft, findStage, type RunSnapshot } from './journal-drafts.ts';
import { MATCH_FILE } from './match.ts';
import { readRunRecords, RECORDS_FILE } from './records-file.ts';
import type { StoredRecord } from './records-schemas.ts';

/** Derives each finding that `add` appended as the reviewer's observation, then each limit of the round. */
export function deriveAdd(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const round = after.record.additions?.rounds.at(-1);
  if (round === undefined) return [];
  const data = { stage: findStage(after), round: round.round, reasonFile: round.input };
  const findings = readRunRecords(action.runDir)
    .slice(before.recordCount)
    .flatMap((record): Draft[] =>
      record.type === 'observation' && record.addedBy !== undefined
        ? [buildDraft('finding-added', [`M${record.observation.slice(1)}`], data)]
        : [],
    );
  const limits = readAddedItems(action.runDir, after.record)
    .limits.filter((limit) => limit.round === round.round)
    .map(({ id }) => buildDraft('limit-added', [id], data));
  return [...findings, ...limits];
}

/** Derives each link, carried finding, and finding outside the export that `match` appended. */
export function deriveMatch(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const stage = findStage(after);
  const data = { stage, reasonFile: MATCH_FILE };
  return readRunRecords(action.runDir)
    .slice(before.recordCount)
    .flatMap((record): Draft[] => {
      if (record.type === 'observation' && record.carriedFrom !== null) {
        return [buildDraft('finding-carried', [record.carriedFrom, `M${record.observation.slice(1)}`], data)];
      }
      if (record.type !== 'match') return [];
      if (record.kind === 'outside-export') return [buildDraft('finding-outside-export', [record.finding], data)];
      return [buildDraft('finding-linked', [record.finding, `M${(record.observation ?? '').slice(1)}`], data)];
    });
}

/** Derives the record that `record` appended. */
export function deriveRecord(_before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const record = readRunRecords(action.runDir).at(-1);
  if (record === undefined || !isAppendedByRecord(record)) return [];
  return [draftRecordAppended(record, after)];
}

/** Derives each ruling that `rule` appended. */
export function deriveRule(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  return readRunRecords(action.runDir)
    .slice(before.recordCount)
    .flatMap((record) => (isAppendedByRecord(record) ? [draftRecordAppended(record, after)] : []));
}

/** Derives the seal that `seal` appended, with the findings that it minted. */
export function deriveSeal(_before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const seal = readRunRecords(action.runDir).at(-1);
  if (seal?.type !== 'seal') return [];
  const minted = seal.minted.map(({ finding }) => finding);
  return [
    buildDraft('run-sealed', [seal.id, ...minted], { stage: findStage(after), counts: { minted: minted.length } }),
  ];
}

// region | Helpers

/** A record that `record` or `rule` appends. */
type RecordAppended = Exclude<StoredRecord, { type: 'match' | 'seal' }>;

/** Drafts the entry of one appended record: its ID and the observation or finding that it concerns. */
function draftRecordAppended(record: RecordAppended, after: RunSnapshot): Draft {
  const subject = findRecordSubject(record);
  return buildDraft('record-appended', subject === undefined ? [record.id] : [record.id, subject], {
    stage: findStage(after),
    recordType: record.type,
    authorKind: record.by.kind,
    reasonFile: RECORDS_FILE,
  });
}

/** Returns the observation or finding that a record concerns, or undefined for a run record. */
function findRecordSubject(record: RecordAppended): string | undefined {
  if (record.type === 'run') return undefined;
  return record.type === 'follow-up' || record.type === 'acceptance' ? record.finding : record.observation;
}

/** Returns whether `record` or `rule` appended the record, rather than the helper's `match` or `seal`. */
function isAppendedByRecord(record: StoredRecord): record is RecordAppended {
  return record.type !== 'match' && record.type !== 'seal';
}

// endregion | Helpers
