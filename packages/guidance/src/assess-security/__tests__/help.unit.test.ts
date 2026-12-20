import { describe, expect, it } from 'vitest';

import { COMMAND_SPECS, type CommandSpec } from '../command-specs.ts';
import { FLAG_HELP, type FlagName, parseFlags, takesValue } from '../flags.ts';
import { resolveHelp } from '../help.ts';

const COMMANDS: ReadonlyArray<readonly [string, CommandSpec]> = Object.entries(COMMAND_SPECS);

describe(resolveHelp, () => {
  it('returns undefined when argv does not request help', () => {
    expect(resolveHelp(['clock', '--run-dir', 'r'])).toBeUndefined();
    expect(resolveHelp([])).toBeUndefined();
  });

  it.each([[['--help']], [['-h']], [['--help', 'clock']]])('lists every command for %j', (argv) => {
    const help = resolveHelp(argv);

    for (const [name] of COMMANDS) expect(help).toContain(`  ${name} `);
    expect(help).toContain(COMMAND_SPECS.clock.purpose);
    expect(help).toContain('assess-security.mjs <command> --help');
  });

  it.each(COMMANDS)('prints the help of %s with each of its flags and its example', (name, spec) => {
    for (const token of ['--help', '-h']) {
      const help = resolveHelp([name, token]);

      expect(help).toContain(spec.purpose);
      expect(help).toContain(`Usage:\n  assess-security.mjs ${name}`);
      for (const flag of spec.flags) expect(help).toContain(`--${flag.name}`);
      expect(help).toContain(spec.example);
    }
  });

  it('prints a command help even when its required flags are missing or another flag is invalid', () => {
    expect(resolveHelp(['journal', '--nope', '--help'])).toContain('assess-security.mjs journal:');
  });

  it('marks optional flags with brackets and repeatable ones with an ellipsis', () => {
    expect(resolveHelp(['journal', '--help'])).toContain(
      'assess-security.mjs journal --run-dir <dir> --type <type> --note <text> [--subject <ref>]...',
    );
  });

  it('returns undefined for an unknown command, which the command run reports', () => {
    expect(resolveHelp(['nope', '--help'])).toBeUndefined();
  });

  it('does not treat an inline flag value as a request for help', () => {
    expect(resolveHelp(['journal', '--note=--help'])).toBeUndefined();
  });
});

describe('COMMAND_SPECS', () => {
  it.each(COMMANDS)('gives %s an example that passes only its flags and every required one', (name, spec) => {
    const [bin, command, ...rest] = splitExample(spec.example);

    expect([bin, command]).toEqual(['assess-security.mjs', name]);
    const flags = parseFlags(rest, { name, flags: spec.flags.map((flag) => flag.name) });
    for (const flag of spec.flags) {
      if (flag.required === true) expect(flags.has(flag.name)).toBe(true);
    }
  });
});

describe('FLAG_HELP', () => {
  it.each(Object.keys(FLAG_HELP).filter(isFlagName))(
    'gives --%s a placeholder exactly when it takes a value',
    (name) => {
      expect(FLAG_HELP[name].placeholder !== undefined).toBe(takesValue(name));
    },
  );
});

// region | Helpers

/** Reports whether a key of `FLAG_HELP` is a flag name, which narrows `Object.keys`. */
function isFlagName(value: string): value is FlagName {
  return Object.hasOwn(FLAG_HELP, value);
}

/** Splits an example invocation into its arguments as a shell would, for single-quoted values. */
function splitExample(example: string): string[] {
  return example
    .matchAll(/'([^']*)'|(\S+)/g)
    .map((match) => match[1] ?? match[2] ?? '')
    .toArray();
}

// endregion | Helpers
