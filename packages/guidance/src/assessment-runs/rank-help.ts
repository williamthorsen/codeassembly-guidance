/**
 * The help text of the `rank` subcommand.
 */
import { WARNING_CODES } from './warning-codes.ts';

/** Returns the usage text that `rank --help` prints. */
export function buildRankHelp(): string {
  return [
    'assessment-runs rank: list the scopes of the clones on stdin by how far each is past due',
    '',
    'Usage:',
    "  thor-repo list --json | jq -r '.repos[].path' | assessment-runs rank --harness-dir <path> [--kind <kind>] [--json]",
    '',
    'Stdin: one clone path per line; a leading ~ is expanded and blank lines are skipped. The repository of each clone',
    'is read from its origin remote on GitHub.',
    '',
    'Options:',
    '  --harness-dir <path>   A harness directory whose skills/*/assessment-policy.json files declare the kinds',
    '  --kind <kind>          Rank only this kind',
    '  --json                 Print one JSON result in place of the table',
    '  -h, --help             Print this help',
    '',
    'Each scope is never-assessed or scored, and ranked, or set apart as pending (an open ticket schedules its run),',
    "gated (its last run's ticket is open), or missing (its path does not exist at HEAD). A recorded scope that git",
    'renames point to a directory holding more than half of its files is ranked under that directory from its record,',
    "shown as `(recorded at <path>)`. A signal's ratio is its value over its threshold, and a scope's score is its",
    'highest ratio; a score of 1 or more is due. Never-assessed scopes rank first. A policy whose inventory is',
    '`recorded` lists only the scopes that have a record. The watched-files signal counts the changed files inside the',
    "scope that its policy's include globs match.",
    'assessment_records.thresholds.<kind>.<signal> in ~/.agents/preferences.yaml overrides a threshold. Under --json,',
    "each entry contains skill, the skill that its kind's policy names, lastRun, its last run's time and cited ticket,",
    'and lastRecord, the ledger record of that run, or null when its probe does not read the ledger.',
    '',
    'Warning codes: each warning under --json contains a code. An unsafe code means that an entry which the warning',
    'concerns, by its repository, kind, and scope, may be pending or gated in fact. A field that an unsafe warning',
    'omits matches every value: a warning without a scope concerns every entry of its repository and kind, and one',
    'without a repository concerns every entry.',
    ...listWarningCodes(),
    '',
    'Exit codes: 0 on success, 1 on a refusal (such as no policy or no store), 2 on a usage error.',
    '',
  ].join('\n');
}

// region | Helpers

/** Lists each warning code with its effect and meaning, in columns. */
function listWarningCodes(): string[] {
  const codeWidth = Math.max(...WARNING_CODES.map(({ code }) => code.length)) + 2;
  const effectWidth = Math.max(...WARNING_CODES.map(({ effect }) => effect.length)) + 2;
  return WARNING_CODES.map(
    ({ code, effect, meaning }) => `  ${code.padEnd(codeWidth)}${effect.padEnd(effectWidth)}${meaning}`,
  );
}

// endregion | Helpers
