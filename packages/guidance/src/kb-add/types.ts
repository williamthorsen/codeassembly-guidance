// Shapes for the kb-add helper: parsed CLI input, the resolved write target, and the JSON result emitted to stdout.
//
// A survey reports a store's shape and a write reports a note, so the stdout payload discriminates on `ok` and its
// successes further on `mode`. A system error (out-of-disk, permission denied) is out of band: The helper prints it to
// stderr and exits non-zero.

import type { KbStoredAssertion, NewAssertion } from '@williamthorsen/kb/store';

import type { KbResolutionErrorCode, ResolvedKb } from '../kb-shared/resolve-writable-kb.ts';
import type { DomainPlacement } from './declare-domain.ts';
import type { KnowledgeBaseListing } from './list-knowledge-bases.ts';
import type { KbSurvey } from './survey.ts';

/** Parsed command-line invocation of the kb-add helper: a read-only survey, or a note write. */
export type ParsedArgs = SurveyArgs | WriteArgs;

/** A `--survey` invocation, which reads the destination's shape and writes nothing. */
export interface SurveyArgs {
  mode: 'survey';
  /** Optional explicit KB name; when set, takes precedence over discovery and registry-default. */
  kb: string | null;
}

/** A note-writing invocation. */
export interface WriteArgs {
  mode: 'write';
  /** Optional explicit KB name; when set, takes precedence over discovery and registry-default. */
  kb: string | null;
  /** Optional topic subpath beneath the assertions root (`records/assertions/`, or `content/assertions/` in a legacy
   * store) under which the note is written; the archetype segment is owned by the tool, not named here. Defaults to
   * the assertions root itself. */
  folder: string | null;
  /** Optional Diátaxis label (e.g. `howto`); written to the note's extra fields, not a top-level field. */
  diataxis: string | null;
  /** The note title; in a legacy store, also the filename stem. */
  title: string;
  /** The proposed tag list, in the order in which the agent supplied them. */
  tags: string[];
  /** Description for a domain that the write declares; with `null`, the write declares it bare. */
  domainDescription: string | null;
  /** URLs or references from which the note's knowledge came, in the order supplied; written to the note's
   * `sources` field when non-empty. */
  sources: string[];
  /** Whether the capture ran unconfirmed, which puts a declared domain under `provisional:`. */
  auto: boolean;
  /** Whether the caller opted into writing into a store whose `visibility` is `shared`. */
  shared: boolean;
}

/** The prepared note ready to be written: the assertion and the canonicalization audit trail. */
export interface PreparedNote {
  /** The born-verified assertion: `createdAt`, `updatedAt`, and `verifiedAt` stamped from one instant. */
  record: NewAssertion;
  /** Tag list as the agent supplied it, before alias canonicalization. */
  originalTags: string[];
  /** Tag list as written to disk, after alias canonicalization. */
  canonicalTags: string[];
}

/** The helper's stdout payload on a successful write. */
export interface AddSuccess {
  ok: true;
  mode: 'write';
  /** Absolute path of the written note. */
  path: string;
  /** The KB to which the note was written. */
  kb: ResolvedKb;
  /** The assertion as written, in `kb`'s layout-independent model, with `path` relative to the store's root. */
  record: KbStoredAssertion;
  /** Tag list as the agent supplied it, before alias canonicalization. */
  originalTags: string[];
  /** Tag list as written to disk, after alias canonicalization. */
  canonicalTags: string[];
  /** Where the note was placed in the store's taxonomy; absent for a store that has not adopted one. */
  placement?: DomainPlacement;
}

/** The helper's stdout payload on a recoverable failure. */
export interface AddFailure {
  ok: false;
  /** Categorical error code. */
  error: AddErrorCode;
  /** Short human-readable explanation. */
  message: string;
  /** Optional per-error details. */
  details?: AddErrorDetails;
}

/** Categorical error codes that the helper can return without an unexpected throw. */
export type AddErrorCode =
  KbResolutionErrorCode | 'collision' | 'invalid-args' | 'invalid-config' | 'invalid-title' | 'shared-kb';

/** Per-error structured details. */
export interface AddErrorDetails {
  /** Path of the existing file, set when `error: 'collision'`. */
  existingPath?: string;
  /** Every registered KB with its declaration, set when a failure leaves the choice of KB to the caller:
   * `missing-destination`, `no-default`, and `no-kb-resolvable`. */
  knowledgeBases?: KnowledgeBaseListing[];
  /** Name of the explicit KB that did not resolve, set when `error: 'no-kb-resolvable'` after `--kb` was supplied. */
  requestedKb?: string;
  /** Registry name of the readonly KB that refused the write, set when `error: 'readonly-kb'`. */
  readonlyKbName?: string;
  /** Absolute path of the readonly KB that refused the write, set when `error: 'readonly-kb'`. */
  readonlyKbPath?: string;
  /** Registry name of the shared KB that refused the write, set when `error: 'shared-kb'` and the KB is registered. */
  sharedKbName?: string;
  /** Absolute path of the shared KB that refused the write, set when `error: 'shared-kb'`. */
  sharedKbPath?: string;
}

/** The helper's full stdout payload for a write invocation: a discriminated union on `ok`. */
export type AddResult = AddSuccess | AddFailure;

/** The helper's stdout payload on a successful survey. */
export interface SurveySuccess extends KbSurvey {
  ok: true;
  mode: 'survey';
  /** The KB that was surveyed. */
  kb: ResolvedKb;
  /** Every registered KB with its declaration, from which the caller chooses the destination. */
  knowledgeBases: KnowledgeBaseListing[];
}

/** The helper's full stdout payload for a `--survey` invocation; failures are shared with the write path. */
export type SurveyResult = SurveySuccess | AddFailure;

export type { ResolvedKb } from '../kb-shared/resolve-writable-kb.ts';
