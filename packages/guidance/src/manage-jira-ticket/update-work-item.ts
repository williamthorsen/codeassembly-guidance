import { describeTwgFailure, parseEnvelope, type RunTwg } from './twg.ts';

/** A description update's outcome: success, or the error of the failed call. */
export type UpdateOutcome = { ok: true } | { error: string; ok: false };

/**
 * Replaces the work item's description with the ADF document in `fieldsPath`, a `{"description": <ADF>}` file, through
 * one `twg jira workitem update` call. A failed call is never retried, because the update may have been applied.
 */
export async function updateWorkItem(key: string, fieldsPath: string, runTwg: RunTwg): Promise<UpdateOutcome> {
  const updated = parseEnvelope(
    await runTwg(['jira', 'workitem', 'update', '--id', key, '--fields-json-input', fieldsPath]),
  );
  return updated.ok ? { ok: true } : { error: describeTwgFailure('jira workitem update', updated), ok: false };
}
