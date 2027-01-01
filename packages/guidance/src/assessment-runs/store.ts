/**
 * Resolves the store of assessment-run records from the global preferences and the KB registry, and places and writes
 * one record file per run.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readGlobalPreferences } from '../derive-session-context/read-preferences.ts';
import { resolveStoreByName } from '../kb-shared/resolve-store-by-name.ts';
import { isErrorCode, isRecord } from '../lib/type-guards.ts';
import { type AssessmentRun, AssessmentRunSchema } from './schema.ts';
import type { RecordReadWarning } from './warning-codes.ts';

/** The directory under a store's root that contains the records. */
export const RECORDS_DIR = path.join('content', 'assessment-runs');

/** The preference that names the store, as the global preferences file states it. */
export const STORE_PREFERENCE = 'assessment_records.store';

/** The store resolved for writing, or the reason that it could not be. */
export type ResolveRunStoreOutcome =
  | { ok: true; name: string; path: string }
  | { ok: false; error: 'store-not-configured' | 'unknown-store' | 'readonly-store'; message: string };

/** A recorded scope with its newest valid record, and the warnings that reading its records raised. */
export interface ScopeRecords {
  scope: string;
  newest: AssessmentRun | undefined;
  warnings: RecordReadWarning[];
}

/**
 * Returns each scope that the store records for `repository` and `kind`, decoded from its scope key, with its newest
 * record: the greatest file name that parses as a record. Each newer file that does not parse becomes a warning.
 */
export function listScopeRecords(storePath: string, repository: string, kind: string): ScopeRecords[] {
  const [owner = '', name = ''] = repository.split('/', 2);
  const kindDir = path.join(storePath, RECORDS_DIR, owner, name, kind);
  const scopes: ScopeRecords[] = [];
  for (const scopeKey of readDirectoryNames(kindDir)) {
    const scope = decodeScopeKey(scopeKey);
    const warnings: RecordReadWarning[] = [];
    let newest: AssessmentRun | undefined;
    const files = readDirectoryNames(path.join(kindDir, scopeKey))
      .filter((file) => file.endsWith('.json'))
      .toReversed();
    for (const file of files) {
      const record = readRecordFile(path.join(kindDir, scopeKey, file));
      if (record !== undefined) {
        newest = record;
        break;
      }
      warnings.push({
        code: 'record-unparseable',
        message: `the record ${path.join(kindDir, scopeKey, file)} does not parse; reading an older one`,
      });
    }
    scopes.push({ scope, newest, warnings });
  }
  return scopes;
}

/**
 * Resolves the store that `assessment_records.store` names in the global preferences under `home`, through the KB
 * registry under the same `home`. The `write` mode refuses a store that the registry marks read-only; the `read` mode
 * accepts one.
 */
export async function resolveRunStore(home: string, mode: 'read' | 'write' = 'write'): Promise<ResolveRunStoreOutcome> {
  const preferences = await readGlobalPreferences(home);
  const section = preferences['assessment_records'];
  const name = isRecord(section) ? section['store'] : undefined;
  if (typeof name !== 'string' || name === '') {
    return {
      ok: false,
      error: 'store-not-configured',
      message: `${STORE_PREFERENCE} is not set in ${path.join(home, '.agents', 'preferences.yaml')}`,
    };
  }
  const outcome = await resolveStoreByName({ name, home });
  if (outcome.ok) return { ok: true, name: outcome.store.name, path: outcome.store.path };
  if (outcome.reason === 'readonly-store') {
    if (mode === 'read') return { ok: true, name: outcome.name, path: outcome.path };
    return { ok: false, error: 'readonly-store', message: `the store ${name} is registered as read-only` };
  }
  const cause = outcome.registryError === undefined ? '' : ` (${outcome.registryError})`;
  return { ok: false, error: 'unknown-store', message: `the KB registry does not register ${name}${cause}` };
}

/**
 * Returns the record's file under `storePath`: one directory per repository, kind, and scope, and one file per run,
 * named for its time. The scope is URL-encoded, with `.` as `%2E`, so that distinct scopes never share a directory.
 */
export function buildRecordPath(storePath: string, record: AssessmentRun): string {
  const [owner = '', name = ''] = record.repository.split('/', 2);
  const scopeKey = record.scope === '.' ? '%2E' : encodeURIComponent(record.scope);
  const stamp = record.time.replaceAll(/[-:]/g, '').replace('T', '-');
  return path.join(storePath, RECORDS_DIR, owner, name, record.kind, scopeKey, `${stamp}.json`);
}

/** Rewrites a path under `home` in `~/` form, so that it reads the same on every machine; leaves another as given. */
export function toHomeForm(filePath: string, home: string): string {
  if (filePath === home) return '~';
  return filePath.startsWith(home + path.sep) ? `~/${filePath.slice(home.length + 1)}` : filePath;
}

/**
 * Writes the record to a new file, creating its directories; returns false, without writing, when the file already
 * exists, so that a record is never overwritten.
 */
export function writeRecordFile(file: string, record: AssessmentRun): boolean {
  mkdirSync(path.dirname(file), { recursive: true });
  try {
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
    return true;
  } catch (error) {
    if (isErrorCode(error, 'EEXIST')) return false;
    throw error;
  }
}

// region | Helpers

/** Decodes a scope key into its scope, with `%2E` as the whole repository. */
function decodeScopeKey(scopeKey: string): string {
  return scopeKey === '%2E' ? '.' : decodeURIComponent(scopeKey);
}

/** Returns the sorted entry names of a directory, or none when it cannot be read. */
function readDirectoryNames(dir: string): string[] {
  try {
    return readdirSync(dir).toSorted();
  } catch {
    return [];
  }
}

/** Reads and validates one record file, or returns undefined when it cannot be read or does not validate. */
function readRecordFile(file: string): AssessmentRun | undefined {
  try {
    const parsed = AssessmentRunSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

// endregion | Helpers
