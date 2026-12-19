/** Composes the branch-manifest JSON. Every function here is pure; the CLI performs the I/O. */
import path from 'node:path';

import type { DeletionStrategy, MergeStrategy } from '../shared/merge-options.ts';
import { parseRemoteToOwnerRepo } from '../shared/parse-remote-url.ts';
import { extractPrNumber, extractTicketId, isPrIdentifier } from './extract-ticket-id.ts';
import type { ProjectStage, SubdirectoryStage } from './read-project-stage.ts';
import type { BranchManifest, MergeApproval, PrInitialState, ResolvedPreferences } from './types.ts';

const DEFAULT_SCM = 'github';
const DEFAULT_MERGE_APPROVAL = 'ask';
const DEFAULT_MERGE_DELETION_STRATEGY = 'remote';
const DEFAULT_MERGE_STRATEGY = 'squash';
const DEFAULT_PR_INITIAL_STATE = 'draft';
export const DEFAULT_ARTIFACT_BASE_DIR = '~/ai-artifacts';
export const DEFAULT_REMOTE_NAME = 'origin';
const DEFAULT_REMOTE_BRANCH = 'main';
const DEFAULT_ARTIFACT_PATHS: Readonly<Record<string, string>> = Object.freeze({
  chats: 'chats',
  devlogs: 'devlogs',
  plans: 'plans',
});

/** Per-`scm` pull-request URL shape: the canonical Cloud host and the path segment, per `pr-resolution.md`. */
const PR_URL_SHAPES: Readonly<Record<'github' | 'bitbucket', { host: string; prPath: string }>> = Object.freeze({
  github: { host: 'github.com', prPath: 'pull' },
  bitbucket: { host: 'bitbucket.org', prPath: 'pull-requests' },
});

/** Composes the full manifest object. */
export function composeManifest(input: {
  preferences: ResolvedPreferences;
  projectStage: ProjectStage;
  subdirectoryStages: readonly SubdirectoryStage[];
  branchName: string;
  cwd: string;
  home: string;
  now: Date;
  /** The repository's main checkout, which names the project when the preferences do not. */
  mainWorktreeDir?: string | undefined;
  remoteUrl?: string | null;
}): BranchManifest {
  const { preferences, projectStage, subdirectoryStages, branchName, cwd, home, now, remoteUrl = null } = input;

  const ticketRefPrefix = preferences.project?.ticket_ref_prefix;
  const linearTeam = preferences.linear_team;
  const ticketResult = extractTicketId({
    branchName,
    ...(ticketRefPrefix !== undefined && { ticketRefPrefix }),
    ...(linearTeam !== undefined && { linearTeam }),
  });

  const projectSlug = resolveProjectSlug(preferences, input.mainWorktreeDir ?? cwd);

  const scm = preferences.scm ?? DEFAULT_SCM;

  const remoteName = preferences.repository?.default_remote?.name ?? DEFAULT_REMOTE_NAME;
  const remoteBranch = preferences.repository?.default_remote?.default_branch ?? DEFAULT_REMOTE_BRANCH;
  const defaultBranch = `${remoteName}/${remoteBranch}`;

  const rawBaseDir = preferences.artifacts?.base_dir ?? DEFAULT_ARTIFACT_BASE_DIR;
  const artifactBaseDir = resolveArtifactBaseDir(rawBaseDir, cwd, home);

  const artifactPaths: Record<string, string> = { ...DEFAULT_ARTIFACT_PATHS };
  const configuredPaths = preferences.artifacts?.paths;
  if (configuredPaths !== undefined) {
    for (const [key, value] of Object.entries(configuredPaths)) {
      artifactPaths[key] = value;
    }
  }

  const { projectArtifactDir, ticketDir } = resolveArtifactDirs(artifactBaseDir, projectSlug, ticketResult.ticket_id);

  const { ticketBaseUrl, ticketUrl } = resolveTicketUrls(preferences, ticketResult.ticket_id);
  const prUrl = resolvePrUrl(scm, ticketResult.ticket_id, remoteUrl);

  return {
    ticket_id: ticketResult.ticket_id,
    ticket_ref: ticketResult.ticket_ref,
    project_slug: projectSlug,
    project_maturity: projectStage.maturity,
    project_sensitivity: projectStage.sensitivity,
    project_audience: projectStage.audience,
    project_stages: subdirectoryStages,
    scm,
    default_branch: defaultBranch,
    branch_name: branchName,
    artifact_base_dir: artifactBaseDir,
    artifact_paths: artifactPaths,
    project_artifact_dir: projectArtifactDir,
    ticket_dir: ticketDir,
    created_at: formatIsoUtc(now),
    ticket_url: ticketUrl,
    ticket_base_url: ticketBaseUrl,
    pr_url: prUrl,
    pr_initial_state: resolvePrInitialState(preferences),
    merge_approval: resolveMergeApproval(preferences),
    merge_deletion_strategy: resolveMergeDeletionStrategy(preferences),
    merge_strategy: resolveMergeStrategy(preferences),
  };
}

