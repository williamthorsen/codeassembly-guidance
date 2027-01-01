/**
 * Reads the tracker state that sets a scope apart from the ranking: an open ticket that schedules a run of the kind's
 * skill on the scope, and the state of the ticket that the scope's last run cites. Every `gh` call goes through an
 * injected runner.
 */
import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isRecord } from '../lib/type-guards.ts';
import type { GitResult } from './sync.ts';

/** The most open issues read per repository; a listing of exactly this many may be truncated. */
export const ISSUE_LIST_LIMIT = 1000;

/** Runs `gh` with `args`. */
export type GhRunner = (args: readonly string[]) => GitResult;

/** An open ticket whose first line schedules a run of a skill, with the unit that it names. */
export interface OpenRunTicket {
  url: string;
  unit: string;
}

/** Runs the real `gh` with prompts disabled, so that a missing login fails rather than waits. */
export const realGhRunner: GhRunner = (args) => {
  try {
    const stdout = execFileSync('gh', args, {
      encoding: 'utf8',
      env: { ...process.env, GH_PROMPT_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout.trim() };
  } catch (error) {
    const stderr = isRecord(error) ? error['stderr'] : undefined;
    return {
      ok: false,
      message: typeof stderr === 'string' && stderr.trim() !== '' ? stderr.trim() : describeError(error),
    };
  }
};

/**
 * Lists the open issues of `repository` whose body opens with ``Run `{skill}` on {unit}.``, with each unit normalized.
 * `truncated` is true when the listing reached `ISSUE_LIST_LIMIT`.
 */
export function listOpenRunTickets(
  repository: string,
  skill: string,
  gh: GhRunner,
): { ok: true; tickets: OpenRunTicket[]; truncated: boolean } | { ok: false; message: string } {
  const result = gh([
    'issue',
    'list',
    '--repo',
    repository,
    '--state',
    'open',
    '--limit',
    String(ISSUE_LIST_LIMIT),
    '--json',
    'number,url,body',
  ]);
  if (!result.ok) return { ok: false, message: result.message };
  let issues: unknown;
  try {
    issues = JSON.parse(result.stdout);
  } catch (error) {
    return { ok: false, message: `gh issue list printed output that is not JSON: ${describeError(error)}` };
  }
  if (!Array.isArray(issues)) return { ok: false, message: 'gh issue list did not print an array' };
  const tickets: OpenRunTicket[] = [];
  for (const issue of issues) {
    if (!isRecord(issue) || typeof issue['url'] !== 'string' || typeof issue['body'] !== 'string') continue;
    const unit = parseRunUnit(issue['body'], skill);
    if (unit !== undefined) tickets.push({ url: issue['url'], unit });
  }
  return { ok: true, tickets, truncated: issues.length >= ISSUE_LIST_LIMIT };
}

/** Strips backticks, a leading `./`, and a trailing `/` from a unit, so that it compares equal to a scope. */
export function normalizeUnit(unit: string): string {
  const bare = unit.trim().replaceAll('`', '').replace(/^\.\//, '');
  if (['', '.', './'].includes(bare)) return '.';
  return bare.replace(/\/+$/, '');
}

/** Returns the unit that a body's first line names in ``Run `{skill}` on {unit}.``, or undefined when it does not. */
export function parseRunUnit(body: string, skill: string): string | undefined {
  const firstLine = body.trimStart().split(/\r?\n/, 1)[0]?.trim() ?? '';
  const pattern = new RegExp(String.raw`^Run \x60?${escapeRegExp(skill)}\x60? on (.+)\.$`);
  const unit = pattern.exec(firstLine)?.[1];
  return unit === undefined ? undefined : normalizeUnit(unit);
}

/** Reads whether the GitHub issue that `ticket` names is open; refuses a ticket that does not name a GitHub issue. */
export function readIssueState(
  ticket: string,
  repository: string,
  gh: GhRunner,
): { ok: true; open: boolean } | { ok: false; message: string } {
  const url = toIssueUrl(ticket, repository);
  if (url === undefined) return { ok: false, message: `the ticket ${ticket} is not a GitHub issue` };
  const result = gh(['issue', 'view', url, '--json', 'state']);
  if (!result.ok) return { ok: false, message: result.message };
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    if (isRecord(parsed) && typeof parsed['state'] === 'string') return { ok: true, open: parsed['state'] === 'OPEN' };
  } catch {
    // Fall through to the shape refusal.
  }
  return { ok: false, message: `gh issue view did not report a state for ${url}` };
}

/**
 * Returns the issue URL that `ticket` names: a GitHub issue URL in any repository as given, or a `#N` ref resolved
 * against `repository`; undefined for any other form, such as a pull-request URL or a Jira key.
 */
export function toIssueUrl(ticket: string, repository: string): string | undefined {
  if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/.test(ticket)) return ticket;
  const number = /^#(\d+)$/.exec(ticket)?.[1];
  return number === undefined ? undefined : `https://github.com/${repository}/issues/${number}`;
}

// region | Helpers

/** Escapes the characters that a regular expression treats as syntax. */
function escapeRegExp(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
}

// endregion | Helpers
