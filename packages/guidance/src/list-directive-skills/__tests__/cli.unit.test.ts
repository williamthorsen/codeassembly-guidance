import { describe, expect, it } from 'vitest';

import { runCommand } from '../cli.ts';

describe(runCommand, () => {
  it.each([['--help'], ['-h']])('returns the help for %s, even beside an unknown flag', (flag) => {
    expect(runCommand(['--unknown', flag])).toContain('usage: list-directive-skills --harness-dir <path>');
  });

  it.each([
    ['a missing --harness-dir', [], '--harness-dir is required'],
    ['a repeated --harness-dir', ['--harness-dir', 'a', '--harness-dir', 'b'], 'may be given only once'],
    ['a positional argument', ['--harness-dir', 'a', 'extra'], 'unexpected argument: extra'],
    ['an unknown flag', ['--scope', 'home'], 'unknown flag: --scope'],
  ])('rejects %s as a usage error', (_label, argv, message) => {
    expect(() => runCommand(argv)).toThrow(
      expect.objectContaining({ name: 'UsageError', message: expect.stringContaining(message) }),
    );
  });
});
