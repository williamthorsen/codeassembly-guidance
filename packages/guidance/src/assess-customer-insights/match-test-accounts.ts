/**
 * Counts the accounts that each test-account marker of a dump source matches, for the classification checkpoint,
 * without recording an account ID or a field value.
 */
import path from 'node:path';

import { readDump } from './dump-reader.ts';
import { ClassificationSchema, ProfileSchema, type TestAccounts } from './dump-schemas.ts';
import {
  getFileSourceDir,
  readInputs,
  readJsonFile,
  requireDumpFormat,
  requireFileSource,
  resolveSourcePath,
  writeJsonFile,
} from './run-files.ts';
import { bindMarkers, summarizeMatches, TestAccountCollector } from './test-accounts.ts';

/** What `match-test-accounts` reports: the record's path and its counts. */
export type MatchTestAccountsResult = { path: string } & Omit<TestAccounts, 'source'>;

/**
 * Streams the source's dump once and writes `file/{source}/test-accounts.json`. The classification need not be
 * confirmed. A source without markers gets an empty record, and its dump is not read. A relative dump path resolves
 * against `root`.
 */
export async function matchTestAccounts(input: {
  runDir: string;
  source: string;
  root: string;
}): Promise<MatchTestAccountsResult> {
  const listed = requireFileSource(input.runDir, input.source);
  const format = requireDumpFormat(listed, 'match-test-accounts');
  const dir = getFileSourceDir(input.runDir, input.source);
  const classification = readJsonFile(
    path.join(dir, 'classification.json'),
    ClassificationSchema,
    'missing-classification',
  );
  const profile = readJsonFile(path.join(dir, 'profile.json'), ProfileSchema, 'missing-profile');
  const markers = readInputs(input.runDir).testAccounts.filter((marker) => marker.source === input.source);
  const collector = new TestAccountCollector(bindMarkers({ markers, classification, profile }));
  if (markers.length > 0) {
    const events = readDump(resolveSourcePath(listed.access, input.root), format);
    for await (const event of events) collector.observe(event);
  }
  const summary = summarizeMatches(collector);
  const recordPath = path.join(dir, 'test-accounts.json');
  writeJsonFile(recordPath, { source: input.source, ...summary } satisfies TestAccounts);
  return { path: recordPath, ...summary };
}
