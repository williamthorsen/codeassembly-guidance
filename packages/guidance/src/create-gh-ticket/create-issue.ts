import type { GhRunner } from '../shared/gh.ts';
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
 * that are not public and creating each label that the repository lacks. Exits 1 without the call when the check
 * refuses or cannot run, and after it when `gh` fails or does not print the issue's URL.
 */
export async function createIssue(request: CreateRequest, deps: GuardDeps): Promise<PartOutcome> {
  const verdict = await guardText(`${request.title}\n${request.body}`, request.repo, deps);
  if (verdict.kind === 'refuse') {
    return { exitCode: 1, output: { refused: verdict.refused }, stderr: verdict.stderr };
  }
  if (verdict.kind === 'unreadable') {
    return { exitCode: 1, output: { fallback: 'target-unreadable', warning: verdict.warning }, stderr: '' };
  }

  const repoArgs = listRepoArgs(request.repo);
  const labels = await ensureLabels([...new Set(request.labels)], repoArgs, deps.gh);
  const result = await deps.gh([
    'issue',
    'create',
    '--title',
    request.title,
    '--body-file',
    request.bodyFile,
    ...labels.applied.flatMap((label) => ['--label', label]),
    ...repoArgs,
  ]);
  if (result.exitCode !== 0) {
    return { exitCode: 1, output: { fallback: 'create-failed', warning: describeGhFailure(result) }, stderr: '' };
  }

  const labelResults = { labelsCreated: labels.created, labelsSkipped: labels.skipped };
  const issue = parseIssueUrl(result.stdout);
  if (issue === undefined) {
    return {
      exitCode: 1,
      output: { number: null, rawOutput: result.stdout, url: null, ...labelResults },
      stderr:
        'create-gh-ticket: gh issue create did not print an issue URL; the issue may exist, so do not run create again\n',
    };
  }
  return {
    exitCode: 0,
    output: { ticketId: buildTicketId(request.refPrefix, issue.number), ...issue, ...labelResults },
    stderr: '',
  };
}

// region | Helpers

/** The labels to pass to `gh issue create`, with those created first and those left out because creation failed. */
interface LabelPlan {
  applied: string[];
  created: string[];
  skipped: { label: string; reason: string }[];
}

/**
 * Creates each of `labels` that the repository lacks, because `gh issue create` fails on such a label and then
 * creates nothing. When the repository's labels cannot be listed, every label is applied as given.
 */
async function ensureLabels(labels: readonly string[], repoArgs: readonly string[], gh: GhRunner): Promise<LabelPlan> {
  const plan: LabelPlan = { applied: [...labels], created: [], skipped: [] };
  if (labels.length === 0) {
    return plan;
  }
  const listing = await gh(['label', 'list', '--limit', '1000', '--json', 'name', '--jq', '.[].name', ...repoArgs]);
  if (listing.exitCode !== 0) {
    return plan;
  }

  // GitHub compares label names without regard to case.
  const existing = new Set(listing.stdout.split('\n').map((name) => name.trim().toLowerCase()));
  for (const label of labels) {
    if (existing.has(label.toLowerCase())) {
      continue;
    }
    const creation = await gh(['label', 'create', label, ...repoArgs]);
    if (creation.exitCode === 0) {
      plan.created.push(label);
    } else {
      plan.applied = plan.applied.filter((name) => name !== label);
      plan.skipped.push({ label, reason: describeGhFailure(creation) });
    }
  }
  return plan;
}

// endregion | Helpers