/**
 * Resolves `~`/`~/...` against `home` and resolves relative paths against `cwd`. Absolute paths
 * are returned unchanged.
 */
export function resolveArtifactBaseDir(rawBaseDir: string, cwd: string, home: string): string {
  let expanded = rawBaseDir;
  if (rawBaseDir === '~') {
    expanded = home;
  } else if (rawBaseDir.startsWith('~/')) {
    expanded = path.join(home, rawBaseDir.slice(2));
  }
  if (path.isAbsolute(expanded)) {
    return expanded;
  }
  return path.resolve(cwd, expanded);
}

// region | Helpers

/**
 * Resolves the project slug from the preferences, falling back to the name of `projectDir`, without the `.git` suffix
 * that a bare repository's directory takes.
 */
function resolveProjectSlug(preferences: ResolvedPreferences, projectDir: string): string {
  const configured = preferences.project?.slug ?? preferences.repository?.slug;
  if (configured !== undefined) return configured;
  const name = path.basename(projectDir);
  return name.endsWith('.git') && name !== '.git' ? name.slice(0, -'.git'.length) : name;
}

/**
 * Resolves the ticket base URL from preferences and, when a ticket id is also known, the full ticket URL built from
 * base and id. Either is null when its inputs are absent.
 */
function resolveTicketUrls(
  preferences: ResolvedPreferences,
  ticketId: string | null,
): { ticketBaseUrl: string | null; ticketUrl: string | null } {
  const ticketBaseUrl = preferences.ticket?.base_url ?? null;
  const ticketUrl =
    ticketBaseUrl !== null && ticketId !== null && !isPrIdentifier(ticketId)
      ? joinTicketUrl(ticketBaseUrl, ticketId)
      : null;
  return { ticketBaseUrl, ticketUrl };
}

/**
 * Joins a ticket base URL and a bare ticket id with exactly one `/` at the boundary, so a trailing
 * slash on the base is optional (`.../browse` and `.../browse/` both yield `.../browse/{id}`).
 */
function joinTicketUrl(baseUrl: string, ticketId: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${ticketId}`;
}

/** Resolves whether `merge-pr` asks before merging, defaulting to `ask`. */
function resolveMergeApproval(preferences: ResolvedPreferences): MergeApproval {
  return preferences.merge?.approval ?? DEFAULT_MERGE_APPROVAL;
}

/** Resolves which branches `merge-pr` deletes after merging, defaulting to `remote`. */
function resolveMergeDeletionStrategy(preferences: ResolvedPreferences): DeletionStrategy {
  return preferences.merge?.deletion_strategy ?? DEFAULT_MERGE_DELETION_STRATEGY;
}

/** Resolves how `merge-pr` merges a pull request, defaulting to `squash`. */
function resolveMergeStrategy(preferences: ResolvedPreferences): MergeStrategy {
  return preferences.merge?.strategy ?? DEFAULT_MERGE_STRATEGY;
}

/** Composes the project artifact directory and, when a ticket id is known, the ticket artifact directory within it. */
function resolveArtifactDirs(
  artifactBaseDir: string,
  projectSlug: string,
  ticketId: string | null,
): { projectArtifactDir: string; ticketDir: string | null } {
  const projectArtifactDir = path.join(artifactBaseDir, 'projects', projectSlug);
  const ticketDir = ticketId === null ? null : path.join(projectArtifactDir, 'tickets', ticketId);
  return { projectArtifactDir, ticketDir };
}

/** Resolves the state in which `create-pr` opens a pull request, defaulting to `draft`. */
function resolvePrInitialState(preferences: ResolvedPreferences): PrInitialState {
  return preferences.pr?.initial_state ?? DEFAULT_PR_INITIAL_STATE;
}

/**
 * Builds the pull-request URL for a `PR-<n>` sentinel id from the git remote's `owner/repo` and the `scm`-selected URL
 * shape, or null when any of those is unavailable.
 */
function resolvePrUrl(scm: 'github' | 'bitbucket', ticketId: string | null, remoteUrl: string | null): string | null {
  const prNumber = extractPrNumber(ticketId);
  if (prNumber === null || remoteUrl === null) {
    return null;
  }
  const ownerRepo = parseRemoteToOwnerRepo(remoteUrl);
  if (ownerRepo === null) {
    return null;
  }
  const { host, prPath } = PR_URL_SHAPES[scm];
  return `https://${host}/${ownerRepo}/${prPath}/${prNumber}`;
}

/** Formats a `Date` as an ISO 8601 UTC string trimmed to second precision (e.g., `2026-05-26T02:07:41Z`). */
function formatIsoUtc(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// endregion | Helpers
