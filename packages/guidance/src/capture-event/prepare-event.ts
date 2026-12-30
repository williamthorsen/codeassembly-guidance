import type { NewObservation } from '@williamthorsen/kb/store';

import type { CaptureContext, ParsedArgs } from './types.ts';

/**
 * Composes the observation to capture from the agent-supplied args and the auto-filled context.
 *
 * An observation has a single canonical state, edited in place through `capture-event --amend`, so the record does not
 * have an `updated` or `last-verified` field. `kb`'s writer renders the record in the store's layout and validates it.
 */
export function prepareEvent(input: {
  args: ParsedArgs;
  context: CaptureContext;
  id: string;
  capturedAt: string;
  body: string;
}): NewObservation {
  const { args, context, id, capturedAt, body } = input;

  const extra: Record<string, unknown> = {};
  if (context.repo !== undefined) {
    extra['repo'] = context.repo;
  }
  if (args.skill !== null) {
    extra['skill'] = args.skill;
  }
  if (args.model !== null) {
    extra['model'] = args.model;
  }
  if (args.harness !== null) {
    extra['harness'] = args.harness;
  }

  return {
    id,
    createdAt: capturedAt,
    ...(context.session !== undefined && { session: context.session }),
    cwd: context.cwd,
    title: args.summary,
    tags: args.tags,
    addressedBy: [],
    ...(args.impact !== null && { impact: args.impact }),
    extra,
    body,
  };
}
