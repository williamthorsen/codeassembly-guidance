import { join } from 'node:path';

import { createObservation, type NewObservation } from '@williamthorsen/kb/store';

import { toObservationBody } from './note-helpers.ts';

/** The written observation's absolute path and capture timestamp, or the errors for which `kb` found it invalid. */
export type WriteNewObservationOutcome =
  { ok: true; path: string; capturedAt: string } | { ok: false; errors: string[] };

/**
 * Writes a new observation into the store at `storePath`, in the layout that the store has. A record that `kb` refuses
 * as invalid is returned as its errors, having written nothing; any other refusal, such as an id that the store
 * already contains, throws.
 */
export async function writeNewObservation(input: {
  storePath: string;
  observation: NewObservation;
}): Promise<WriteNewObservationOutcome> {
  const observation = { ...input.observation, body: toObservationBody(input.observation.body) };
  const result = await createObservation({ root: input.storePath, observation });
  if (result.ok) {
    return { ok: true, path: join(input.storePath, result.record.path), capturedAt: result.record.createdAt };
  }
  if (result.reason === 'invalid') {
    return { ok: false, errors: result.errors };
  }
  throw new Error(`kb refused the observation as ${result.reason}: ${result.errors.join('; ')}`);
}
