import { type GuardDeps, guardText } from './guard-text.ts';
import { describeGhFailure, listRepoArgs, type PartOutcome } from './part-outcome.ts';
import { buildTicketId, parseIssueUrl } from './ticket-id.ts';

/** An issue to create; `body` is the content of `bodyFile`, which `gh` reads itself. */
export interface CreateRequest {
  body: string;
  bodyFile: string;
  labels: readonly string[];
  refPrefix: string;
  repo: string | undefined;
  title: string;
}

/**
 * Creates the issue with one `gh issue create` call, after checking the title and body for references to repositories
 * that are not public. Exits 1 without the call when the check refuses or cannot run, and after it when `gh` fails,
 * which it does on a label that the repository lacks, or does not print the issue's URL.
 */
export async function createIssue(request: CreateRequest, deps: GuardDeps): Promise<PartOutcome> {
  const verdict = await guardText(`${request.title}\n${request.body}`, request.repo, deps);
  if (verdict.kind === 'refuse') {
    return { exitCode: 1, output: { refused: verdict.refused }, stderr: verdict.stderr };
  }
  if (verdict.kind === 'unreadable') {
    return { exitCode: 1, output: { fallback: 'target-unreadable', warning: verdict.warning }, stderr: '' };
  }

  const result = await deps.gh([
    'issue',
    'create',
    '--title',
    request.title,
    '--body-file',
    request.bodyFile,
    ...[...new Set(request.labels)].flatMap((label) => ['--label', label]),
    ...listRepoArgs(request.repo),
  ]);
  if (result.exitCode !== 0) {
    return { exitCode: 1, output: { fallback: 'create-failed', warning: describeGhFailure(result) }, stderr: '' };
  }

  const issue = parseIssueUrl(result.stdout);
  if (issue === undefined) {
    return {
      exitCode: 1,
      output: { number: null, rawOutput: result.stdout, url: null },
      stderr:
        'create-gh-ticket: gh issue create did not print an issue URL; the issue may exist, so do not run create again\n',
    };
  }
  // `gh issue create` applies every label or fails, so a created issue never skips one.
  return {
    exitCode: 0,
    output: { ticketId: buildTicketId(request.refPrefix, issue.number), ...issue, labelsSkipped: [] },
    stderr: '',
  };
}
