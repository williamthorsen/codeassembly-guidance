/**
 * Seeds the assessment ledger from the assessment runs that the artifact directory saved before the ledger existed.
 * Sends each run that it can reconstruct to `assessment-runs record`, with `--dry-run` unless `--write` is passed, and
 * reports each run that it cannot reconstruct with its reason.
 *
 * Usage: node scripts/seed-assessment-ledger.ts [--artifacts <dir>] [--harness-dir <dir>] [--write]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({
  options: {
    artifacts: { type: 'string', default: path.join(os.homedir(), 'ai-artifacts', 'projects') },
    'harness-dir': { type: 'string', default: path.join(os.homedir(), '.claude') },
    write: { type: 'boolean', default: false },
  },
});

main();

/** Collects the candidates, records each one, and prints one line per run with a closing count. */
function main(): void {
  const registry = readRegistry();
  const outcomes: Outcome[] = [];
  for (const slug of readDirectoryNames(options.artifacts)) {
    const ticketsDir = path.join(options.artifacts, slug, 'tickets');
    for (const ticketId of readDirectoryNames(ticketsDir)) {
      const ticketDir = path.join(ticketsDir, ticketId);
      for (const run of collectRuns(ticketDir, ticketId)) {
        outcomes.push(resolveAndRecord(run, slug, registry));
      }
    }
  }
  for (const outcome of outcomes) process.stdout.write(`${formatOutcome(outcome)}\n`);
  const counts = new Map<string, number>();
  for (const outcome of outcomes) counts.set(outcome.status, (counts.get(outcome.status) ?? 0) + 1);
  const summary = counts
    .entries()
    .map(([status, count]) => `${count} ${status}`)
    .toArray()
    .join(', ');
  process.stdout.write(`\n${options.write ? 'Wrote' : 'Dry run'}: ${summary || 'no runs found'}\n`);
  process.exitCode = outcomes.some((outcome) => outcome.status === 'refused') ? 1 : 0;
}

// region | Helpers

/** A saved run, reconstructed as far as its artifacts allow, before its repository is resolved. */
interface Run {
  kind: 'code-health' | 'security' | 'usability';
  source: string;
  ticketId: string;
  fields?: { scope: string; time: string; commit: string; findings: string; findingsCount: number };
  problem?: string;
}

/** The result of one run: recorded (or would be), already recorded, not reconstructable, or refused by `record`. */
interface Outcome {
  run: Run;
  status: 'recorded' | 'would record' | 'already recorded' | 'not reconstructable' | 'refused';
  repository?: string;
  detail?: string;
}

/** A registry entry: the repository as GitHub names it, and the clone's path on this machine, when it has one. */
interface RegistryEntry {
  repository: string;
  clone: string | undefined;
}

/** Returns the runs of every kind that a ticket directory saved. */
function collectRuns(ticketDir: string, ticketId: string): Run[] {
  const runs: Run[] = [];
  for (const file of readDirectoryNames(ticketDir)) {
    if (file.endsWith('_code-health-findings.md')) runs.push(...readCodeHealthRuns(ticketDir, file, ticketId));
    if (file.endsWith('_usability-findings.md')) runs.push(readUsabilityRun(ticketDir, file, ticketId));
  }
  const securityDir = path.join(ticketDir, 'security');
  for (const runDir of readDirectoryNames(securityDir)) {
    if (existsSync(path.join(securityDir, runDir, 'run.json'))) {
      runs.push(...readSecurityRuns(path.join(securityDir, runDir), ticketId));
    }
  }
  return runs;
}

