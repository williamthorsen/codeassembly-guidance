/** The helper's command-line flags, and the parsers that turn their values into the types that commands take. */
import { describeError } from '@williamthorsen/toolbelt.errors';

import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { CommandError } from './command-error.ts';
import { FILE_KINDS, type FileKind, findFileKind } from './file-kinds.ts';
import {
  type Purpose,
  PURPOSES,
  READING_DEPTHS,
  type ReadingDepth,
  STAGE_NUMBERS,
  type StageNumber,
} from './schemas.ts';

export type FlagName =
  | 'allow-fetch'
  | 'batch'
  | 'brief'
  | 'cache-dir'
  | 'chrome'
  | 'class'
  | 'commit'
  | 'consolidations'
  | 'depth'
  | 'event'
  | 'exclude'
  | 'file'
  | 'finding-texts'
  | 'from'
  | 'id'
  | 'join'
  | 'kb'
  | 'kb-path'
  | 'keep-apart'
  | 'kind'
  | 'note'
  | 'out'
  | 'predecessor'
  | 'probe-write'
  | 'purpose'
  | 'reason'
  | 'replace'
  | 'reveal-flagged'
  | 'reviewer'
  | 'root'
  | 'rules-dir'
  | 'run-dir'
  | 'scope'
  | 'semgrep-config'
  | 'sensitive'
  | 'skip-trace'
  | 'stage'
  | 'subject'
  | 'template'
  | 'to'
  | 'ticket-dir'
  | 'tool'
  | 'type'
  | 'unread-reason';

const REPEATABLE_FLAGS: ReadonlySet<FlagName> = new Set([
  'class',
  'exclude',
  'join',
  'keep-apart',
  'scope',
  'sensitive',
  'skip-trace',
  'subject',
  'tool',
  'unread-reason',
]);

const FLAG_SPECS: ReadonlyArray<FlagSpec<FlagName>> = [
  { name: 'allow-fetch', takesValue: false },
  { name: 'batch', takesValue: true },
  { name: 'brief', takesValue: true },
  { name: 'cache-dir', takesValue: true },
  { name: 'chrome', takesValue: true },
  { name: 'class', takesValue: true },
  { name: 'commit', takesValue: true },
  { name: 'consolidations', takesValue: true },
  { name: 'depth', takesValue: true },
  { name: 'event', takesValue: true },
  { name: 'exclude', takesValue: true },
  { name: 'file', takesValue: true },
  { name: 'finding-texts', takesValue: true },
  { name: 'from', takesValue: true },
  { name: 'id', takesValue: true },
  { name: 'join', takesValue: true },
  { name: 'kb', takesValue: true },
  { name: 'kb-path', takesValue: true },
  { name: 'keep-apart', takesValue: true },
  { name: 'kind', takesValue: true },
  { name: 'note', takesValue: true },
  { name: 'out', takesValue: true },
  { name: 'predecessor', takesValue: true },
  { name: 'probe-write', takesValue: false },
  { name: 'purpose', takesValue: true },
  { name: 'reason', takesValue: true },
  { name: 'replace', takesValue: false },
  { name: 'reveal-flagged', takesValue: false },
  { name: 'reviewer', takesValue: true },
  { name: 'root', takesValue: true },
  { name: 'rules-dir', takesValue: true },
  { name: 'run-dir', takesValue: true },
  { name: 'scope', takesValue: true },
  { name: 'semgrep-config', takesValue: true },
  { name: 'sensitive', takesValue: true },
  { name: 'skip-trace', takesValue: true },
  { name: 'stage', takesValue: true },
  { name: 'subject', takesValue: true },
  { name: 'template', takesValue: true },
  { name: 'ticket-dir', takesValue: true },
  { name: 'to', takesValue: true },
  { name: 'tool', takesValue: true },
  { name: 'type', takesValue: true },
  { name: 'unread-reason', takesValue: true },
];

