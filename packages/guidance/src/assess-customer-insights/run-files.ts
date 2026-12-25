/** The paths of a run's files, and the reads and writes that check each file against its schema. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';

import { CommandError } from '../assess-security/command-error.ts';
import { isRecord } from '../lib/type-guards.ts';
import { type Coder, CODERS } from './coding-schemas.ts';
import type { DumpFormat } from './dump-reader.ts';
import {
  CONTEXT_ITEMS,
  type ContextItem,
  type Inputs,
  type InputSource,
  InputsSchema,
  type RunRecord,
  RunRecordSchema,
  type SourceFormat,
  type STAGE_NUMBERS,
} from './schemas.ts';

/** The subdirectory of a ticket directory that contains its customer-insights runs. */
export const TICKET_INSIGHTS_DIR = 'customer-insights';

/** Returns the directory of a file source's profile, classification, aggregate plan, and computed answers. */
export function getFileSourceDir(runDir: string, source: string): string {
  return path.join(runDir, 'file', source);
}

/** Returns the directory of a support source's coding files: the assignments, the pilot, the codebook, and batches. */
export function getCodingDir(runDir: string, source: string): string {
  return path.join(getFileSourceDir(runDir, source), 'coding');
}

/** Returns the path of a coder's batch of conversations, `{coder}/batch-{nn}.jsonl` under the coding directory. */
export function getBatchPath(runDir: string, source: string, coder: Coder, batch: number): string {
  return path.join(getCodingDir(runDir, source), coder, `batch-${String(batch).padStart(2, '0')}.jsonl`);
}

/** Returns the path of a coder's codings of a batch, beside the batch's file. */
export function getCodingsPath(runDir: string, source: string, coder: Coder, batch: number): string {
  return getBatchPath(runDir, source, coder, batch).replace(/\.jsonl$/, '.codings.json');
}

/** Returns the directory of one round of one relay source. */
export function getRoundDir(runDir: string, source: string, round: number): string {
  return path.join(runDir, 'relay', source, `round-${String(round).padStart(2, '0')}`);
}

/** Returns each round number of a relay source that has a directory, in ascending order. */
export function listRounds(runDir: string, source: string): number[] {
  const sourceDir = path.join(runDir, 'relay', source);
  if (!existsSync(sourceDir)) return [];
  return readdirSync(sourceDir)
    .map((name) => /^round-(\d+)$/.exec(name)?.[1])
    .filter((digits) => digits !== undefined)
    .map(Number)
    .toSorted((a, b) => a - b);
}

/** Returns each file under the coders' directories of a coding directory whose name matches the pattern. */
export function listCoderFiles(codingDir: string, pattern: RegExp): string[] {
  return CODERS.flatMap((coder) => {
    const dir = path.join(codingDir, coder);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => pattern.test(name))
      .toSorted()
      .map((name) => path.join(dir, name));
  });
}

/** Returns each file source of the run that has a directory, in name order. */
export function listFileSources(runDir: string): string[] {
  return listSubdirectories(path.join(runDir, 'file'));
}

/**
 * Returns what stage 0 has not settled: the context items whose source is `pending`, and the IDs of the relay sources
 * that do not state a message limit.
 */
export function listPendingInputs(inputs: Inputs): { items: ContextItem[]; messageLimits: string[] } {
  return {
    items: CONTEXT_ITEMS.filter((item) => inputs.context[item].source === 'pending'),
    messageLimits: inputs.sources
      .filter((source) => source.kind === 'relay' && source.messageLimit === undefined)
      .map((source) => source.id),
  };
}

/** Returns each relay source of the run that has a directory, in name order. */
export function listSources(runDir: string): string[] {
  return listSubdirectories(path.join(runDir, 'relay'));
}

/** Returns a source's format, `other` when `inputs.md` does not state one. */
export function getSourceFormat(source: InputSource): SourceFormat {
  return source.format ?? 'other';
}

/**
 * Returns the path of the customer conversations that the first coder coded without a theme under that version of
 * the codebook, the input of the revision to the next version.
 */
