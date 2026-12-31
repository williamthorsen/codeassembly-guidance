/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// CLI entry point for the manage-jira-ticket helper: resolves where a Jira work item goes, checks that TWG's token
// reaches a ticket's site, converts a Markdown body to ADF, creates the work item through `twg` exactly once, replaces
// its description, posts a comment once, records a work item's repo in `thor-jira`'s ledger, closes a work item with
// an optional post, and prints the status to which a close transitions a work item.

import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { readPreferences, readProjectPreferences } from '../derive-session-context/read-preferences.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { isEnoent } from '../lib/type-guards.ts';
import { loadWorkTypes } from '../lib/work-types.ts';
import { resolveProjectRoot } from '../shared/resolve-project-root.ts';
import { describeSiteRefusal, normalizeSite, readSiteCheck } from './check-site.ts';
import { closeWorkItem } from './close-work-item.ts';
import { postComment, type PostRequest, readFirstLine } from './comment-work-item.ts';
import { convertMarkdownToAdf, flattenTaskLists } from './convert-body.ts';
import { createWorkItem } from './create-work-item.ts';
import { runThorJira, runTwg } from './effects.ts';
import { recordRepo } from './record-repo.ts';
import {
  readJiraPreferences,
  resolveChildIssueType,
  resolveDoneStatus,
  resolveTarget,
  type Target,
} from './resolve-target.ts';
import { bindTwg } from './twg.ts';
import { updateWorkItem } from './update-work-item.ts';

const USAGE = `usage:
  manage-jira-ticket check-site --target <url-or-host>
  manage-jira-ticket close --key <key> [--post <md>]
  manage-jira-ticket comment --key <key> --post <md>
  manage-jira-ticket resolve-target --work-type <type> [--umbrella] [--parent-level <n>]
  manage-jira-ticket convert-body --body-file <md> --out <path>
  manage-jira-ticket create --summary <text> --body-file <md> --work-type <type> [--parent <key>] [--umbrella]
  manage-jira-ticket done-status
  manage-jira-ticket record-repo --key <key>
  manage-jira-ticket update --key <key> --body-file <md>`;

