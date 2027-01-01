/**
 * The `rank` command: reads clone paths, runs each kind's probe over each clone, reads the tracker state that sets a
 * scope apart, and returns the ranked and set-apart entries with every warning.
 */
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { readGlobalPreferences } from '../derive-session-context/read-preferences.ts';
import { CommandError } from './command-error.ts';
import { readCurrentRulebookVersions } from './current-rulebooks.ts';
import { listInventoryScopes } from './inventory.ts';
import { type DiscoveredPolicy, discoverPolicies, expandProbeCommand, resolveSignals } from './policy.ts';
import type { ProbeCommandRunner } from './probe-command.ts';
import { parseProbeOutput, type ProbeOutput, type ProbeRequest, type ProbeSignalConfig } from './probe-schema.ts';
import {
  classifyScope,
  compareNames,
  type LastTicketState,
  orderEntries,
  RANKED_STATUSES,
  type RankEntry,
} from './rank.ts';
import { runRecordProbe } from './record-probe.ts';
import { listScopeRecords, resolveRunStore } from './store.ts';
import { type GitRunner, refreshStore } from './sync.ts';
import { type GhRunner, listOpenRunTickets, type OpenRunTicket, readIssueState } from './ticket-state.ts';
import type { CodedWarning } from './warning-codes.ts';

/** A warning about the run, a repository, a kind, or one scope, with its code from `WARNING_CODES`. */
export interface RankWarning extends CodedWarning {
  repository?: string | undefined;
  kind?: string | undefined;
  scope?: string | undefined;
}

/** The result of `rank`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- an interface lacks the implicit index signature that `CommandResult`'s `Record<string, unknown>` payload requires.
export type RankResult = {
  ok: true;
  generatedAt: string;
  entries: RankEntry[];
  apart: RankEntry[];
  warnings: RankWarning[];
};

/** Everything `rank` reads from its environment, injected so that tests can supply fixtures. */
export interface RankContext {
  home: string;
  now: Date;
  stdin: string;
  git: GitRunner;
  gh: GhRunner;
  runProbeCommand: ProbeCommandRunner;
}

/** Ranks the scopes of every clone that stdin names, for every policy in the harness or the one kind given. */
export async function runRank(
  options: { harnessDir: string; kind?: string },
  context: RankContext,
): Promise<RankResult> {
  const warnings: RankWarning[] = [];
  const discovered = discoverPolicies(options.harnessDir, options.kind);
  warnings.push(...discovered.warnings);
  if (discovered.policies.length === 0) {
    const narrowing = options.kind === undefined ? '' : ` for the kind ${options.kind}`;
    throw new CommandError(
      'no-policies',
      `no assessment policy found under ${path.join(options.harnessDir, 'skills')}${narrowing}`,
    );
  }

  const storePath = discovered.policies.some(({ policy }) => policy.probe === undefined)
    ? await openStore(context, warnings)
    : undefined;
  const preferences = await readGlobalPreferences(context.home);
  const currentRulebooks = readCurrentRulebookVersions(options.harnessDir);
  const kinds = discovered.policies.map((found) => {
    const resolved = resolveSignals(found.policy, preferences);
    warnings.push(...resolved.warnings.map((warning) => ({ ...warning, kind: found.policy.kind })));
    return { found, signals: resolved.signals };
  });

  const entries: RankEntry[] = [];
  for (const repositoryPath of readClonePaths(context.stdin, context.home)) {
    const repository = readRepository(repositoryPath, context.git);
    if (repository === undefined) {
      warnings.push({
        code: 'no-github-origin',
        message: `${repositoryPath} does not have a GitHub origin remote; skipped`,
      });
      continue;
    }
    for (const { found, signals } of kinds) {
      const request: ProbeRequest = {
        repositoryPath,
        repository,
        kind: found.policy.kind,
        scopes: listInventoryScopes(repositoryPath, found.policy.inventory),
        signals,
      };
      const output = runProbe(found, request, { storePath, currentRulebooks, context });
      if (!output.ok) {
        warnings.push({ code: output.code, repository, kind: request.kind, message: output.message });
        continue;
      }
      warnings.push(
        ...output.output.warnings.map((warning): RankWarning => ({
          ...warning,
          code: warning.code ?? 'probe-warning',
          repository,
          kind: request.kind,
        })),
      );
      entries.push(...classifyProbed(output.output, found, signals, context.gh, warnings));
    }
  }

  const ranked = orderEntries(entries.filter((entry) => RANKED_STATUSES.has(entry.status)));
  const apart = entries.filter((entry) => !RANKED_STATUSES.has(entry.status)).toSorted(compareNames);
  for (const entry of apart) {
    warnings.push({ ...describeApart(entry), repository: entry.repository, kind: entry.kind, scope: entry.scope });
  }
  return { ok: true, generatedAt: context.now.toISOString(), entries: ranked, apart, warnings };
}

// region | Helpers

