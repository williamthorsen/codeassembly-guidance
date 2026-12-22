/**
 * The stage-5 step that adds the reviewer's own findings to the queue: the command that numbers them, records them as
 * the reviewer's observations, and writes the round's refuter input.
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parseFindingNumber } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { findLastChainNumber } from './data-commands.ts';
import { type Refutation, RefutationSchema } from './input-schemas.ts';
import {
  type AddedFile,
  AddedFileSchema,
  type AdditionsFile,
  AdditionsFileSchema,
  MergedFileSchema,
} from './merge-schemas.ts';
import { readInput } from './read-input.ts';
import { appendRecords } from './records.ts';
import { buildRefuterInput } from './refuter-input.ts';
import { ADDED_FILE, ADDITIONS_DIR } from './run-files.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import type { RunRecord } from './run-record-schemas.ts';
import { ADDITIONS_BRIEF_VERSION } from './schemas.ts';
import { buildStatedItem } from './stated-items.ts';

/**
 * Adds the findings of the reviewer's file to `added.json` as one round, numbered after every item of the run and
 * every finding and observation of the chain, appends each as an observation by the reviewer, and writes the round's
 * refuter input. It is refused before brief 25, once the run has a report, before `queue`, and in a sealed run, and
 * nothing is written until every check passes.
 */
export function runAdd(
  runDir: string,
  options: { file: string; brief: string; now: Date },
): { ok: true } & Record<string, unknown> {
  const record = readRunRecord(runDir);
  if (record.briefVersion < ADDITIONS_BRIEF_VERSION) {
    throw new CommandError(
      'invalid-args',
      `the run follows brief ${record.briefVersion}; a reviewer adds findings from brief ${ADDITIONS_BRIEF_VERSION}`,
    );
  }
  if (record.report !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a report, which disposed of this queue');
  }
  if (record.queue === undefined) {
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  }
  const additions = readInput(options.file, AdditionsFileSchema);
  checkExported(additions, new Set(requireExport(record).files));
  const added = readAddedItems(runDir, record);
  const lastNumber = Math.max(
    findLastChainNumber(runDir, record),
    ...readMergedIds(runDir, record).map(parseFindingNumber),
    ...added.items.map(({ id }) => parseFindingNumber(id)),
  );
  const round = (record.additions?.rounds.length ?? 0) + 1;
  const briefDir = path.dirname(options.brief);
  const built = additions.findings.map(({ reason, ...stated }, position) =>
    buildStatedItem(
      stated,
      `M${String(lastNumber + position + 1).padStart(2, '0')}`,
      briefDir,
      { kind: 'added', reviewer: additions.reviewer, round, reason },
      "name the lens's entry under which the flaw falls",
    ),
  );
  appendRecords(
    runDir,
    built.map(({ observation }) => observation),
    options.now,
  );

  const number = String(round).padStart(2, '0');
  const files = {
    input: path.join(ADDITIONS_DIR, `round-${number}.json`),
    refuterInput: path.join(ADDITIONS_DIR, `refuter-input-${number}.json`),
    refutation: path.join(ADDITIONS_DIR, `refutation-${number}.json`),
  };
  const roundItems = built.map(({ item }) => item);
  mkdirSync(path.join(runDir, ADDITIONS_DIR), { recursive: true });
  copyFileSync(options.file, path.join(runDir, files.input));
  writeFileSync(
    path.join(runDir, files.refuterInput),
    `${JSON.stringify(buildRefuterInput({ items: roundItems }), null, 2)}\n`,
    'utf8',
  );
  const file: AddedFile = { items: [...added.items, ...roundItems] };
  writeFileSync(path.join(runDir, ADDED_FILE), `${JSON.stringify(file, null, 2)}\n`, 'utf8');
  const counts = { findings: roundItems.length };
  updateRunRecord(runDir, (current) => ({
    ...current,
    additions: {
      output: ADDED_FILE,
      rounds: [...(current.additions?.rounds ?? []), { round, ...files, counts }],
    },
  }));
  return { ok: true, output: ADDED_FILE, round, items: roundItems.map(({ id }) => id), ...files, counts };
}

/** Returns the items that the reviewer added in the run's earlier rounds; none before the first round. */
export function readAddedItems(runDir: string, record: RunRecord): AddedFile {
  if (record.additions === undefined) return { items: [] };
  const file = path.join(runDir, record.additions.output);
  if (!existsSync(file)) {
    throw new CommandError('invalid-input', `${file} does not exist; the run record names it as the added findings`);
  }
  return readInput(file, AddedFileSchema);
}

/**
 * Returns every added item and each round's refutation of its items, refusing a round whose refutation does not exist,
 * or none before the first round.
 */
export function readAdditions(
  runDir: string,
  record: RunRecord,
): { items: AddedFile['items']; refutation: Refutation } {
  const { items } = readAddedItems(runDir, record);
  const refutations = (record.additions?.rounds ?? []).flatMap(({ refutation }) => {
    const file = path.join(runDir, refutation);
    if (!existsSync(file)) {
      throw new CommandError('missing-refutation', `${file} does not exist; the refuter writes it for its round`);
    }
    return readInput(file, RefutationSchema).items;
  });
  return { items, refutation: { items: refutations } };
}

// region | Helpers

/** Refuses a finding at a location outside the export, as `invalid-input`. */
function checkExported(additions: AdditionsFile, exportedFiles: ReadonlySet<string>): void {
  for (const finding of additions.findings) {
    const positions = finding.locations ?? [finding];
    for (const { file } of positions) {
      if (!exportedFiles.has(file)) {
        throw new CommandError('invalid-input', `${finding.label} is at ${file}, which is not in the export`);
      }
    }
  }
}

/** Returns the IDs of the run's merged items, carried ones included. */
function readMergedIds(runDir: string, record: RunRecord): string[] {
  if (record.merge === undefined) {
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  }
  return readInput(path.join(runDir, record.merge.output), MergedFileSchema).items.map(({ id }) => id);
}

// endregion | Helpers