export function getUnthemedPath(runDir: string, source: string, codebookVersion: number): string {
  return path.join(getCodingDir(runDir, source), `unthemed-v${String(codebookVersion).padStart(2, '0')}.jsonl`);
}

/** Returns each unthemed file of a coding directory with the codebook version that its name states. */
export function listUnthemedFiles(codingDir: string): Array<{ codebookVersion: number; file: string }> {
  if (!existsSync(codingDir)) return [];
  const files: Array<{ codebookVersion: number; file: string }> = [];
  for (const name of readdirSync(codingDir).toSorted()) {
    const version = /^unthemed-v(\d+)\.jsonl$/.exec(name)?.[1];
    if (version !== undefined) files.push({ codebookVersion: Number(version), file: path.join(codingDir, name) });
  }
  return files;
}

/** Returns a dump source's format, refusing a source whose format `command` cannot read as a database dump. */
export function requireDumpFormat(source: InputSource, command: string): DumpFormat {
  const format = getSourceFormat(source);
  if (format === 'postgres-plain' || format === 'postgres-archive') return format;
  throw new CommandError('unsupported-format', `"${source.id}" has the format ${format}, which ${command} cannot read`);
}

/** Reads a JSON file and parses it with a schema, refusing a missing or invalid file with a named error. */
export function readJsonFile<Schema extends z.ZodType>(
  file: string,
  schema: Schema,
  missingCode: string,
): z.output<Schema> {
  if (!existsSync(file)) throw new CommandError(missingCode, `${file} does not exist`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new CommandError('invalid-input', `${file} is not valid JSON`);
  }
  return parseWith(schema, parsed, file);
}

/**
 * Reads a JSON Lines file and parses each non-empty line with a schema, returning each parsed line with its raw text.
 * Refuses a missing file with `missingCode`, and an invalid line with `invalid-input` naming its line number.
 */
export function readJsonLines<Schema extends z.ZodType>(
  file: string,
  schema: Schema,
  missingCode: string,
): Array<{ value: z.output<Schema>; raw: string }> {
  if (!existsSync(file)) throw new CommandError(missingCode, `${file} does not exist`);
  const lines: Array<{ value: z.output<Schema>; raw: string }> = [];
  for (const [index, raw] of readFileSync(file, 'utf8').split('\n').entries()) {
    if (raw.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new CommandError('invalid-input', `${file}:${index + 1} is not valid JSON`);
    }
    lines.push({ value: parseWith(schema, parsed, `${file}:${index + 1}`), raw });
  }
  return lines;
}

/** Reads the fenced `yaml` block of `inputs.md` and parses it. */
export function readInputs(runDir: string): Inputs {
  const file = path.join(runDir, 'inputs.md');
  if (!existsSync(file)) throw new CommandError('missing-inputs', `${file} does not exist`);
  return parseInputsMarkdown(readFileSync(file, 'utf8'), file);
}

/**
 * Parses the first fenced `yaml` block of an `inputs.md` text, and checks that each open question names a relay source
 * and that each test-account marker names a file source.
 */
export function parseInputsMarkdown(content: string, file: string): Inputs {
  const block = /^```yaml\n([\s\S]*?)\n```$/m.exec(content)?.[1];
  if (block === undefined) throw new CommandError('invalid-input', `${file} does not contain a fenced yaml block`);
  const inputs = parseWith(InputsSchema, parseYaml(block), file);
  for (const [item, entry] of Object.entries(inputs.context)) {
    if (entry.openQuestion === null) continue;
    const named = inputs.sources.find((source) => source.id === entry.openQuestion?.source);
    if (named === undefined) {
      throw new CommandError(
        'invalid-input',
        `${file}: ${item} names the source "${entry.openQuestion.source}", which sources does not list`,
      );
    }
    if (named.kind !== 'relay') {
      throw new CommandError(
        'invalid-input',
        `${file}: ${item} names the ${named.kind} source "${named.id}"; only a relay source answers a question`,
      );
    }
  }
  for (const marker of inputs.testAccounts) {
    const named = inputs.sources.find((source) => source.id === marker.source);
    if (named === undefined) {
      throw new CommandError(
        'invalid-input',
        `${file}: the test-account marker "${marker.id}" names the source "${marker.source}", which sources does not list`,
      );
    }
    if (named.kind !== 'file') {
      throw new CommandError(
        'invalid-input',
        `${file}: the test-account marker "${marker.id}" names the ${named.kind} source "${named.id}"; only a file source has fields`,
      );
    }
  }
  return inputs;
}