/** Expands an abbreviated commit to its full SHA in the clone, or returns undefined when the clone lacks it. */
function expandCommit(clone: string, commit: string): string | undefined {
  const result = spawnSync('git', ['-C', clone, 'rev-parse', '--verify', '--quiet', commit + '^{commit}'], {
    encoding: 'utf8',
  });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/** Formats one outcome as a line: the status, the kind, the repository, the fields or the reason, and the source. */
function formatOutcome(outcome: Outcome): string {
  const { run } = outcome;
  const where = outcome.repository ?? '?';
  const fields =
    run.fields === undefined
      ? ''
      : ` ${run.fields.scope} ${run.fields.time} ${run.fields.commit.slice(0, 8)} findings=${run.fields.findingsCount}`;
  const detail = outcome.detail === undefined ? '' : ` -- ${outcome.detail}`;
  const source = path.relative(options.artifacts, run.source);
  return `${outcome.status}: ${run.kind} ${where}${fields}${detail} (${source})`;
}

/** True for a non-null object that is not an array. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when a proposal's `paths` name the scope or a path beneath it. */
function namesPathUnder(proposal: unknown, scope: string): boolean {
  const paths = isObject(proposal) && Array.isArray(proposal['paths']) ? proposal['paths'] : [];
  return paths.some((entry) => typeof entry === 'string' && (entry === scope || entry.startsWith(`${scope}/`)));
}

/**
 * Returns the paths that a code-health brief's `## Unit` sentence names beneath a unit other than `.`, when every one
 * of them is narrower than the unit, and otherwise the unit: The sensors take one unit path, so a run over several
 * packages states the broader unit in `sense.json` and its real scope in the brief.
 */
function readBriefScopes(ticketDir: string, briefName: string | undefined, unit: string): string[] {
  if (unit === '.') return [unit];
  const briefs = readDirectoryNames(ticketDir).filter((name) => name.endsWith('_code-health-brief.md'));
  const brief = briefName !== undefined && briefs.includes(briefName) ? briefName : briefs.at(-1);
  if (brief === undefined) return [unit];
  const text = readFileSync(path.join(ticketDir, brief), 'utf8');
  const sentence = /^## Unit\s*\n+(.+)$/m.exec(text)?.[1]?.split(/\. (?=[A-Z])/, 1)[0] ?? '';
  const paths = sentence
    .matchAll(/`([^`\s*?]+)`/g)
    .map((match) => (match[1] ?? '').replace(/\/$/, ''))
    .filter((candidate) => candidate === unit || candidate.startsWith(`${unit}/`))
    .toArray();
  if (paths.length === 0 || paths.includes(unit)) return [unit];
  return [...new Set(paths)];
}

/**
 * Reconstructs a code-health run from its findings artifact and the ticket directory's `code-health/`: the unit and
 * commit from `sense.json`, and the ranked proposals as the merged `proposals.json` less the entries of
 * `tracked.json`. Returns one run per scope that the brief narrows the unit to, each counting the ranked proposals
 * that name a path under it, or one run for the unit, counting every ranked proposal.
 */
function readCodeHealthRuns(ticketDir: string, file: string, ticketId: string): Run[] {
  const source = path.join(ticketDir, file);
  const run: Run = { kind: 'code-health', source, ticketId };
  const runDir = path.join(ticketDir, 'code-health');
  const sensePath = path.join(runDir, 'sense.json');
  if (!existsSync(sensePath)) return [{ ...run, problem: 'the run does not have code-health/sense.json' }];
  const proposalsPath = path.join(runDir, 'proposals.json');
  if (!existsSync(proposalsPath)) return [{ ...run, problem: 'the run does not have code-health/proposals.json' }];
  const sense: unknown = JSON.parse(readFileSync(sensePath, 'utf8'));
  const unit = readStringField(sense, 'unit');
  const commit = readStringField(sense, 'commit');
  if (unit === undefined || commit === undefined) return [{ ...run, problem: 'sense.json lacks unit or commit' }];
  const proposals: unknown = JSON.parse(readFileSync(proposalsPath, 'utf8'));
  if (!Array.isArray(proposals)) return [{ ...run, problem: 'proposals.json is not an array' }];
  const trackedIds = readTrackedIds(path.join(runDir, 'tracked.json'));
  const ranked = proposals.filter((proposal) => !trackedIds.has(readStringField(proposal, 'id') ?? ''));
  const text = readFileSync(source, 'utf8');
  const time = readRunTime(text, file);
  const scopes = readBriefScopes(ticketDir, readFrontmatterValue(text, 'brief'), unit);
  return scopes.map((scope) => {
    const findingsCount =
      scope === unit ? ranked.length : ranked.filter((proposal) => namesPathUnder(proposal, scope)).length;
    return { ...run, fields: { scope, time, commit, findings: source, findingsCount } };
  });
}

/** Returns the sorted entry names of a directory, or none when it cannot be read. */
function readDirectoryNames(dir: string): string[] {
  try {
    return readdirSync(dir).toSorted();
  } catch {
    return [];
  }
}

/** Returns the value of a top-level or indented `key: value` line in a Markdown file's frontmatter, unquoted. */
function readFrontmatterValue(text: string, key: string): string | undefined {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
  if (frontmatter === undefined) return undefined;
  const match = new RegExp(String.raw`^\s*${key}:\s*(.+)$`, 'm').exec(frontmatter);
  return match?.[1]?.trim().replaceAll(/^['"]|['"]$/g, '');
}

/** Reads the repo registry, keyed by entry name. */
function readRegistry(): Map<string, RegistryEntry> {
  const output = execFileSync('thor-repo', ['list', '--clone', 'all', '--json'], { encoding: 'utf8' });
  const parsed: unknown = JSON.parse(output);
  const repos = isObject(parsed) && Array.isArray(parsed['repos']) ? parsed['repos'] : [];
  const registry = new Map<string, RegistryEntry>();
  for (const entry of repos) {
    const name = readStringField(entry, 'name');
    const repository = readStringField(entry, 'repo');
    if (name === undefined || repository === undefined) continue;
    const rawPath = readStringField(entry, 'path');
    const clone = rawPath?.replace(/^~(?=\/|$)/, () => os.homedir());
    registry.set(name, { repository, clone: clone !== undefined && existsSync(clone) ? clone : undefined });
  }
  return registry;
}

/** Returns a run's time: its artifact's `provenance.timestamp`, or else the time that its file name's prefix states. */
function readRunTime(text: string, file: string): string {
  const timestamp = readFrontmatterValue(text, 'timestamp');
  if (timestamp !== undefined) return timestamp;
  const [, date = '', time = ''] = /^(\d{8})-(\d{6})Z_/.exec(file) ?? [];
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}Z`;
}

