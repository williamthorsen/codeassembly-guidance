/** The stage 5 reading guide: the agents' batches of sensitive files, and the check that a guide covers its batch. */
import { z } from 'zod';

import { CommandError } from './command-error.ts';
import { type ReadingGuide, ReadingGuideSchema } from './input-schemas.ts';
import { listSensitiveFiles } from './queue-view.ts';
import { readInput } from './read-input.ts';
import { MergedItemSchema, type QueueRow } from './schemas.ts';

/**
 * One reading-guide agent's input, `reading-guides/batch-{nn}.json` in the run directory: each sensitive file of its
 * batch with its line count and the items located in it, and every merged finding's location and flaw.
 */
export const ReadingGuideInputSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      file: z.string().min(1),
      lines: z.number().int().nonnegative(),
      items: z.array(z.string().min(1)),
    }),
  ),
  findings: z.array(MergedItemSchema.pick({ id: true, file: true, startLine: true, endLine: true, flaw: true })),
});

export type ReadingGuideInput = z.infer<typeof ReadingGuideInputSchema>;

/** The most lines that one reading-guide agent receives, as stage 3 caps a lens batch; a longer file is alone. */
export const READING_GUIDE_BATCH_LINES = 3000;

/**
 * Splits the sensitive files, in path order, into batches of at most `READING_GUIDE_BATCH_LINES` lines, each file with
 * its line count and the items located in it, and each batch with every merged finding's location and flaw.
 */
export function buildReadingGuideBatches(
  rows: readonly QueueRow[],
  files: readonly string[],
  countLines: (file: string) => number,
): ReadingGuideInput[] {
  const findings = rows
    .flatMap((row) => (row.type === 'finding' ? [row.item] : []))
    .map(({ id, file, startLine, endLine, flaw }) => ({ id, file, startLine, endLine, flaw }));
  const batches: ReadingGuideInput[] = [];
  let current: ReadingGuideInput['files'] = [];
  let total = 0;
  for (const file of files.toSorted()) {
    const lines = countLines(file);
    if (current.length > 0 && total + lines > READING_GUIDE_BATCH_LINES) {
      batches.push({ files: current, findings });
      current = [];
      total = 0;
    }
    current.push({ file, lines, items: findings.filter((finding) => finding.file === file).map(({ id }) => id) });
    total += lines;
  }
  if (current.length > 0) batches.push({ files: current, findings });
  return batches;
}

/**
 * Refuses guides that do not name each of `files` exactly once, naming each missing, extra, and repeated file.
 */
export function checkGuideCoverage(
  guides: readonly { file: string }[],
  files: readonly string[],
  source: string,
): void {
  const expected = new Set(files);
  const seen = new Set<string>();
  const duplicate: string[] = [];
  const extra: string[] = [];
  for (const { file } of guides) {
    if (seen.has(file)) duplicate.push(file);
    else if (!expected.has(file)) extra.push(file);
    seen.add(file);
  }
  const missing = files.filter((file) => !seen.has(file));
  const problems = [
    ...(missing.length > 0 ? [`does not cover ${missing.join(', ')}`] : []),
    ...(extra.length > 0 ? [`names files outside its batch: ${extra.join(', ')}`] : []),
    ...(duplicate.length > 0 ? [`names more than once: ${duplicate.join(', ')}`] : []),
  ];
  if (problems.length > 0) throw new CommandError('invalid-input', `${source} ${problems.join('; ')}`);
}

/**
 * Refuses a guide that does not cover its batch's files exactly once, a line range past its file's last line, and a
 * relying finding that is not among the batch's findings or is located in the guided file.
 */
export function checkReadingGuide(guide: ReadingGuide, input: ReadingGuideInput, source: string): void {
  checkGuideCoverage(
    guide.files,
    input.files.map(({ file }) => file),
    source,
  );
  const linesOf = new Map(input.files.map(({ file, lines }) => [file, lines]));
  const fileOf = new Map(input.findings.map(({ id, file }) => [id, file]));
  const problems: string[] = [];
  for (const { file, decisions, reliedOnBy } of guide.files) {
    const lines = linesOf.get(file) ?? 0;
    for (const { startLine, endLine } of [...decisions, ...reliedOnBy]) {
      if (endLine > lines) problems.push(`${file}:${startLine}-${endLine} ends past line ${lines}`);
    }
    for (const { items } of reliedOnBy) {
      for (const item of items) {
        const located = fileOf.get(item);
        if (located === undefined) problems.push(`${file} names ${item}, which is not one of the batch's findings`);
        else if (located === file) problems.push(`${file} names ${item}, which is located in the same file`);
      }
    }
  }
  if (problems.length > 0) throw new CommandError('invalid-input', `${source}: ${problems.join('; ')}`);
}

/** Lists each file of the sensitive-code rows once, without the files that coverage excludes, such as binaries. */
export function listGuidedFiles(rows: readonly QueueRow[], excluded: readonly string[]): string[] {
  const outside = new Set(excluded);
  return listSensitiveFiles(rows)
    .map(({ file }) => file)
    .filter((file) => !outside.has(file));
}

/** Validates the reading guide `file` and refuses one that does not fit the agent's input `batch`. */
export function validateReadingGuide(file: string, batch: string): void {
  checkReadingGuide(readInput(file, ReadingGuideSchema), readInput(batch, ReadingGuideInputSchema), file);
}
