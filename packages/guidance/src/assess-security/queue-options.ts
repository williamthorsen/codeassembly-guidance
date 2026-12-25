/** Parses and checks the `queue` command's `--sensitive` and `--unread-reason` options. */

import { CommandError } from './command-error.ts';
import { isUnder } from './queue.ts';

/**
 * Refuses an unread reason in a run that does not queue unread files, a reason for a directory that is not an unread
 * group, and, in a run that queues them, a group without a reason.
 */
export function checkUnreadReasons(
  reasons: ReadonlyMap<string, string>,
  queuesUnread: boolean,
  groups: readonly string[],
): void {
  if (!queuesUnread && reasons.size > 0) {
    throw new CommandError('invalid-args', '--unread-reason applies to a rehearsal or a risk-based review only');
  }
  const unknown = reasons
    .keys()
    .filter((directory) => !groups.includes(directory))
    .toArray();
  if (unknown.length > 0) {
    throw new CommandError(
      'invalid-args',
      `--unread-reason names directories without unread files: ${unknown.join(', ')}`,
    );
  }
  const missing = queuesUnread ? groups.filter((directory) => !reasons.has(directory)) : [];
  if (missing.length > 0) {
    throw new CommandError('missing-unread-reasons', 'each group of unread files needs an --unread-reason', {
      directories: missing,
    });
  }
}

/** Normalizes each `--sensitive` path and refuses a duplicate and a path that covers no exported file. */
export function parseSensitive(values: readonly string[], files: readonly string[]): string[] {
  const paths = values.map((value) => (value === '.' ? value : value.replace(/\/+$/, '')));
  for (const [index, sensitivePath] of paths.entries()) {
    if (sensitivePath === '') throw new CommandError('invalid-args', '--sensitive may not be empty');
    if (paths.indexOf(sensitivePath) !== index) {
      throw new CommandError('invalid-args', `--sensitive names ${sensitivePath} twice`);
    }
    if (files.every((file) => !isUnder(file, sensitivePath))) {
      throw new CommandError('invalid-args', `--sensitive ${sensitivePath} covers no exported file`);
    }
  }
  return paths;
}

/** Parses each `--unread-reason directory=text`, refusing an empty side and a second reason for one directory. */
export function parseUnreadReasons(values: readonly string[]): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const value of values) {
    const separator = value.indexOf('=');
    const directory = separator === -1 ? '' : value.slice(0, separator);
    const reason = separator === -1 ? '' : value.slice(separator + 1).trim();
    if (directory === '' || reason === '' || reasons.has(directory)) {
      throw new CommandError(
        'invalid-args',
        `--unread-reason expects directory=text, once per directory, got "${value}"`,
      );
    }
    reasons.set(directory, reason);
  }
  return reasons;
}
