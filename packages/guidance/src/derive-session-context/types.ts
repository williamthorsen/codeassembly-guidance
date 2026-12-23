/** Shared types for the session-context deriver. */
import type { DeletionStrategy, MergeStrategy } from '../shared/merge-options.ts';
import type { ProjectStage, SubdirectoryStage } from './read-project-stage.ts';

/** A narrow projection of `src/schemas/preferences.v1.json` covering the fields that the deriver consumes. */
export interface ResolvedPreferences {
  /** The VCS host. */
  readonly scm?: 'github' | 'bitbucket';
  readonly project?: {
    readonly slug?: string;
    readonly ticket_ref_prefix?: string;
  };
  readonly repository?: {
    /** A deprecated fallback for `project.slug`. */
    readonly slug?: string;
    readonly default_remote?: {
      readonly name?: string;
      readonly default_branch?: string;
    };
  };
  readonly artifacts?: {
    readonly base_dir?: string;
    readonly paths?: Readonly<Record<string, string>>;
  };
  readonly ticket?: {
    /** The org-stable base to which a bare ticket id is appended (e.g. Jira `https://org.atlassian.net/browse/`). */
    readonly base_url?: string;
  };
  readonly merge?: {
    /** Whether `merge-pr` asks before merging, or merges a clean run without asking. */
    readonly approval?: MergeApproval;
    /** Which branches `merge-pr` deletes after merging. */
    readonly deletion_strategy?: DeletionStrategy;
    /** How `merge-pr` merges a pull request. */
    readonly strategy?: MergeStrategy;
  };
  readonly pr?: {
    /** The state in which `create-pr` opens a pull request. */
    readonly initial_state?: PrInitialState;
  };
  readonly triage_feedback?: {
    /** The days for which `triage-feedback` leaves a deferred cluster out of a run. */
    readonly defer_days?: number;
  };
  /**
   * `integrations.linear.team`, set only when Linear is the one integration that the repository's own preferences
   * enable, so that a bare-number branch names the Linear issue `{team}-{number}`.
   */
  readonly linear_team?: string;
  /** `start_ticket.directive_skills`, read from the repository's own preferences only. */
  readonly directive_skills?: readonly string[];
}

/** Whether `merge-pr` asks before merging, or merges a clean run without asking. */
export type MergeApproval = 'ask' | 'auto';

/** The state in which `create-pr` opens a pull request. */
export type PrInitialState = 'draft' | 'ready';

/** Result of reading and merging the project and global preferences files. */
export interface PreferencesReadResult {
  /** The merged preferences, projected to the fields that the deriver consumes. */
  readonly preferences: ResolvedPreferences;
  /** The source-file paths present and read. */
  readonly sources: {
    readonly project?: string;
    readonly global?: string;
  };
}

/** Parsed ticket-ID extraction result. */
export interface TicketIdResult {
  readonly ticket_id: string | null;
  readonly ticket_ref: string | null;
}

/**
 * The canonical session-context manifest persisted at `.agents/{sanitized-branch}.branch-manifest.json`. Its optional
 * fields stay out of the required-field set, so a manifest written before one of them existed remains valid.
 */
export interface BranchManifest {
  readonly ticket_id: string | null;
  readonly ticket_ref: string | null;
  readonly project_slug: string;
  /** The project's declared stage, read from the project preferences file only; `null` when undeclared. */
  readonly project_maturity?: ProjectStage['maturity'];
  readonly project_sensitivity?: ProjectStage['sensitivity'];
  readonly project_audience?: ProjectStage['audience'];
  /** The stages that subdirectories declare under `project.stages`, with inherited values filled in; `[]` when none. */
  readonly project_stages?: readonly SubdirectoryStage[];
  readonly scm: 'github' | 'bitbucket';
  readonly default_branch: string;
  readonly branch_name: string;
  readonly artifact_base_dir: string;
  readonly artifact_paths: Readonly<Record<string, string>>;
  /** The absolute project artifact directory, `{artifact_base_dir}/projects/{project_slug}`. */
  readonly project_artifact_dir?: string;
  /** The absolute ticket artifact directory, `{project_artifact_dir}/tickets/{ticket_id}`; `null` without a ticket. */
  readonly ticket_dir?: string | null;
  readonly created_at: string;
  /** The resolved ticket URL, stored so that consumers can prefer it over reconstructing one from `ticket_id`. */
  readonly ticket_url?: string | null;
  /**
   * The org-stable base URL to which a bare ticket id is appended, copied from the `ticket.base_url` preference. Lets
   * skills expand a bare reference to a full URL on platforms for which one can't be reconstructed (e.g. Jira).
   */
  readonly ticket_base_url?: string | null;
  /**
   * The resolved pull-request URL, stored so that PR-aware skills can reuse it across sessions. A fresh compose
   * initializes it from a `PR-<n>` branch identity, or to `null` otherwise.
   */
  readonly pr_url?: string | null;
  /**
   * The ref against which `review-branch` diffs this branch: the branch's `codeassemblyDiffBase` git config value,
   * which the split made after implementation writes for each piece, or `null` when the branch does not store one.
   */
  readonly diff_base?: string | null;
  /** The state in which `create-pr` opens a pull request: the `pr.initial_state` preference, or `draft`. */
  readonly pr_initial_state?: PrInitialState;
  /** Whether `merge-pr` asks before merging: the `merge.approval` preference, or `ask`. */
  readonly merge_approval?: MergeApproval;
  /** Which branches `merge-pr` deletes after merging: the `merge.deletion_strategy` preference, or `remote`. */
  readonly merge_deletion_strategy?: DeletionStrategy;
  /** How `merge-pr` merges a pull request: the `merge.strategy` preference, or `squash`. */
  readonly merge_strategy?: MergeStrategy;
  /**
   * The skills, besides route 8's assessment set, to which `start-ticket` routes a ticket's directive: the repository's
   * `start_ticket.directive_skills` preference, or `[]`.
   */
  readonly directive_skills?: readonly string[];
  /**
   * The `ticket_url` and `pr_url` values written by the mutation flags. A present key overrides the composed value,
   * `null` included; an absent one leaves the field to composition.
   */
  readonly explicit_urls?: ExplicitUrls;
}

export interface ExplicitUrls {
  readonly ticket_url?: string | null;
  readonly pr_url?: string | null;
}