/** Classifies each scope of one probe output, reading the tracker state that each needs. */
function classifyProbed(
  output: ProbeOutput,
  found: DiscoveredPolicy,
  signals: Record<string, ProbeSignalConfig>,
  gh: GhRunner,
  warnings: RankWarning[],
): RankEntry[] {
  const { repository, kind } = output;
  const listed = listOpenRunTickets(repository, found.policy.skill, gh);
  let openTickets: OpenRunTicket[] | undefined;
  if (listed.ok) {
    openTickets = listed.tickets;
    if (listed.truncated) {
      warnings.push({
        code: 'open-issue-listing-truncated',
        repository,
        kind,
        message: 'the open-issue listing reached its limit; a pending run may be missed',
      });
    }
  } else {
    warnings.push({
      code: 'pending-check-not-run',
      repository,
      kind,
      message: `the pending check did not run: ${listed.message}`,
    });
  }
  return output.scopes.map((probed) => {
    let lastTicket: LastTicketState = 'none';
    const ticket = probed.lastRun?.ticket;
    if (probed.exists && ticket !== undefined) {
      const state = readIssueState(ticket, repository, gh);
      if (state.ok) {
        lastTicket = state.open ? 'open' : 'closed';
      } else {
        lastTicket = 'unknown';
        warnings.push({
          code: 'gated-check-not-run',
          repository,
          kind,
          scope: probed.scope,
          message: `the gated check did not run: ${state.message}`,
        });
      }
    }
    return classifyScope({ repository, kind, skill: found.policy.skill, probed, signals, openTickets, lastTicket });
  });
}

/** States why an entry is set apart from the ranking. */
function describeApart(entry: RankEntry): CodedWarning {
  if (entry.status === 'pending') {
    return { code: 'set-apart-pending', message: 'an open ticket schedules a run of this scope; not ranked' };
  }
  if (entry.status === 'gated')
    return { code: 'set-apart-gated', message: "the last run's triage is open; not ranked" };
  return { code: 'set-apart-missing', message: 'the scope does not exist at HEAD; not ranked' };
}

/** Names the `repository` or `kind` of a probe's output that differs from the request's, or returns undefined. */
function describeIdentityMismatch(output: ProbeOutput, request: ProbeRequest): string | undefined {
  const issues: string[] = [];
  if (output.repository !== request.repository) {
    issues.push(`repository: expected ${request.repository}, got ${output.repository}`);
  }
  if (output.kind !== request.kind) issues.push(`kind: expected ${request.kind}, got ${output.kind}`);
  return issues.length === 0 ? undefined : issues.join('; ');
}

/** Resolves the store for reading and refreshes it, turning a failed refresh into a warning. */
async function openStore(context: RankContext, warnings: RankWarning[]): Promise<string> {
  const store = await resolveRunStore(context.home, 'read');
  if (!store.ok) throw new CommandError(store.error, store.message);
  const refreshed = refreshStore(store.path, context.git);
  if (refreshed.reason === 'failed') {
    warnings.push({
      code: 'store-not-refreshed',
      message: `the store ${store.name} was read without a refresh: ${refreshed.step ?? ''} failed: ${refreshed.detail ?? ''}`,
    });
  }
  return store.path;
}

/** Returns the clone paths that stdin names, one per line, with a leading `~` expanded and blank lines skipped. */
function readClonePaths(stdin: string, home: string): string[] {
  return stdin
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => (line === '~' || line.startsWith('~/') ? path.join(home, line.slice(1)) : line));
}

/** Reads `owner/name` from the clone's `origin` remote, or undefined when it is absent or not on GitHub. */
function readRepository(repositoryPath: string, git: GitRunner): string | undefined {
  const remote = git(repositoryPath, ['remote', 'get-url', 'origin']);
  if (!remote.ok) return undefined;
  const match = /github[^:/]*[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(remote.stdout.trim());
  return match === null ? undefined : `${match[1] ?? ''}/${match[2] ?? ''}`;
}

/** Runs the kind's probe: the record probe in process, or the policy's command with the request on its stdin. */
function runProbe(
  found: DiscoveredPolicy,
  request: ProbeRequest,
  input: { storePath: string | undefined; currentRulebooks: ReadonlyMap<string, string | null>; context: RankContext },
): { ok: true; output: ProbeOutput } | ({ ok: false } & CodedWarning) {
  const { context } = input;
  if (found.policy.probe === undefined) {
    const records =
      input.storePath === undefined ? [] : listScopeRecords(input.storePath, request.repository, request.kind);
    const output = runRecordProbe({
      request,
      records,
      currentRulebooks: input.currentRulebooks,
      now: context.now,
      git: context.git,
    });
    const parsed = parseProbeOutput(output);
    return parsed.ok ? parsed : { ok: false, code: 'probe-output-invalid', message: parsed.message };
  }
  const command = expandProbeCommand(found.policy.probe.command, found.skillDir);
  const result = context.runProbeCommand(command, JSON.stringify(request), request.repositoryPath);
  if (!result.ok) {
    return { ok: false, code: 'probe-failed', message: `the probe ${command.join(' ')} failed: ${result.message}` };
  }
  let value: unknown;
  try {
    value = JSON.parse(result.stdout);
  } catch (error) {
    return {
      ok: false,
      code: 'probe-output-not-json',
      message: `the probe ${command.join(' ')} printed output that is not JSON: ${describeError(error)}`,
    };
  }
  const parsed = parseProbeOutput(value);
  const issue = parsed.ok ? describeIdentityMismatch(parsed.output, request) : parsed.message;
  if (!parsed.ok || issue !== undefined) {
    return {
      ok: false,
      code: 'probe-output-invalid',
      message: `the probe ${command.join(' ')} printed a non-conforming output: ${issue ?? ''}`,
    };
  }
  return parsed;
}

// endregion | Helpers