/** Reconstructs one run per scope entry of a security run directory, from its `run.json` and `report.md`. */
function readSecurityRuns(runDir: string, ticketId: string): Run[] {
  const source = path.join(runDir, 'run.json');
  const base: Run = { kind: 'security', source, ticketId };
  const state: unknown = JSON.parse(readFileSync(source, 'utf8'));
  const exported = isObject(state) ? state['export'] : undefined;
  const commit = readStringField(exported, 'commit');
  const scopes = isObject(exported) && Array.isArray(exported['scope']) ? exported['scope'] : [];
  const stages = isObject(state) && isObject(state['stages']) ? Object.values(state['stages']) : [];
  const ends = stages.map((stage) => readStringField(stage, 'end')).filter((end) => end !== undefined);
  const time = ends.toSorted().at(-1);
  const reportPath = path.join(runDir, 'report.md');
  if (!existsSync(reportPath)) return [{ ...base, problem: 'the run is unfinished: it does not have report.md' }];
  if (commit === undefined) return [{ ...base, problem: 'run.json lacks export.commit' }];
  if (time === undefined) return [{ ...base, problem: 'run.json lacks a stage end time' }];
  // Count only the rows of the findings section: a later section lists the items that the review disposed of.
  const report = /^## Findings\b[\s\S]*?(?=^## )/m.exec(readFileSync(reportPath, 'utf8'))?.[0] ?? '';
  const findingsCount = new Set(report.matchAll(/^\|\s*(M\d+)\s*\|/gm).map((match) => match[1])).size;
  const runs = scopes
    .filter((scope) => typeof scope === 'string')
    .map((scope) => ({ ...base, fields: { scope, time, commit, findings: reportPath, findingsCount } }));
  return runs.length > 0 ? runs : [{ ...base, problem: 'run.json lacks export.scope' }];
}

/** Returns a string property of a value, or undefined when the value is not an object or the property not a string. */
function readStringField(value: unknown, key: string): string | undefined {
  if (!isObject(value)) return undefined;
  const field = value[key];
  return typeof field === 'string' ? field : undefined;
}

/** Returns the IDs of the proposals that a `tracked.json` moved out of the ranking, or none when the file is absent. */
function readTrackedIds(file: string): Set<string> {
  if (!existsSync(file)) return new Set();
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const tracked = isObject(parsed) && Array.isArray(parsed['tracked']) ? parsed['tracked'] : [];
  return new Set(tracked.map((entry) => readStringField(entry, 'id')).filter((id) => id !== undefined));
}

