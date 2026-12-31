/* eslint n/no-process-exit: off -- A site refusal ends the subcommand with exit code 1 after printing its fallback, and only the CLI's subcommands call it. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// The reads, checks, and writes that the manage-jira-ticket subcommands share: flag parsing, body and post files,
// preferences, the site refusal, and JSON output.

import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { readPreferences, readProjectPreferences } from '../derive-session-context/read-preferences.ts';
import { type FlagSpec, scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { isEnoent } from '../lib/type-guards.ts';
import { loadWorkTypes } from '../lib/work-types.ts';
import { describeSiteRefusal, normalizeSite, readSiteCheck } from './check-site.ts';
import { type PostRequest, readFirstLine } from './comment-work-item.ts';
import { convertMarkdownToAdf, flattenTaskLists } from './convert-body.ts';
import { runTwg } from './effects.ts';
import { readJiraPreferences, resolveDoneStatus, resolveTarget, type Target } from './resolve-target.ts';
import { bindTwg } from './twg.ts';

/**
 * Parses `argv` against `specs` into a value map and the set of boolean flags given, rejecting positional arguments and
 * absent required flags.
 */
export function parseFlags(
  argv: readonly string[],
  specs: readonly FlagSpec[],
  required: readonly string[],
): { switches: Set<string>; values: Record<string, string> } {
  const { flags, positionals } = scanFlags(argv, specs);
  if (positionals.length > 0) {
    throw new Error(`unexpected argument: ${positionals.join(' ')}`);
  }
  const values = valueFlagMap(flags);
  for (const name of required) {
    if (values[name] === undefined || values[name] === '') {
      throw new Error(`--${name} is required`);
    }
  }
  const switches = new Set(flags.filter((flag) => flag.value === null).map((flag) => flag.name));
  return { switches, values };
}

/** Reads the Markdown body; throws when the file is absent or empty, so that a description is never silently dropped. */
export async function readBody(bodyFile: string): Promise<string> {
  try {
    const stats = await stat(bodyFile);
    if (stats.isFile() && stats.size > 0) {
      return await readFile(bodyFile, 'utf8');
    }
  } catch (error) {
    if (!isEnoent(error)) {
      throw error;
    }
  }
  throw new Error(`Body file missing or empty: ${bodyFile}`);
}

/** Resolves the status to which a close transitions a work item, from the repository's preferences alone. */
export async function readDoneStatus(projectRoot: string): Promise<string> {
  return resolveDoneStatus(readJiraPreferences(await readProjectPreferences(projectRoot)));
}

/** Reads `--parent-level` as an integer, treating an absent value as no parent. Throws on any other value. */
export function readParentLevel(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!/^-?\d+$/.test(value)) {
    throw new Error(`--parent-level must be an integer, not '${value}'`);
  }
  return Number(value);
}

/**
 * Reads a post's Markdown with its task lists flattened, which TWG's Markdown input would otherwise render as bullets
 * reading `[ ]`. Throws when the file is absent or empty, or when its first block does not contain any text, which the
 * check for an earlier post compares.
 */
export async function readPost(postFile: string): Promise<string> {
  const markdown = flattenTaskLists(await readBody(postFile));
  if (readFirstLine(convertMarkdownToAdf(markdown)) === '') {
    throw new Error(`the post's first block does not contain any text: ${postFile}`);
  }
  return markdown;
}

/**
 * Resolves the target for `workType` from the repository's preferences, which the caller reads from the repository's
 * file alone, so that a project key in the user's global file never sends a repository's work items to another project.
 */
export async function readTarget(
  workType: string,
  preferences: Readonly<Record<string, unknown>>,
  umbrella: boolean,
): Promise<Target> {
  const workTypes = await loadWorkTypes();
  if (workTypes === null) {
    throw new Error('the work-type taxonomy could not be read');
  }
  return resolveTarget(workType, readJiraPreferences(preferences), workTypes, { umbrella });
}

/**
 * Reads `ticket.base_url` from the repository's preferences, falling back to the global file as the session manifest
 * does, and treats an absent or empty value as unset. Unlike the project key, a global base URL is safe to read here:
 * It can only make the site check refuse, never send a work item elsewhere.
 */
export async function readTicketBaseUrl(projectRoot: string): Promise<string | undefined> {
  const baseUrl = (await readPreferences({ cwd: projectRoot })).preferences.ticket?.base_url;
  return baseUrl === '' ? undefined : baseUrl;
}

/**
 * Checks that TWG's token reaches `baseUrl`'s site and returns the site, or null when `baseUrl` is unset and the check
 * does not run. Otherwise prints the refusal, prefixing its warning with `action`, and exits 1: `wrong-site` when the
 * token does not reach the site, and `site-unreadable` when TWG could not report the sites that it reaches.
 */
export async function refuseOnSiteMismatch(baseUrl: string | undefined, action: string): Promise<string | null> {
  if (baseUrl === undefined) {
    return null;
  }
  const site = normalizeSite(baseUrl);
  const diagnosis = await readSiteCheck(site, bindTwg(runTwg, undefined));
  const { check } = diagnosis;
  if (check.match) {
    return check.activeSite;
  }

  const warning = `${action}: ${describeSiteRefusal(diagnosis)}`;
  writeJson({
    activeSite: check.activeSite,
    fallback: diagnosis.reason === 'unreachable' ? 'wrong-site' : 'site-unreadable',
    targetSite: check.targetSite,
    warning,
  });
  process.stderr.write(`manage-jira-ticket: ${warning}\n`);
  process.exit(1);
}

/** Writes `value` to stdout as indented JSON. */
export function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** Writes the post's Markdown to `post.md` in `scratchDir` and returns the request that posts it. */
export async function writePost(scratchDir: string, markdown: string): Promise<PostRequest> {
  const markdownPath = path.join(scratchDir, 'post.md');
  await writeFile(markdownPath, markdown);
  return { firstLine: readFirstLine(convertMarkdownToAdf(markdown)), markdownPath };
}
