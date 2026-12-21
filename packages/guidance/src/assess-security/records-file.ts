/** Reads a run's `records.jsonl` and indexes the records that are in force, the latest of each supersession chain. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { CommandError } from './command-error.ts';
import { joinLocations, listLocations } from './locations.ts';
import { type StoredRecord, type StoredRecordOf, StoredRecordSchema } from './records-schemas.ts';

/** The records file's name inside the run directory. */
export const RECORDS_FILE = 'records.jsonl';

/** A run's records, indexed by what each one concerns. */
export interface RunIndex {
  manifest: StoredRecordOf<'run'>;
  observations: ReadonlyMap<string, StoredRecordOf<'observation'>>;
  /** Each observation's ruling in force, by observation ID. */
  rulings: ReadonlyMap<string, StoredRecordOf<'observation-ruling'>>;
  /** Each match of an earlier finding, in record order. */
  matches: ReadonlyArray<StoredRecordOf<'match'>>;
  /** Each earlier finding's follow-up in force, by finding ID. */
  followUps: ReadonlyMap<string, StoredRecordOf<'follow-up'>>;
  /** The client's decision in force on each earlier finding's risk, by finding ID. */
  acceptances: ReadonlyMap<string, StoredRecordOf<'acceptance'>>;
  /** Each observation's client-facing finding text in force, by observation ID. */
  texts: ReadonlyMap<string, StoredRecordOf<'finding-text'>>;
  /** The IDs of the records that a later record supersedes. */
  superseded: ReadonlySet<string>;
  seal: StoredRecordOf<'seal'> | undefined;
}

/** Indexes a run's records. The first record must be the run's manifest. */
export function indexRun(records: readonly StoredRecord[], file: string): RunIndex {
  const [manifest] = records;
  if (manifest?.type !== 'run') {
    throw new CommandError('invalid-records', `${file}: the first record is not the run record`);
  }
  const superseded = new Set<string>();
  for (const record of records) {
    const supersedes =
      record.type === 'observation-ruling' ||
      record.type === 'follow-up' ||
      record.type === 'acceptance' ||
      record.type === 'finding-text';
    if (supersedes && record.supersedes !== null) {
      superseded.add(record.supersedes);
    }
  }
  const observations = new Map<string, StoredRecordOf<'observation'>>();
  const rulings = new Map<string, StoredRecordOf<'observation-ruling'>>();
  const followUps = new Map<string, StoredRecordOf<'follow-up'>>();
  const acceptances = new Map<string, StoredRecordOf<'acceptance'>>();
  const texts = new Map<string, StoredRecordOf<'finding-text'>>();
  const matches: Array<StoredRecordOf<'match'>> = [];
  let seal: StoredRecordOf<'seal'> | undefined;
  for (const record of records) {
    if (record.type === 'observation') observations.set(record.observation, record);
    if (superseded.has(record.id)) continue;
    switch (record.type) {
      case 'observation-ruling':
        rulings.set(record.observation, record);
        break;
      case 'follow-up':
        followUps.set(record.finding, record);
        break;
      case 'acceptance':
        acceptances.set(record.finding, record);
        break;
      case 'finding-text':
        texts.set(record.observation, record);
        break;
      case 'match':
        matches.push(record);
        break;
      case 'seal':
        seal = record;
        break;
      default:
        break;
    }
  }
  return { manifest, observations, rulings, matches, followUps, acceptances, texts, superseded, seal };
}

/**
 * Returns an observation of the run as the evidence of the flaw that it reports, with the locations of each observation
 * that the run's rulings in force consolidate into it after its own, or undefined when the run does not contain it.
 */
export function readObservationEvidence(
  index: RunIndex,
  observation: string,
): StoredRecordOf<'observation'> | undefined {
  const record = index.observations.get(observation);
  if (record === undefined) return undefined;
  const absorbed = index.rulings
    .values()
    .filter(({ ruling }) => ruling.decision === 'consolidated' && ruling.into.includes(observation))
    .map(({ observation: other }) => index.observations.get(other))
    .filter((other) => other !== undefined)
    .map((other) => listLocations(other))
    .toArray();
  if (absorbed.length === 0) return record;
  return { ...record, locations: joinLocations(listLocations(record), absorbed) };
}

/**
 * Returns the records of `runDir`, refusing a run without `records.jsonl` as `missing-records`, and a line that is not
 * a record, or a record ID out of sequence, as `invalid-records`.
 */
export function readRunRecords(runDir: string): StoredRecord[] {
  const file = path.join(runDir, RECORDS_FILE);
  if (!existsSync(file)) throw new CommandError('missing-records', `${runDir} does not contain ${RECORDS_FILE}`);
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
  return lines.map((line, index) => {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch (error) {
      throw new CommandError('invalid-records', `${file}:${index + 1} is not JSON: ${describeError(error)}`);
    }
    const parsed = StoredRecordSchema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`);
      throw new CommandError('invalid-records', `${file}:${index + 1}: ${issues.join('; ')}`);
    }
    if (parsed.data.id !== `r-${index + 1}`) {
      throw new CommandError('invalid-records', `${file}:${index + 1}: expected ID r-${index + 1}`);
    }
    return parsed.data;
  });
}