/**
 * Reconstructs a usability run from its findings artifact, whose count is the merged count that its body states, or
 * else its first "{N} findings", or else the number of distinct finding IDs (`F1`, `F01`); its commit is expanded
 * once the clone is known.
 */
function readUsabilityRun(ticketDir: string, file: string, ticketId: string): Run {
  const source = path.join(ticketDir, file);
  const run: Run = { kind: 'usability', source, ticketId };
  const text = readFileSync(source, 'utf8');
  const body = text.replace(/^---\n[\s\S]*?\n---/, '');
  const commit = readFrontmatterValue(text, 'commit');
  if (commit === undefined) return { ...run, problem: 'the findings artifact does not state a commit' };
  const stated =
    /\bmerged\b[^.]*?\b(\d+) (?:findings|problems)\b/i.exec(body)?.[1] ??
    /\b(\d+) (?:merged )?findings\b/.exec(body)?.[1];
  const ids = new Set(body.matchAll(/\bF(\d+)\b/g).map((match) => Number(match[1] ?? ''))).size;
  const findingsCount = stated === undefined ? ids : Number(stated);
  if (findingsCount === 0) return { ...run, problem: 'the findings artifact states neither a count nor finding IDs' };
  const time = readRunTime(text, file);
  return { ...run, fields: { scope: '.', time, commit, findings: source, findingsCount } };
}

/** Resolves a run's repository and full commit, then sends it to `record`. */
function resolveAndRecord(run: Run, slug: string, registry: Map<string, RegistryEntry>): Outcome {
  if (run.problem !== undefined) return { run, status: 'not reconstructable', detail: run.problem };
  const entry = registry.get(slug);
  if (entry === undefined) {
    return { run, status: 'not reconstructable', detail: `the repo registry does not have an entry named ${slug}` };
  }
  const { repository } = entry;
  if (run.fields === undefined) return { run, status: 'not reconstructable', repository, detail: 'no fields' };
  let fields = run.fields;
  if (!/^[0-9a-f]{40}$/.test(fields.commit)) {
    if (entry.clone === undefined) {
      const detail = `the commit ${fields.commit} is abbreviated and ${slug} is not cloned on this machine`;
      return { run, status: 'not reconstructable', repository, detail };
    }
    const commit = expandCommit(entry.clone, fields.commit);
    if (commit === undefined) {
      const detail = `the commit ${fields.commit} does not expand in ${entry.clone}`;
      return { run, status: 'not reconstructable', repository, detail };
    }
    fields = { ...fields, commit };
  }
  const resolved: Run = { ...run, fields };
  const args = [
    path.join(options['harness-dir'], 'scripts', 'assessment-runs.mjs'),
    'record',
    '--kind',
    run.kind,
    '--repository',
    repository,
    '--scope',
    fields.scope,
    '--ticket',
    `https://github.com/${repository}/issues/${run.ticketId}`,
    '--findings',
    fields.findings,
    '--findings-count',
    String(fields.findingsCount),
    '--commit',
    fields.commit,
    '--time',
    fields.time,
    ...(options.write ? [] : ['--dry-run']),
  ];
  const result = spawnSync('node', args, { encoding: 'utf8' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    const detail = `record printed something other than JSON (exit ${result.status}): ${result.stderr.trim()}`;
    return { run: resolved, status: 'refused', repository, detail };
  }
  if (isObject(parsed) && parsed['ok'] === true) {
    const sync = isObject(parsed['sync']) ? parsed['sync'] : undefined;
    const status = options.write ? 'recorded' : 'would record';
    if (sync === undefined || sync['pushed'] === true) return { run: resolved, status, repository };
    return { run: resolved, status, repository, detail: `sync: ${JSON.stringify(sync)}` };
  }
  const error = readStringField(parsed, 'error');
  if (error === 'record-exists') return { run: resolved, status: 'already recorded', repository };
  const detail = `${error ?? 'unknown'}: ${readStringField(parsed, 'message') ?? ''}`;
  return { run: resolved, status: 'refused', repository, detail };
}

// endregion | Helpers
