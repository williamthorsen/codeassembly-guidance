/**
 * Resolves the store of assessment-run records from the global preferences and the KB registry, and places and writes
 * one record file per run.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readGlobalPreferences } from '../derive-session-context/read-preferences.ts';
import { resolveStoreByName } from '../kb-shared/resolve-store-by-name.ts';
import { isErrorCode, isRecord } from '../lib/type-guards.ts';
import type { AssessmentRun } from './schema.ts';

/** The directory under a store's root that contains the records. */
export const RECORDS_DIR = path.join('content', 'assessment-runs');

/** The preference that names the store, as the global preferences file states it. */
export const STORE_PREFERENCE = 'assessment_records.store';

/** The store resolved for writing, or the reason that it could not be. */
export type ResolveRunStoreOutcome =
  | { ok: true; name: string; path: string }
  | { ok: false; error: 'store-not-configured' | 'unknown-store' | 'readonly-store'; message: string };

/**
 * Resolves the store that `assessment_records.store` names in the global preferences under `home`, through the KB
 * registry under the same `home`, refusing one that the registry marks read-only.
 */
export async function resolveRunStore(home: string): Promise<ResolveRunStoreOutcome> {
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