/** Runs the subcommand named by `process.argv`, writing its JSON result to stdout and every diagnostic to stderr. */
async function main(): Promise<void> {
  try {
    const [subcommand, ...argv] = process.argv.slice(2);
    switch (subcommand) {
      case 'check-site':
        await runCheckSite(argv);
        break;
      case 'close':
        await runClose(argv);
        break;
      case 'comment':
        await runComment(argv);
        break;
      case 'convert-body':
        await runConvertBody(argv);
        break;
      case 'create':
        await runCreate(argv);
        break;
      case 'done-status':
        await runDoneStatus(argv);
        break;
      case 'record-repo':
        await runRecordRepo(argv);
        break;
      case 'resolve-target':
        await runResolveTarget(argv);
        break;
      case 'update':
        await runUpdate(argv);
        break;
      default:
        throw new Error(subcommand === undefined ? 'missing subcommand' : `unknown subcommand '${subcommand}'`);
    }
  } catch (error) {
    process.stderr.write(`manage-jira-ticket: ${describeError(error)}\n${USAGE}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'manage-jira-ticket')) {
  await main();
}

// region | Helpers

/**
 * Parses `argv` against `specs` into a value map and the set of boolean flags given, rejecting positional arguments and
 * absent required flags.
 */
function parseFlags(argv: readonly string[], specs: readonly FlagSpec[], required: readonly string[]) {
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
async function readBody(bodyFile: string): Promise<string> {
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
async function readDoneStatus(projectRoot: string): Promise<string> {
  return resolveDoneStatus(readJiraPreferences(await readProjectPreferences(projectRoot)));
}

/** Reads `--parent-level` as an integer, treating an absent value as no parent. Throws on any other value. */
function readParentLevel(value: string | undefined): number | undefined {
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
async function readPost(postFile: string): Promise<string> {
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
async function readTarget(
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
async function readTicketBaseUrl(projectRoot: string): Promise<string | undefined> {
  const baseUrl = (await readPreferences({ cwd: projectRoot })).preferences.ticket?.base_url;
  return baseUrl === '' ? undefined : baseUrl;
}

/**
 * Checks that TWG's token reaches `baseUrl`'s site and returns the site, or null when `baseUrl` is unset and the check
 * does not run. Otherwise prints the refusal, prefixing its warning with `action`, and exits 1: `wrong-site` when the
 * token does not reach the site, and `site-unreadable` when TWG could not report the sites that it reaches.
 */
async function refuseOnSiteMismatch(baseUrl: string | undefined, action: string): Promise<string | null> {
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

/**
 * Prints the site check for `--target`, exiting non-zero and naming the step that fixes it unless the token reaches the
 * site.
 */
async function runCheckSite(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(argv, [{ name: 'target', takesValue: true }], ['target']);
  const site = normalizeSite(values['target'] ?? '');
  const diagnosis = await readSiteCheck(site, bindTwg(runTwg, undefined));
  writeJson(diagnosis.check);
  if (diagnosis.check.match) {
    return;
  }

  process.stderr.write(`manage-jira-ticket: ${describeSiteRefusal(diagnosis)}\n`);
  process.exitCode = 1;
}

/**
 * Posts `--post` on the work item unless already posted, then transitions it to the repository's done status unless its
 * status category is done. Exits non-zero, after printing the result, when the site check refuses or a call fails.
 */
async function runClose(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(
    argv,
    [
      { name: 'key', takesValue: true },
      { name: 'post', takesValue: true },
    ],
    ['key'],
  );
  const postFile = values['post'] === '' ? undefined : values['post'];
  const markdown = postFile === undefined ? undefined : await readPost(postFile);

  const projectRoot = resolveProjectRoot();
  const doneStatus = await readDoneStatus(projectRoot);
  const site = await refuseOnSiteMismatch(await readTicketBaseUrl(projectRoot), 'Jira work item not closed');

  const scratchDir = await mkdtemp(path.join(tmpdir(), 'manage-jira-ticket-'));
  try {
    const post = markdown === undefined ? undefined : await writePost(scratchDir, markdown);
    const outcome = await closeWorkItem(
      { doneStatus, key: values['key'] ?? '', post },
      bindTwg(runTwg, site ?? undefined),
    );
    writeJson(outcome.result);
    if (!outcome.ok) {
      process.stderr.write(`manage-jira-ticket: ${outcome.result.error ?? 'close failed'}\n`);
      process.exitCode = 1;
    }
  } finally {
    await rm(scratchDir, { force: true, recursive: true });
  }
}

/**
 * Posts `--post` as a comment on the work item unless a comment already opens with its first line, and prints the id of
 * the comment made or found. Exits non-zero, after printing the result, when the site check refuses or a call fails.
 */
async function runComment(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(
    argv,
    [
      { name: 'key', takesValue: true },
      { name: 'post', takesValue: true },
    ],
    ['key', 'post'],
  );
  const markdown = await readPost(values['post'] ?? '');
  const site = await refuseOnSiteMismatch(await readTicketBaseUrl(resolveProjectRoot()), 'Jira comment not posted');

  const scratchDir = await mkdtemp(path.join(tmpdir(), 'manage-jira-ticket-'));
  try {
    const outcome = await postComment(
      values['key'] ?? '',
      await writePost(scratchDir, markdown),
      bindTwg(runTwg, site ?? undefined),
      { readBack: true },
    );
    if (!outcome.ok) {
      writeJson({ activeSite: site, error: outcome.error });
      process.stderr.write(`manage-jira-ticket: ${outcome.error}\n`);
      process.exitCode = 1;
      return;
    }
    if (outcome.diagnostic !== null) {
      process.stderr.write(`manage-jira-ticket: ${outcome.diagnostic}\n`);
    }
    writeJson({ ...outcome.result, activeSite: site });
  } finally {
    await rm(scratchDir, { force: true, recursive: true });
  }
}

/** Converts the body to ADF and writes it to `--out`. */
async function runConvertBody(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(
    argv,
    [
      { name: 'body-file', takesValue: true },
      { name: 'out', takesValue: true },
    ],
    ['body-file', 'out'],
  );
  const adfPath = path.resolve(values['out'] ?? '');
  const adf = convertMarkdownToAdf(await readBody(values['body-file'] ?? ''));
  await writeFile(adfPath, `${JSON.stringify(adf)}\n`);
  writeJson({ adfPath });
}

/**
 * Resolves the target, converts the body, and creates the work item. Exits non-zero, after printing the result, when the
 * preferences do not name a project or the create did not yield a key.
 */
async function runCreate(argv: readonly string[]): Promise<void> {
  const { switches, values } = parseFlags(
    argv,
    [
      { name: 'body-file', takesValue: true },
      { name: 'parent', takesValue: true },
      { name: 'summary', takesValue: true },
      { name: 'umbrella', takesValue: false },
      { name: 'work-type', takesValue: true },
    ],
    ['body-file', 'summary', 'work-type'],
  );
  const markdown = await readBody(values['body-file'] ?? '');
  const projectRoot = resolveProjectRoot();
  const target = await readTarget(
    values['work-type'] ?? '',
    await readProjectPreferences(projectRoot),
    switches.has('umbrella'),
  );
  if ('fallback' in target) {
    writeJson(target);
    process.stderr.write(`manage-jira-ticket: ${target.warning}\n`);
    process.exit(1);
  }

  const baseUrl = await readTicketBaseUrl(projectRoot);
  const activeSite = await refuseOnSiteMismatch(baseUrl, 'Jira work item not created');

  const scratchDir = await mkdtemp(path.join(tmpdir(), 'manage-jira-ticket-'));
  try {
    const fieldsPath = path.join(scratchDir, 'fields.json');
    await writeFile(fieldsPath, JSON.stringify({ description: convertMarkdownToAdf(markdown) }));
    const parent = values['parent'] === '' ? undefined : values['parent'];
    const outcome = await createWorkItem(
      { ...target, fieldsPath, parent, summary: values['summary'] ?? '' },
      bindTwg(runTwg, activeSite ?? undefined),
    );
    for (const diagnostic of outcome.diagnostics) {
      process.stderr.write(`manage-jira-ticket: ${diagnostic}\n`);
    }
    writeJson({ ...outcome.result, activeSite });
    if (!outcome.ok) {
      process.exitCode = 1;
    }
  } finally {
    await rm(scratchDir, { force: true, recursive: true });
  }
}

/** Prints the status to which a close transitions a work item, without any `twg` call. */
async function runDoneStatus(argv: readonly string[]): Promise<void> {
  parseFlags(argv, [], []);
  writeJson({ doneStatus: await readDoneStatus(resolveProjectRoot()) });
}

/**
 * Records the repo of the work item `--key` in `thor-jira`'s ledger under the name that `thor-jira` resolves for the
 * project root. Exits non-zero, after printing the result, only when `thor-jira` ran and failed.
 */
async function runRecordRepo(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(argv, [{ name: 'key', takesValue: true }], ['key']);
  const projectRoot = resolveProjectRoot();
  const outcome = await recordRepo({ key: values['key'] ?? '' }, (args) => runThorJira(args, projectRoot));
  writeJson(outcome.result);
  if ('error' in outcome.result) {
    process.stderr.write(`manage-jira-ticket: thor-jira repo set failed: ${outcome.result.error}\n`);
  }
  if (!outcome.ok) {
    process.exitCode = 1;
  }
}

/**
 * Resolves and prints the target for `--work-type`, as an umbrella under `--umbrella`. Under `--parent-level`, the
 * issue type is the one that the work item takes under a parent at that level, and `parentAllowed` reports whether
 * Jira accepts that parent for it.
 */
async function runResolveTarget(argv: readonly string[]): Promise<void> {
  const { switches, values } = parseFlags(
    argv,
    [
      { name: 'parent-level', takesValue: true },
      { name: 'umbrella', takesValue: false },
      { name: 'work-type', takesValue: true },
    ],
    ['work-type'],
  );
  const parentLevel = readParentLevel(values['parent-level']);
  const preferences = await readProjectPreferences(resolveProjectRoot());
  const target = await readTarget(values['work-type'] ?? '', preferences, switches.has('umbrella'));
  if ('fallback' in target) {
    writeJson(target);
    return;
  }
  if (parentLevel === undefined) {
    writeJson({ issueType: target.issueType, projectKey: target.projectKey });
    return;
  }
  writeJson({ ...resolveChildIssueType(target, parentLevel), projectKey: target.projectKey });
}

/**
 * Converts the body to ADF and replaces the work item's description with it. Exits non-zero, after printing the
 * result, when the site check refuses or the update fails.
 */
async function runUpdate(argv: readonly string[]): Promise<void> {
  const { values } = parseFlags(
    argv,
    [
      { name: 'body-file', takesValue: true },
      { name: 'key', takesValue: true },
    ],
    ['body-file', 'key'],
  );
  const markdown = await readBody(values['body-file'] ?? '');
  const site = await refuseOnSiteMismatch(
    await readTicketBaseUrl(resolveProjectRoot()),
    'Jira description not updated',
  );

  const scratchDir = await mkdtemp(path.join(tmpdir(), 'manage-jira-ticket-'));
  try {
    const fieldsPath = path.join(scratchDir, 'fields.json');
    await writeFile(fieldsPath, JSON.stringify({ description: convertMarkdownToAdf(markdown) }));
    const outcome = await updateWorkItem(values['key'] ?? '', fieldsPath, bindTwg(runTwg, site ?? undefined));
    if (!outcome.ok) {
      writeJson({ activeSite: site, error: outcome.error });
      process.stderr.write(`manage-jira-ticket: ${outcome.error}\n`);
      process.exitCode = 1;
      return;
    }
    writeJson({ activeSite: site, updated: true });
  } finally {
    await rm(scratchDir, { force: true, recursive: true });
  }
}

/** Writes `value` to stdout as indented JSON. */
function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** Writes the post's Markdown to `post.md` in `scratchDir` and returns the request that posts it. */
async function writePost(scratchDir: string, markdown: string): Promise<PostRequest> {
  const markdownPath = path.join(scratchDir, 'post.md');
  await writeFile(markdownPath, markdown);
  return { firstLine: readFirstLine(convertMarkdownToAdf(markdown)), markdownPath };
}

// endregion | Helpers