/** How help shows a flag: the placeholder of its value, absent for a boolean flag, and what the flag does. */
export interface FlagHelp {
  placeholder?: string;
  description: string;
}

/** Each flag's help, which a command's declaration may override with a description of its own. */
export const FLAG_HELP: Readonly<Record<FlagName, FlagHelp>> = {
  'allow-fetch': { description: 'Download a scanner that is neither on PATH nor named by --tool' },
  batch: { placeholder: '<path>', description: 'The input of the batch that the file answers' },
  brief: { placeholder: '<file>', description: 'The security-review brief' },
  'cache-dir': { placeholder: '<dir>', description: "The directory of osv-scanner's offline databases" },
  chrome: { placeholder: '<file>', description: 'The Chrome-family browser that prints the PDF' },
  class: { placeholder: '<class>', description: 'A class of personal data to scan for; every class by default' },
  commit: { placeholder: '<ref>', description: 'The commit to export' },
  consolidations: { placeholder: '<file>', description: 'A consolidations file' },
  depth: { placeholder: 'full|risk-based', description: 'The reading depth' },
  event: { placeholder: 'start|end', description: 'Whether the stage starts or ends' },
  exclude: { placeholder: '<glob>', description: 'A glob of files to leave out of the export' },
  file: { placeholder: '<path>', description: 'The file to read' },
  'finding-texts': { placeholder: '<file>', description: 'A finding-texts file' },
  from: { placeholder: '<line>', description: 'The first line to print; 1 by default' },
  id: { placeholder: '<id>', description: 'The ID of a saved scanner result' },
  join: { placeholder: '<ref>,<ref>...', description: 'Lens findings that report one flaw, to merge into one item' },
  kb: { placeholder: '<name>', description: 'The knowledge base that keeps the run' },
  'kb-path': { placeholder: '<dir>', description: "The knowledge base's directory" },
  'keep-apart': { placeholder: '<ref>,<ref>...', description: 'Overlapping lens findings to keep as separate items' },
  kind: { placeholder: '<kind>', description: 'The kind of file' },
  note: { placeholder: '<text>', description: 'What the action was and why, in 1 to 500 characters' },
  out: { placeholder: '<path>', description: 'Where to write the output' },
  predecessor: { placeholder: '<dir>', description: 'The run directory of the review that this run retests' },
  'probe-write': { description: 'Also report whether the run directory is writable' },
  purpose: { placeholder: 'review|rehearsal', description: "The run's purpose" },
  reason: { placeholder: '<text>', description: 'The reason for the decision' },
  replace: { description: 'Replace a ruleset already staged in the directory' },
  'reveal-flagged': { description: 'Let show print flagged lines unmasked' },
  reviewer: { placeholder: '<name>', description: 'The reviewer who decided' },
  root: { placeholder: '<repo>', description: 'The repository; the working directory by default' },
  'rules-dir': { placeholder: '<dir>', description: "The standing semgrep ruleset's directory" },
  'run-dir': { placeholder: '<dir>', description: 'The run directory' },
  scope: { placeholder: '<path>', description: 'A path of the repository to export' },
  'semgrep-config': { placeholder: '<file>', description: 'A local semgrep rule file or directory' },
  sensitive: { placeholder: '<path>', description: 'A path whose files a person must read' },
  'skip-trace': { placeholder: '<group>', description: 'A trace-closure group that was not reported' },
  stage: { placeholder: '<0-6>', description: "The brief's stage" },
  subject: { placeholder: '<ref>', description: 'An ID or a file:line, without spaces, that the entry concerns' },
  template: { placeholder: '<path>', description: 'The report template' },
  'ticket-dir': { placeholder: '<dir>', description: 'The ticket directory' },
  to: { placeholder: '<line>', description: 'The last line to print; 200 lines from --from by default' },
  tool: { placeholder: '<name>=<path>', description: "A scanner's executable, once per scanner" },
  type: { placeholder: '<type>', description: 'The type of entry' },
  'unread-reason': {
    placeholder: '<directory>=<text>',
    description: "Why a directory's files were not read, in a risk-based reading",
  },
};