/**
 * Returns the run's file source of that ID, refusing a source that the inputs do not list or that is a relay
 * source.
 */
export function requireFileSource(runDir: string, source: string): InputSource {
  const listed = readInputs(runDir).sources.find((entry) => entry.id === source);
  if (listed === undefined) throw new CommandError('unknown-source', `inputs.md does not list the source "${source}"`);
  if (listed.kind !== 'file') {
    throw new CommandError(
      'not-file-source',
      `"${source}" is a ${listed.kind} source, which the run does not read as a file`,
    );
  }
  return listed;
}

/** Throws unless the run's inputs list the source as a relay source, the only kind that has rounds. */
export function requireRelaySource(runDir: string, source: string): void {
  const listed = readInputs(runDir).sources.find((entry) => entry.id === source);
  if (listed === undefined) throw new CommandError('unknown-source', `inputs.md does not list the source "${source}"`);
  if (listed.kind !== 'relay') {
    throw new CommandError('not-relay-source', `"${source}" is a ${listed.kind} source, which does not have rounds`);
  }
}

/** Resolves a file source's `access` as a path: `~/` against the home directory, a relative path against `root`. */
export function resolveSourcePath(access: string, root: string): string {
  if (access.startsWith('~/')) return path.join(homedir(), access.slice(2));
  return path.resolve(root, access);
}

/** Reads the run record. */
export function readRunRecord(runDir: string): RunRecord {
  return readJsonFile(path.join(runDir, 'run.json'), RunRecordSchema, 'missing-run');
}

/** Returns the version that a brief's frontmatter declares. */
export function readBriefVersion(briefPath: string): number {
  if (!existsSync(briefPath)) throw new CommandError('invalid-args', `the brief ${briefPath} does not exist`);
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(briefPath, 'utf8'))?.[1];
  const parsed: unknown = frontmatter === undefined ? undefined : parseYaml(frontmatter);
  const version = isRecord(parsed) ? parsed['version'] : undefined;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw new CommandError('invalid-input', `${briefPath} does not declare an integer version`);
  }
  return version;
}

/** Stamps the start or the end of a stage, refusing an end before a start. */
export function stampStage(
  record: RunRecord,
  stage: (typeof STAGE_NUMBERS)[number],
  event: 'start' | 'end',
  now: Date,
): RunRecord {
  const time = now.toISOString();
  if (event === 'start') return { ...record, stages: { ...record.stages, [stage]: { start: time } } };
  const current = record.stages[stage];
  if (current === undefined) throw new CommandError('invalid-args', `stage ${stage} has not started`);
  return { ...record, stages: { ...record.stages, [stage]: { ...current, end: time } } };
}

/** Writes a value as indented JSON, creating its directory. */
export function writeJsonFile(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Writes the run record. */
export function writeRunRecord(runDir: string, record: RunRecord): void {
  writeJsonFile(path.join(runDir, 'run.json'), record);
}

// region | Helpers

/** Returns the names of a directory's subdirectories, in name order, or none when the directory does not exist. */
function listSubdirectories(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
}

/** Parses a value with a schema, refusing it with `invalid-input` and the schema's first issue. */
function parseWith<Schema extends z.ZodType>(schema: Schema, value: unknown, file: string): z.output<Schema> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue === undefined || issue.path.length === 0 ? '' : ` at ${issue.path.join('.')}`;
  throw new CommandError('invalid-input', `${file}${where}: ${issue?.message ?? 'invalid'}`);
}

// endregion | Helpers
