/** Reads the repository's identity, its issues, pull requests, and milestones through `gh` and the git adapter. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { z } from 'zod';

import { CommandError } from './command.ts';
import type { BacklogGit } from './git.ts';
import type { CommandRunner, Issue } from './types.ts';

const execFileAsync = promisify(execFile);

/** The most issues that one `collect` reads; a backlog past it is swept in more than one run. */
export const ISSUE_FETCH_LIMIT = 5000;

/** The `gh issue` fields that every fetch requests, relations included; `gh` 2.100 is the first to return them all. */
const ISSUE_FIELDS =
  'number,title,body,url,state,createdAt,updatedAt,closedAt,labels,comments,assignees,milestone,parent,blockedBy,subIssuesSummary';

const IssueSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string(),
  url: z.string(),
  state: z.enum(['OPEN', 'CLOSED']),
  createdAt: z.string(),
  updatedAt: z.string(),
  closedAt: z.string().nullable(),
  labels: z.array(z.object({ name: z.string() })),
  comments: z.array(
    z.object({
      author: z.object({ login: z.string() }).nullable(),
      body: z.string(),
      createdAt: z.string(),
    }),
  ),
  assignees: z.array(z.object({ login: z.string() })),
  milestone: z.object({ title: z.string(), dueOn: z.string().nullable() }).nullable(),
  parent: z.object({ number: z.number().int().positive(), url: z.string() }).nullable(),
  blockedBy: z.object({ nodes: z.array(z.object({ number: z.number().int().positive() })) }),
  subIssuesSummary: z.object({ completed: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
});

const MilestoneListSchema = z.array(
  z.array(
    z.object({
      number: z.number().int().positive(),
      title: z.string(),
      due_on: z.string().nullable(),
      state: z.enum(['open', 'closed']),
    }),
  ),
);

const RepoViewSchema = z.object({
  nameWithOwner: z.string().min(1),
  defaultBranchRef: z.object({ name: z.string() }).nullable(),
});

/** A milestone of the repository. */
export interface Milestone {
  dueOn: string | null;
  number: number;
  state: 'closed' | 'open';
  title: string;
}

/** The repository's GitHub name and its default branch. */
export interface RepositoryInfo {
  defaultBranch: string;
  nameWithOwner: string;
}

/** Runs a command through `execFile`, with a buffer large enough for a whole backlog's JSON. */
export const runCommand: CommandRunner = async (command, args, cwd) => {
  const { stdout } = await execFileAsync(command, [...args], { cwd, maxBuffer: 512 * 1024 * 1024 });
  return stdout;
};

/**
 * Fetches one issue, open or closed, with its relations, by its number in the repository at `root` or by its URL.
 * Throws a `not-an-issue` `CommandError` when `issue` names a pull request, which `gh issue view` also returns.
 */
export async function fetchIssue(run: CommandRunner, root: string, issue: number | string): Promise<Issue> {
  const stdout = await run('gh', ['issue', 'view', String(issue), '--json', ISSUE_FIELDS], root);
  const json: unknown = JSON.parse(stdout);
  // Check before `IssueSchema`, which rejects a merged pull request's `MERGED` state with a message that names neither.
  if (isPullRequest(json)) {
    const reference = typeof issue === 'number' ? `#${issue}` : issue;
    throw new CommandError('not-an-issue', `${reference} is a pull request, not an issue`);
  }
  return toIssue(IssueSchema.parse(json));
}

/** Fetches the repository's milestones, open and closed. */
export async function fetchMilestones(run: CommandRunner, root: string): Promise<Milestone[]> {
  const stdout = await run(
    'gh',
    ['api', '--paginate', '--slurp', 'repos/{owner}/{repo}/milestones?state=all&per_page=100'],
    root,
  );
  return MilestoneListSchema.parse(JSON.parse(stdout))
    .flat()
    .map((milestone) => ({
      dueOn: milestone.due_on,
      number: milestone.number,
      state: milestone.state,
      title: milestone.title,
    }));
}

/** Fetches every open issue with its labels, comments, and relations. */
export async function fetchOpenIssues(run: CommandRunner, root: string): Promise<Issue[]> {
  const stdout = await run(
    'gh',
    ['issue', 'list', '--state', 'open', '--limit', String(ISSUE_FETCH_LIMIT), '--json', ISSUE_FIELDS],
    root,
  );
  return parseIssueList(JSON.parse(stdout));
}

/** Parses `gh issue list` output into issues. */
export function parseIssueList(json: unknown): Issue[] {
  return z.array(IssueSchema).parse(json).map(toIssue);
}

/**
 * Resolves the repository's GitHub name and default branch. The default branch is read from `origin/HEAD` first,
 * which does not need an API call, and from GitHub when the remote does not record one.
 */
export async function resolveRepository(run: CommandRunner, git: BacklogGit, root: string): Promise<RepositoryInfo> {
  const view = RepoViewSchema.parse(
    JSON.parse(await run('gh', ['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'], root)),
  );
  const fromOrigin = await git.findOriginHead(root);
  const defaultBranch = fromOrigin ?? view.defaultBranchRef?.name;
  if (defaultBranch === undefined || defaultBranch === '') {
    throw new Error('could not resolve the default branch from origin/HEAD or from GitHub');
  }
  return { defaultBranch, nameWithOwner: view.nameWithOwner };
}

/** Resolves the short SHA of `HEAD`. */
export async function resolveShortSha(git: BacklogGit, root: string): Promise<string> {
  return git.findShortSha(root);
}

// region | Helpers

/** Returns whether a `gh issue view` result is a pull request, whose URL has a `pull` segment. */
function isPullRequest(json: unknown): boolean {
  const parsed = z.object({ url: z.string() }).safeParse(json);
  return parsed.success && /\/pull\/\d+$/.test(parsed.data.url);
}

/** Maps a parsed `gh` issue onto `Issue`, reducing the parent to its number and URL, and other relations to numbers. */
function toIssue(issue: z.infer<typeof IssueSchema>): Issue {
  return {
    assignees: issue.assignees.map((assignee) => assignee.login),
    blockedBy: issue.blockedBy.nodes.map((node) => node.number),
    body: issue.body,
    closedAt: issue.closedAt,
    comments: issue.comments.map((comment) => ({
      author: comment.author?.login ?? 'ghost',
      body: comment.body,
      createdAt: comment.createdAt,
    })),
    createdAt: issue.createdAt,
    labels: issue.labels.map((label) => label.name),
    milestone: issue.milestone,
    number: issue.number,
    parent: issue.parent === null ? null : { number: issue.parent.number, url: issue.parent.url },
    state: issue.state === 'OPEN' ? 'open' : 'closed',
    subIssues: issue.subIssuesSummary,
    title: issue.title,
    updatedAt: issue.updatedAt,
    url: issue.url,
  };
}

// endregion | Helpers
