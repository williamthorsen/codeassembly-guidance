/** The check that the output of a batched stage 5 agent names each entry of its batch exactly once. */
import { CommandError } from './command-error.ts';

/**
 * Refuses `names` that do not name each of `expected` exactly once, naming each missing, extra, and repeated entry,
 * with `noun` naming the kind of entry in the message and `source` the output that is checked.
 */
export function checkBatchCoverage(
  names: readonly string[],
  expected: readonly string[],
  noun: string,
  source: string,
): void {
  const wanted = new Set(expected);
  const seen = new Set<string>();
  const duplicate: string[] = [];
  const extra: string[] = [];
  for (const name of names) {
    if (seen.has(name)) duplicate.push(name);
    else if (!wanted.has(name)) extra.push(name);
    seen.add(name);
  }
  const missing = expected.filter((name) => !seen.has(name));
  const problems = [
    ...(missing.length > 0 ? [`does not cover ${missing.join(', ')}`] : []),
    ...(extra.length > 0 ? [`names ${noun} outside its batch: ${extra.join(', ')}`] : []),
    ...(duplicate.length > 0 ? [`names more than once: ${duplicate.join(', ')}`] : []),
  ];
  if (problems.length > 0) throw new CommandError('invalid-input', `${source} ${problems.join('; ')}`);
}
