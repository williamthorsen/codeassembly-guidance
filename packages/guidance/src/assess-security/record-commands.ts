/** The commands that append a run's records, seal the run, and print each finding's status across the chain. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { readChain, readChainStatus } from './chain-status.ts';
import type { CommandContext, CommandResult } from './cli.ts';
import { CommandError } from './command-error.ts';
import { type ParsedFlags, readRequired } from './flags.ts';
import { type QueueFile, QueueFileSchema } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { appendRecord, appendRecords } from './records.ts';
import { RecordInputSchema } from './records-schemas.ts';
import { sealRun } from './records-seal.ts';
import { resolveDispositions } from './report-dispositions.ts';
import { DispositionsSchema, type FindingTexts, FindingTextsSchema } from './report-input-schemas.ts';
import { planAcceptances, planFollowUps, planRulings, planTexts } from './rulings.ts';
import { DISPOSITIONS_FILE, FINDING_TEXTS_FILE } from './run-files.ts';
import { readRunRecord } from './run-record.ts';
import { ADDITIONS_BRIEF_VERSION, CLIENT_RECORDS_BRIEF_VERSION, FINDING_TEXT_BRIEF_VERSION } from './schemas.ts';

/**
 * Validates the record in `--file` and appends it to the run's `records.jsonl`, resolving a run record's predecessor
 * against the working directory.
 */
export function runRecord(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const input = readInput(path.resolve(context.root, readRequired(flags, 'file')), RecordInputSchema);
  const resolved =
    input.type === 'run' && input.predecessor !== null
      ? { ...input, predecessor: path.resolve(context.root, input.predecessor) }
      : input;
  const record = appendRecord(runDir, resolved, context.now());
  return record.type === 'run' ? { ok: true, id: record.id, runId: record.runId } : { ok: true, id: record.id };
}

/**
 * Appends the acceptance that each `acceptances` entry states, the observation ruling that each finding row's
 * disposition states, the follow-up that each follow-up row's outcome states, and the finding text that each entry of
 * `finding-texts.json` states when the file exists, all of them or none, superseding a record in force that differs,
 * and prints the appended record IDs and the count of records already in force as stated. It refuses a queue whose
 * added finding rows lack a challenge, and, in a run begun under the brief that requires one, a text without a
 * weakness.
 */
export function runRule(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const record = readRunRecord(runDir);
  if (record.queue === undefined) {
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  }
  const queue = readInput(path.join(runDir, record.queue.output), QueueFileSchema);
  if (record.briefVersion >= ADDITIONS_BRIEF_VERSION) checkAddedChallenges(queue);
  const dispositions = readInput(path.join(runDir, DISPOSITIONS_FILE), DispositionsSchema);
  const { dispositions: resolved } = resolveDispositions(queue, dispositions);
  const head = readChain(runDir).at(-1);
  if (head === undefined) throw new CommandError('missing-records', 'the chain does not contain a run');
  const rulings = planRulings(resolved, head.index);
  const followUps = planFollowUps(queue, dispositions, head.index);
  const acceptances = planAcceptances(dispositions, head.index);
  const textsFile = path.join(runDir, FINDING_TEXTS_FILE);
  const textsInput = existsSync(textsFile) ? readInput(textsFile, FindingTextsSchema) : undefined;
  if (textsInput !== undefined && record.briefVersion >= CLIENT_RECORDS_BRIEF_VERSION) checkWeaknesses(textsInput);
  const texts = textsInput === undefined ? { texts: [], unchanged: 0 } : planTexts(textsInput, queue, head.index);
  const inputs = [...acceptances.acceptances, ...rulings.rulings, ...followUps.followUps, ...texts.texts];
  const appended = appendRecords(runDir, inputs, context.now());
  const unchanged = acceptances.unchanged + rulings.unchanged + followUps.unchanged + texts.unchanged;
  return { ok: true, appended: appended.map(({ id }) => id), unchanged };
}

/**
 * Seals the run, requiring a finding text for each reported finding in a run begun under the brief that introduced
 * them, and prints the findings that the seal minted.
 */
export function runSeal(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const requireTexts = readRunRecord(runDir).briefVersion >= FINDING_TEXT_BRIEF_VERSION;
  const seal = sealRun(runDir, context.now(), { requireTexts });
  return { ok: true, id: seal.id, minted: seal.minted.map(({ finding, observation }) => ({ finding, observation })) };
}

/** Prints each finding's status across the chain whose head is the run. */
export function runStatus(flags: ParsedFlags, context: CommandContext): CommandResult {
  return { ok: true, ...readChainStatus(path.resolve(context.root, readRequired(flags, 'run-dir'))) };
}

// region | Helpers

/** Refuses a queue in which an added finding row has no challenge, naming the rows. */
function checkAddedChallenges(queue: QueueFile): void {
  const rows = queue.rows
    .filter((row) => row.type === 'finding' && row.item.added !== undefined && row.challenge === null)
    .map(({ id }) => id);
  if (rows.length > 0) {
    throw new CommandError(
      'missing-challenge',
      `added finding rows without a challenge: ${rows.join(', ')}; run \`challenge-input\`, its challengers, and \`queue\``,
      { rows },
    );
  }
}

/** Refuses finding texts of which an entry lacks a weakness, naming the rows. */
function checkWeaknesses(file: FindingTexts): void {
  const rows = file.texts.filter(({ weakness }) => weakness === undefined).map(({ row }) => row);
  if (rows.length > 0) {
    throw new CommandError('invalid-input', `finding-texts.json: texts without a weakness: ${rows.join(', ')}`);
  }
}

// endregion | Helpers
