/** The helper's help: the command list, and each command's purpose, usage, flags, and example. */
import { COMMAND_SPECS, type CommandFlag, type CommandSpec, isCommandName } from './command-specs.ts';
import { FLAG_HELP, isRepeatable, takesValue } from './flags.ts';

const BIN = 'assess-security.mjs';

const HELP_LABEL = '-h, --help';

/**
 * Returns the help that `argv` requests, or undefined when it requests none or names an unknown command. A token that
 * is exactly `--help` or `-h` requests help, whatever the other arguments are.
 */
export function resolveHelp(argv: readonly string[]): string | undefined {
  if (!argv.some(isHelpToken)) return undefined;
  const [command] = argv;
  if (command === undefined || isHelpToken(command)) return renderTopLevelHelp();
  return isCommandName(command) ? renderCommandHelp(command, COMMAND_SPECS[command]) : undefined;
}

// region | Helpers

/** Formats a flag as the usage synopsis shows it, such as `--scope <path>`. */
function formatFlag(flag: CommandFlag): string {
  const placeholder = FLAG_HELP[flag.name].placeholder;
  return takesValue(flag.name) && placeholder !== undefined ? `--${flag.name} ${placeholder}` : `--${flag.name}`;
}

/** Reports whether a token requests help. */
function isHelpToken(token: string): boolean {
  return token === '--help' || token === '-h';
}

/** Lays out labels and their descriptions in two aligned columns, indented two spaces. */
function renderColumns(rows: ReadonlyArray<readonly [string, string]>): string[] {
  const width = Math.max(...rows.map(([label]) => label.length));
  return rows.map(([label, description]) => `  ${label.padEnd(width)}  ${description}`);
}

/** Renders one command's purpose, usage synopsis, flags, and example. */
function renderCommandHelp(name: string, spec: CommandSpec): string {
  const synopsis = spec.flags.map((flag) => {
    const repeated = isRepeatable(flag.name) ? '...' : '';
    return flag.required === true ? `${formatFlag(flag)}${repeated}` : `[${formatFlag(flag)}]${repeated}`;
  });
  const options = spec.flags.map((flag): readonly [string, string] => [
    formatFlag(flag),
    flag.description ?? FLAG_HELP[flag.name].description,
  ]);
  return [
    `${BIN} ${name}: ${spec.purpose}`,
    '',
    'Usage:',
    `  ${[BIN, name, ...synopsis].join(' ')}`,
    '',
    'Options:',
    ...renderColumns([...options, [HELP_LABEL, 'Print this help']]),
    '',
    'Example:',
    `  ${spec.example}`,
    '',
  ].join('\n');
}

/** Renders the helper's purpose and its commands. */
function renderTopLevelHelp(): string {
  const commands = Object.entries(COMMAND_SPECS).map(([name, spec]): readonly [string, string] => [name, spec.purpose]);
  return [
    `${BIN}: run the mechanical steps of a security review; every command prints one JSON result`,
    '',
    'Usage:',
    `  ${BIN} <command> [flags]`,
    '',
    'Commands:',
    ...renderColumns(commands),
    '',
    `Run \`${BIN} <command> --help\` for a command's flags and an example.`,
    '',
  ].join('\n');
}

// endregion | Helpers
