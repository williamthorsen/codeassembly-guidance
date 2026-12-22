/** Records the developer's confirmation of a dump source's classification, and refuses a classification without one. */
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import type { KeyKind } from './aggregate-spec.ts';
import { type Classification, ClassificationSchema, type FieldReference } from './dump-schemas.ts';
import { getFileSourceDir, readJsonFile, writeJsonFile } from './run-files.ts';

/**
 * Validates a source's classification, which the developer's corrections may have edited, and records who confirmed it
 * and when. An invalid classification is refused with the field named, and nothing is confirmed.
 */
export function confirmClassification(input: { runDir: string; source: string; by: string; now: Date }): {
  path: string;
  by: string;
  at: string;
} {
  const by = input.by.trim();
  if (by === '') throw new CommandError('invalid-args', '--by must name who confirmed the classification');
  const file = getClassificationPath(input.runDir, input.source);
  const classification = readJsonFile(file, ClassificationSchema, 'missing-classification');
  const at = input.now.toISOString();
  writeJsonFile(file, { ...classification, confirmed: { by, at } });
  return { path: file, by, at };
}

/** Returns the confirmed columns of a table that hold a key: the key table's own column, and its references there. */
export function listKeyColumns(keys: Classification['keys'], table: string, key: KeyKind): FieldReference[] {
  const own = keys[key];
  const columns = own !== null && own.table === table ? [own] : [];
  for (const reference of keys.references) {
    if (reference.key === key && reference.table === table) {
      columns.push({ table: reference.table, column: reference.column });
    }
  }
  return columns;
}

/** Returns a source's classification once the developer has confirmed it, refusing an absent or unconfirmed one. */
export function requireConfirmedClassification(runDir: string, source: string): Classification {
  const file = getClassificationPath(runDir, source);
  const classification = readJsonFile(file, ClassificationSchema, 'missing-classification');
  if (classification.confirmed === null) {
    throw new CommandError(
      'unconfirmed-classification',
      `${file} has not been confirmed; run confirm-classification once the developer approves it`,
    );
  }
  return classification;
}

// region | Helpers

/** Returns the path of a source's classification. */
function getClassificationPath(runDir: string, source: string): string {
  return path.join(getFileSourceDir(runDir, source), 'classification.json');
}

// endregion | Helpers
