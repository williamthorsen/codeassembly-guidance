import { type GuardDeps, guardText } from './guard-text.ts';
import { describeGhFailure, listRepoArgs, type PartOutcome } from './part-outcome.ts';

/** A comment to post on issue `number`; `body` is the content of `bodyFile`, which `gh` reads itself. */
export interface CommentRequest {
  body: string;
  bodyFile: string;
  number: number;
  repo: string | undefined;
}

/**
 * Posts the comment with one `gh issue comment` call, after checking it for references to repositories that are not
 * public. Exits 1 without the call when the check refuses; reports the comment as not posted, with the reason, when
 * the check cannot run or `gh` fails.
 */
export async function postComment(request: CommentRequest, deps: GuardDeps): Promise<PartOutcome> {
  const verdict = await guardText(request.body, request.repo, deps);
  if (verdict.kind === 'refuse') {
    return { exitCode: 1, output: { refused: verdict.refused }, stderr: verdict.stderr };
  }
  if (verdict.kind === 'unreadable') {
    return { exitCode: 0, output: { posted: false, skipped: verdict.warning }, stderr: '' };
  }

  const result = await deps.gh([
    'issue',
    'comment',
    String(request.number),
    '--body-file',
    request.bodyFile,
    ...listRepoArgs(request.repo),
  ]);
  return result.exitCode === 0
    ? { exitCode: 0, output: { posted: true }, stderr: '' }
    : { exitCode: 0, output: { posted: false, skipped: describeGhFailure(result) }, stderr: '' };
}
