/**
 * Reads the project and global `preferences.yaml` files. Schema validation is an authoring-time concern, not a
 * read-time one, so unknown keys pass through at any depth.
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { chainError } from '@williamthorsen/toolbelt.errors/candidate';
import { parse as parseYaml } from 'yaml';

import { isEnoent, isRecord } from '../lib/type-guards.ts';
import {
  DELETION_STRATEGIES,
  type DeletionStrategy,
  MERGE_STRATEGIES,
  type MergeStrategy,
} from '../shared/merge-options.ts';
import type { MergeApproval, PreferencesReadResult, PrInitialState, ResolvedPreferences } from './types.ts';

/**
 * Reads the project and global preferences files, merges them with the project's values taking precedence, and projects
 * the result to the fields that the deriver consumes. A missing file is not an error; the function throws on malformed
 * YAML and on a wrong-typed consumed field, naming the offending file and, for a field, its key path.
 */
export async function readPreferences(input: { cwd: string; home?: string }): Promise<PreferencesReadResult> {
  const home = input.home ?? homedir();
  const projectPath = path.join(input.cwd, '.agents', 'preferences.yaml');
  const globalPath = path.join(home, '.agents', 'preferences.yaml');

  const project = await readOptionalYaml(projectPath);
  const global = await readOptionalYaml(globalPath);

  // Validate each file alone, so that an error names the file that contains the offending value.
  validateFile(projectPath, project);
  validateFile(globalPath, global);

  const merged = mergeSections(global?.value, project?.value);
  const preferences: ResolvedPreferences = {
    ...projectPreferences(merged, { warn: true }),
    ...projectLinearTeam(project?.value),
    ...projectDirectiveSkills(project?.value, projectPath),
  };

  const sources: PreferencesReadResult['sources'] = {
    ...(project !== null && { project: projectPath }),
    ...(global !== null && { global: globalPath }),
  };

  return {
    preferences,
    sources,
  };
}

/**
 * Reads the repository's own preferences file under `cwd`, without the global file and without projecting or
 * validating any field. The function returns an empty object for a missing or non-object file and throws on malformed
 * YAML, naming the file.
 */
export async function readProjectPreferences(cwd: string): Promise<Record<string, unknown>> {
  const project = await readOptionalYaml(path.join(cwd, '.agents', 'preferences.yaml'));
  return isRecord(project?.value) ? project.value : {};
}

// region | Helpers

/**
 * Reads a YAML file. Returns `null` when the file does not exist (ENOENT). Throws with a
 * message that names the file when the YAML is malformed.
 */
async function readOptionalYaml(filePath: string): Promise<{ value: unknown } | null> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    if (isEnoent(error)) {
      return null;
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    throw chainError(`${filePath}: malformed YAML`, error);
  }
  // An empty document parses to `null`; treat it as "file present but empty".
  return { value: parsed ?? {} };
}

/**
 * Merges two preference objects section by section, with `project` taking precedence. When both files set a top-level
 * key to an object, the section is merged key by key; any other value in `project` replaces the global one. The merge
 * stops at that level, so a map inside a section, such as `artifacts.paths`, is a single value that the project
 * replaces whole rather than one that inherits the global entries.
 */
function mergeSections(global: unknown, project: unknown): Record<string, unknown> {
  const result: Record<string, unknown> = isRecord(global) ? { ...global } : {};
  if (!isRecord(project)) {
    return result;
  }
  for (const [key, projectValue] of Object.entries(project)) {
    const globalValue = result[key];
    result[key] = isRecord(globalValue) && isRecord(projectValue) ? { ...globalValue, ...projectValue } : projectValue;
  }
  return result;
}

/**
 * Walks `merged` and returns a typed `ResolvedPreferences` populated from the fields that the deriver consumes. `warn`
 * decides whether a deprecated key is reported on stderr.
 */