/** Parsed flags: every value of each flag in the order given. */
export type ParsedFlags = ReadonlyMap<FlagName, readonly string[]>;

/** Reports whether a flag may be given more than once. */
export function isRepeatable(name: FlagName): boolean {
  return REPEATABLE_FLAGS.has(name);
}

/**
 * Scans the flags of `command`, refusing a positional argument, a repeated single-value flag, and a flag that the
 * command does not take.
 */
export function parseFlags(
  argv: readonly string[],
  command: { name: string; flags: readonly FlagName[] },
): ParsedFlags {
  let scanned;
  try {
    scanned = scanFlags(argv, FLAG_SPECS);
  } catch (error) {
    throw new CommandError('invalid-args', describeError(error));
  }
  if (scanned.positionals.length > 0) {
    throw new CommandError('invalid-args', `unexpected argument "${scanned.positionals[0]}"`);
  }
  const foreign = scanned.flags.find((flag) => !command.flags.includes(flag.name));
  if (foreign !== undefined) {
    throw new CommandError('invalid-args', `${command.name} does not take --${foreign.name}`);
  }
  const flags = new Map<FlagName, string[]>();
  for (const flag of scanned.flags) {
    const values = flags.get(flag.name) ?? [];
    if (values.length > 0 && !REPEATABLE_FLAGS.has(flag.name)) {
      throw new CommandError('invalid-args', `--${flag.name} may be given once`);
    }
    values.push(flag.value ?? '');
    flags.set(flag.name, values);
  }
  return flags;
}

/** Parses `--kind` as one of the kinds of file whose schema the helper prints. */
export function parseKind(value: string): FileKind {
  const kind = findFileKind(value);
  if (kind === undefined) {
    const kinds = Object.keys(FILE_KINDS).join(', ');
    throw new CommandError('invalid-args', `--kind expects one of ${kinds}, got "${value}"`);
  }
  return kind;
}

/** Parses a line-number flag as a positive integer, if it is given. */
export function parseLineNumber(flags: ParsedFlags, name: 'from' | 'to'): number | undefined {
  const value = readSingle(flags, name);
  if (value === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(value))
    throw new CommandError('invalid-args', `--${name} expects a line number, got "${value}"`);
  return Number(value);
}

/** Parses `--purpose` as one of the brief's purposes. */
export function parsePurpose(value: string): Purpose {
  const purpose = PURPOSES.find((candidate) => candidate === value);
  if (purpose === undefined) {
    throw new CommandError('invalid-args', `--purpose expects ${PURPOSES.join(' or ')}, got "${value}"`);
  }
  return purpose;
}

/** Parses `--depth` as one of the reading depths. */
export function parseReadingDepth(value: string): ReadingDepth {
  const depth = READING_DEPTHS.find((candidate) => candidate === value);
  if (depth === undefined) {
    throw new CommandError('invalid-args', `--depth expects ${READING_DEPTHS.join(' or ')}, got "${value}"`);
  }
  return depth;
}

/** Parses `--stage` as one of the brief's stage numbers. */
export function parseStage(value: string): StageNumber {
  const stage = STAGE_NUMBERS.find((candidate) => candidate === value);
  if (stage === undefined) {
    throw new CommandError('invalid-args', `--stage expects a stage from 0 to 6, got "${value}"`);
  }
  return stage;
}

/** Returns the value of a required flag, throwing `invalid-args` when it is absent or empty. */
export function readRequired(flags: ParsedFlags, name: FlagName): string {
  const value = readSingle(flags, name);
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
}

/** Returns the single value of a flag, or undefined when it is absent. */
export function readSingle(flags: ParsedFlags, name: FlagName): string | undefined {
  return flags.get(name)?.[0];
}

/** Reports whether a flag takes a value. */
export function takesValue(name: FlagName): boolean {
  return FLAG_SPECS.some((spec) => spec.name === name && spec.takesValue);
}
