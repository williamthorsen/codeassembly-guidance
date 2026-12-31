import { isRecord } from '../lib/type-guards.ts';
import { postComment, type PostRequest } from './comment-work-item.ts';
import { describeTwgFailure, parseEnvelope, type RunTwg, type TwgEnvelope } from './twg.ts';

/** What a close run does: post the body unless already posted, then transition the work item unless already done. */
export interface CloseRequest {
  doneStatus: string;
  key: string;
  post: PostRequest | undefined;
}

/** What became of one write: made, skipped by its check, not asked for, or not reached because an earlier call failed. */
export type StepOutcome = 'made' | 'not-requested' | 'not-run' | 'skipped';

/** The fields reported for every close run. `status` is the status read before the transition, or null when unread. */
export interface CloseResult {
  error?: string;
  posted: StepOutcome;
  status: { category: string; name: string } | null;
  transitioned: StepOutcome;
}

/** A close run's result. `ok` is false when a `twg` call failed or returned output that could not be read. */
export interface CloseOutcome {
  ok: boolean;
  result: CloseResult;
}

/**
 * Posts a comment on a Jira work item and transitions it to `doneStatus`, deciding each write on its own so that a
 * rerun neither posts twice nor transitions a done item. The post is skipped when a comment's text already opens with
 * the post's first line, and the transition when the status category is `done`, whatever the status's name.
 *
 * A failed call ends the run at that call; a write is never retried, because a second comment would duplicate the post.
 */
export async function closeWorkItem(request: CloseRequest, runTwg: RunTwg): Promise<CloseOutcome> {
  const result: CloseResult = {
    posted: request.post === undefined ? 'not-requested' : 'not-run',
    status: null,
    transitioned: 'not-run',
  };

  if (request.post !== undefined) {
    const posted = await postComment(request.key, request.post, runTwg, { readBack: false });
    if (!posted.ok) {
      return fail(result, posted.error);
    }
    result.posted = posted.result.posted;
  }

  const viewed = parseEnvelope(await runTwg(['jira', 'workitem', 'get', request.key, '--fields', 'status']));
  const status = viewed.ok ? parseStatus(viewed.data) : null;
  if (status === null) {
    return fail(result, describeCallFailure('jira workitem get', viewed));
  }
  result.status = status;

  if (status.category === 'done') {
    result.transitioned = 'skipped';
    return { ok: true, result };
  }

  const transitioned = parseEnvelope(
    await runTwg(['jira', 'workitem', 'transition', '--id', request.key, '--transition-id', request.doneStatus]),
  );
  if (!transitioned.ok) {
    return fail(result, describeTwgFailure('jira workitem transition', transitioned));
  }
  result.transitioned = 'made';
  return { ok: true, result };
}

// region | Helpers

/** States that a call failed, or that its output did not have the expected shape. */
function describeCallFailure(call: string, envelope: TwgEnvelope): string {
  return envelope.ok ? `could not read the output of twg ${call}` : describeTwgFailure(call, envelope);
}

/** Records `error` on `result` and returns the failed outcome. */
function fail(result: CloseResult, error: string): CloseOutcome {
  return { ok: false, result: { ...result, error } };
}

/** Reads `[0].status`'s name and status-category key from `get`'s data, or null when either is absent. */
function parseStatus(data: unknown): CloseResult['status'] {
  const item: unknown = Array.isArray(data) ? data[0] : undefined;
  const status = isRecord(item) ? item['status'] : undefined;
  const category = isRecord(status) ? status['statusCategory'] : undefined;
  if (!isRecord(status) || typeof status['name'] !== 'string' || !isRecord(category)) {
    return null;
  }
  return typeof category['key'] === 'string' ? { category: category['key'], name: status['name'] } : null;
}

// endregion | Helpers