function projectPreferences(merged: Record<string, unknown>, options: { warn: boolean }): ResolvedPreferences {
  const result: WritablePreferences = projectScm(merged, options);

  if (merged['project'] !== undefined) {
    const section = expectRecord(merged['project'], 'project');
    const project: WritablePreferences['project'] = {};
    if (section['slug'] !== undefined) {
      project.slug = expectString(section['slug'], 'project.slug');
    }
    if (section['ticket_ref_prefix'] !== undefined) {
      project.ticket_ref_prefix = expectString(section['ticket_ref_prefix'], 'project.ticket_ref_prefix');
    }
    result.project = project;
  }

  if (merged['repository'] !== undefined) {
    const section = expectRecord(merged['repository'], 'repository');
    const repository: WritablePreferences['repository'] = {};
    if (section['slug'] !== undefined) {
      repository.slug = expectString(section['slug'], 'repository.slug');
    }
    if (section['default_remote'] !== undefined) {
      const remoteSection = expectRecord(section['default_remote'], 'repository.default_remote');
      const defaultRemote: NonNullable<WritablePreferences['repository']>['default_remote'] = {};
      if (remoteSection['name'] !== undefined) {
        defaultRemote.name = expectString(remoteSection['name'], 'repository.default_remote.name');
      }
      if (remoteSection['default_branch'] !== undefined) {
        defaultRemote.default_branch = expectString(
          remoteSection['default_branch'],
          'repository.default_remote.default_branch',
        );
      }
      repository.default_remote = defaultRemote;
    }
    result.repository = repository;
  }

  if (merged['artifacts'] !== undefined) {
    const section = expectRecord(merged['artifacts'], 'artifacts');
    const artifacts: WritablePreferences['artifacts'] = {};
    if (section['base_dir'] !== undefined) {
      artifacts.base_dir = expectString(section['base_dir'], 'artifacts.base_dir');
    }
    if (section['paths'] !== undefined) {
      const pathsSection = expectRecord(section['paths'], 'artifacts.paths');
      const paths: Record<string, string> = {};
      for (const [key, value] of Object.entries(pathsSection)) {
        paths[key] = expectString(value, `artifacts.paths.${key}`);
      }
      artifacts.paths = paths;
    }
    result.artifacts = artifacts;
  }

  if (merged['ticket'] !== undefined) {
    const section = expectRecord(merged['ticket'], 'ticket');
    const ticket: WritablePreferences['ticket'] = {};
    if (section['base_url'] !== undefined) {
      ticket.base_url = expectString(section['base_url'], 'ticket.base_url');
    }
    result.ticket = ticket;
  }

  if (merged['pr'] !== undefined) {
    const section = expectRecord(merged['pr'], 'pr');
    if (section['initial_state'] !== undefined) {
      result.pr = { initial_state: expectPrInitialState(section['initial_state']) };
    }
  }

  Object.assign(result, projectMerge(merged['merge']));
  Object.assign(result, projectTriageFeedback(merged['triage_feedback']));

  return result;
}

/**
 * Projects `start_ticket.directive_skills` from the repository's own preferences, because a declaration vouches for
 * one repository's skills; throws, naming `filePath`, when the section is not an object or the list holds anything but
 * non-empty strings.
 */
function projectDirectiveSkills(value: unknown, filePath: string): Pick<WritablePreferences, 'directive_skills'> {
  if (!isRecord(value) || value['start_ticket'] === undefined) {
    return {};
  }
  try {
    const section = expectRecord(value['start_ticket'], 'start_ticket');
    const skills = section['directive_skills'];
    if (skills === undefined) {
      return {};
    }
    if (!Array.isArray(skills)) {
      throw new TypeError(
        `preferences: 'start_ticket.directive_skills' must be a list of skill names (got ${formatValue(skills)})`,
      );
    }
    return {
      directive_skills: skills.map((skill: unknown, index) =>
        expectNonEmptyString(skill, `start_ticket.directive_skills[${index}]`),
      ),
    };
  } catch (error) {
    throw chainError(filePath, error);
  }
}

/**
 * Projects `integrations.linear.team` from the repository's own preferences, as the platform resolution cascade reads
 * them, when Linear is the one integration that they enable and the key is not empty; throws when it is not a string.
 */
function projectLinearTeam(value: unknown): Pick<WritablePreferences, 'linear_team'> {
  if (!isRecord(value) || !isRecord(value['integrations'])) {
    return {};
  }
  const [only, ...others] = Object.entries(value['integrations']).filter(
    ([, integration]) => isRecord(integration) && integration['enabled'] === true,
  );
  if (others.length > 0 || only?.[0] !== 'linear' || !isRecord(only[1])) {
    return {};
  }
  const team = only[1]['team'];
  const key = team === undefined ? '' : expectString(team, 'integrations.linear.team');
  return key === '' ? {} : { linear_team: key };
}

/** Projects the `merge` section, returning an empty object when the section does not set a consumed key. */
function projectMerge(value: unknown): Pick<WritablePreferences, 'merge'> {
  if (value === undefined) {
    return {};
  }
  const section = expectRecord(value, 'merge');
  const merge: NonNullable<WritablePreferences['merge']> = {};
  if (section['approval'] !== undefined) {
    merge.approval = expectMergeApproval(section['approval']);
  }
  if (section['deletion_strategy'] !== undefined) {
    merge.deletion_strategy = expectMember(
      section['deletion_strategy'],
      'merge.deletion_strategy',
      DELETION_STRATEGIES,
    );
  }
  if (section['strategy'] !== undefined) {
    merge.strategy = expectMember(section['strategy'], 'merge.strategy', MERGE_STRATEGIES);
  }
  return Object.keys(merge).length === 0 ? {} : { merge };
}

/**
 * Projects the `scm` key, falling back to the legacy top-level `platform` key so that an existing `bitbucket`
 * configuration still resolves. Returns an empty object when neither key is set.
 */
