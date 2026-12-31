import { isRecord } from '../lib/type-guards.ts';

/** The exit code and output of one command run. */
export interface CommandResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

/** Runs `twg` with the given arguments, without a shell. */
export type RunTwg = (args: readonly string[]) => Promise<CommandResult>;

/** A failed `twg` call: its exit code, TWG's error code when it reported one, its message, and TWG's remedy command. */
export interface TwgFailure {
  code: string | null;
  exitCode: number;
  message: string;
  ok: false;
  remediation: string | null;
}

/** A successful `twg` call's `data`, and its top-level `pageInfo` when the command pages. */
export interface TwgSuccess {
  data: unknown;
  ok: true;
  pageInfo: unknown;
}

/** What one `twg` call reported. */
export type TwgEnvelope = TwgFailure | TwgSuccess;

/**
 * Returns a runner that appends `--site` when `site` is given, and the flags that make `twg` print one JSON envelope,
 * after the subcommand's own arguments.
 */
export function bindTwg(run: RunTwg, site: string | undefined): RunTwg {
  return (args) => run(buildTwgArgs(args, site));
}

/** Appends `--site {site}` when a site is given, then `-o json --output-summary none`, to a subcommand's arguments. */
export function buildTwgArgs(args: readonly string[], site: string | undefined): string[] {
  return [...args, ...(site === undefined ? [] : ['--site', site]), '-o', 'json', '--output-summary', 'none'];
}

/** States which `twg` call failed and why, with TWG's remedy command when it gave one. */
export function describeTwgFailure(call: string, failure: TwgFailure): string {
  const remedy = failure.remediation === null ? '' : ` Run \`${failure.remediation}\`.`;
  return `twg ${call} failed (exit ${failure.exitCode}): ${failure.message}${remedy}`;
}

/**
 * Reads one `twg` call's JSON envelope. A call succeeds when it exits 0 and prints JSON without `ok: false`; a success
 * envelope does not contain `ok`. A failure's message is TWG's `error.summary`, else `error.message`, else stderr.
 */
export function parseEnvelope(result: CommandResult): TwgEnvelope {
  const parsed = parseJson(result.stdout);
  const error = isRecord(parsed) ? parsed['error'] : undefined;
  if (result.exitCode === 0 && isRecord(parsed) && parsed['ok'] !== false) {
    return { data: parsed['data'], ok: true, pageInfo: parsed['pageInfo'] };
  }

  const remediation = isRecord(error) && isRecord(error['remediation']) ? error['remediation']['command'] : undefined;
  return {
    code: isRecord(error) ? readString(error['code']) : null,
    exitCode: result.exitCode,
    message:
      (isRecord(error) ? (readString(error['summary']) ?? readString(error['message'])) : null) ??
      (result.stderr.trim() || (parsed === undefined ? 'could not read the output as JSON' : 'reported a failure')),
    ok: false,
    remediation: readString(remediation),
  };
}

// region | Helpers

/** Parses `text` as JSON, returning undefined when it is not valid JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Returns `value` when it is a non-empty string, else null. */
function readString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

// endregion | Helpers
