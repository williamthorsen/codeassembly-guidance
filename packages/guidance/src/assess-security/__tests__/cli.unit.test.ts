import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { buildContext } from '../test-utils/build-context.ts';

describe('runCli', () => {
  it.each([
    ['an unknown command', ['nope']],
    ['a missing command', []],
    ['an unknown flag', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'start', '--nope']],
    ['a positional argument', ['clock', 'extra', '--run-dir', 'r', '--stage', '1', '--event', 'start']],
    ['a repeated single-value flag', ['clock', '--run-dir', 'r', '--run-dir', 's', '--stage', '1', '--event', 'end']],
    ['clock without --run-dir', ['clock', '--stage', '1', '--event', 'start']],
    ['clock with a stage outside 0 to 6', ['clock', '--run-dir', 'r', '--stage', '7', '--event', 'start']],
    ['clock with an unknown event', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'pause']],
  ])('reports invalid-args for %s', (_label, argv) => {
    expect(runCli(argv, buildContext('/nowhere'))).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});