function projectScm(merged: Record<string, unknown>, options: { warn: boolean }): Pick<WritablePreferences, 'scm'> {
  const scmValue = merged['scm'] ?? merged['platform'];
  if (scmValue === undefined) {
    return {};
  }
  if (merged['scm'] === undefined && options.warn) {
    process.stderr.write("preferences: the top-level 'platform' key is deprecated; rename it to 'scm'.\n");
  }
  return { scm: expectScm(scmValue) };
}

/** Projects the `triage_feedback` section, returning an empty object when the section does not set a consumed key. */
function projectTriageFeedback(value: unknown): Pick<WritablePreferences, 'triage_feedback'> {
  if (value === undefined) {
    return {};
  }
  const section = expectRecord(value, 'triage_feedback');
  if (section['defer_days'] === undefined) {
    return {};
  }
  return {
    triage_feedback: { defer_days: expectPositiveInteger(section['defer_days'], 'triage_feedback.defer_days') },
  };
}

/** Mutable version of `ResolvedPreferences` used during projection construction. */
interface WritablePreferences {
  scm?: 'github' | 'bitbucket';
  project?: {
    slug?: string;
    ticket_ref_prefix?: string;
  };
  repository?: {
    slug?: string;
    default_remote?: {
      name?: string;
      default_branch?: string;
    };
  };
  artifacts?: {
    base_dir?: string;
    paths?: Record<string, string>;
  };
  merge?: {
    approval?: MergeApproval;
    deletion_strategy?: DeletionStrategy;
    strategy?: MergeStrategy;
  };
  pr?: {
    initial_state?: PrInitialState;
  };
  ticket?: {
    base_url?: string;
  };
  triage_feedback?: {
    defer_days?: number;
  };
  linear_team?: string;
  directive_skills?: string[];
}

/**
 * Narrows `value` to the `merge.approval` enum. Throws with the offending key path when the value is neither `"ask"` nor
 * `"auto"`.
 */
function expectMergeApproval(value: unknown): MergeApproval {
  if (value === 'ask' || value === 'auto') {
    return value;
  }
  throw new Error(`preferences: 'merge.approval' must be "ask" or "auto" (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to one of `members`. Throws with the offending key path and the accepted values when it is none of
 * them.
 */
function expectMember<Member extends string>(value: unknown, keyPath: string, members: readonly Member[]): Member {
  const member = members.find((candidate) => candidate === value);
  if (member !== undefined) {
    return member;
  }
  throw new Error(`preferences: '${keyPath}' must be ${formatChoices(members)} (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to the `pr.initial_state` enum. Throws with the offending key path when the value is neither `"draft"`
 * nor `"ready"`.
 */
function expectPrInitialState(value: unknown): PrInitialState {
  if (value === 'draft' || value === 'ready') {
    return value;
  }
  throw new Error(`preferences: 'pr.initial_state' must be "draft" or "ready" (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to the `scm` enum. Throws with the offending key path when the value is
 * neither `"github"` nor `"bitbucket"`.
 */
function expectScm(value: unknown): 'github' | 'bitbucket' {
  if (value === 'github' || value === 'bitbucket') {
    return value;
  }
  throw new Error(`preferences: 'scm' must be "github" or "bitbucket" (got ${formatValue(value)})`);
}

/** Renders accepted values as a quoted list joined by commas and a final "or". */
function formatChoices(members: readonly string[]): string {
  const quoted = members.map((member) => JSON.stringify(member));
  return quoted.length <= 2 ? quoted.join(' or ') : `${quoted.slice(0, -1).join(', ')}, or ${quoted.at(-1)}`;
}

/** Narrows `value` to a non-empty string. Throws with the offending key path when the value is not one. */
function expectNonEmptyString(value: unknown, keyPath: string): string {
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a non-empty string (got ${formatValue(value)})`);
}

/** Narrows `value` to a positive integer. Throws with the offending key path when the value is not one. */
function expectPositiveInteger(value: unknown, keyPath: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a positive integer (got ${formatValue(value)})`);
}

/** Narrows `value` to `string`. Throws with the offending key path when the value is not a string. */
function expectString(value: unknown, keyPath: string): string {
  if (typeof value === 'string') {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a string (got ${formatValue(value)})`);
}

/** Narrows `value` to a plain object. Throws with the offending key path when the value is not one. */
function expectRecord(value: unknown, keyPath: string): Record<string, unknown> {
  if (isRecord(value)) {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be an object (got ${formatValue(value)})`);
}

/**
 * Projects one file's parsed value alone, so that a wrong-typed consumed field throws with that file's path in front of
 * the key path. A missing file passes.
 */
function validateFile(filePath: string, file: { value: unknown } | null): void {
  if (file === null || !isRecord(file.value)) {
    return;
  }
  try {
    projectPreferences(file.value, { warn: false });
  } catch (error) {
    throw chainError(filePath, error);
  }
}

/**
 * Renders an unknown value for an error message through `JSON.stringify`, falling back to `String` for a value that it
 * cannot serialize.
 */
function formatValue(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
