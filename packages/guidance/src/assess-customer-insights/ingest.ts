/** Scans one round's saved answers for personal data before an agent reads them. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { findClasses, PERSONAL_DATA_CLASSES, type PersonalDataClass } from '../assess-security/personal-data.ts';
import { getRoundDir, requireRelaySource, writeJsonFile } from './run-files.ts';

/** The result of a scan, which `ingest.json` records. Hits name a line and a class, never a value. */
export interface IngestRecord {
  ingested: boolean;
  acceptedVisible: boolean;
  hits: Array<{ line: number; class: PersonalDataClass }>;
  scannedAt: string;
}

/**
 * Scans `answers.md` of one round and writes `ingest.json` beside it, replacing an earlier scan. The round is ingested
 * when the scan finds nothing, or when the developer accepts the hits.
 */
export function ingestAnswers(input: {
  runDir: string;
  source: string;
  round: number;
  acceptVisible: boolean;
  now: Date;
}): IngestRecord {
  requireRelaySource(input.runDir, input.source);
  const roundDir = getRoundDir(input.runDir, input.source, input.round);
  const answersPath = path.join(roundDir, 'answers.md');
  if (!existsSync(answersPath)) throw new CommandError('missing-answers', `${answersPath} does not exist`);
  const hits = readFileSync(answersPath, 'utf8')
    .split('\n')
    .flatMap((text, index) =>
      findClasses(text, PERSONAL_DATA_CLASSES).map((dataClass) => ({ line: index + 1, class: dataClass })),
    );
  const record: IngestRecord = {
    ingested: hits.length === 0 || input.acceptVisible,
    acceptedVisible: hits.length > 0 && input.acceptVisible,
    hits,
    scannedAt: input.now.toISOString(),
  };
  writeJsonFile(path.join(roundDir, 'ingest.json'), record);
  return record;
}

/** Returns whether a round's latest scan ingested its answers. */
export function isIngested(roundDir: string): boolean {
  const file = path.join(roundDir, 'ingest.json');
  if (!existsSync(file)) return false;
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return typeof parsed === 'object' && parsed !== null && 'ingested' in parsed && parsed.ingested === true;
}
