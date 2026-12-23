/** Reads a source's coding assignments, refusing them once the conversations that they split have changed. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { type CodingAssignments, CodingAssignmentsSchema } from './coding-schemas.ts';
import { getCodingDir, getFileSourceDir, readJsonFile } from './run-files.ts';

/** Returns the hex SHA-256 of a file's bytes, the digest that `assignments.json` records of `conversations.jsonl`. */
export function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Returns `assignments.json` of a source. Refuses with `stale-assignments` when the SHA-256 of `conversations.jsonl`
 * is no longer the digest that `plan-coding` recorded, without parsing the conversations.
 */
export function readAssignments(runDir: string, source: string): CodingAssignments {
  const assignments = readJsonFile(
    path.join(getCodingDir(runDir, source), 'assignments.json'),
    CodingAssignmentsSchema,
    'missing-assignments',
  );
  const conversationsPath = path.join(getFileSourceDir(runDir, source), 'conversations.jsonl');
  if (!existsSync(conversationsPath)) {
    throw new CommandError('missing-conversations', `${conversationsPath} does not exist`);
  }
  if (hashBytes(readFileSync(conversationsPath)) !== assignments.conversationsDigest) {
    throw new CommandError(
      'stale-assignments',
      `${conversationsPath} changed after plan-coding split it; run plan-coding again`,
    );
  }
  return assignments;
}
