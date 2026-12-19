import path from 'node:path';

/** A terminal's agent integration: the variables that it exports, and the shim directories that it puts on `PATH`. */
export interface TerminalIntegration {
  name: string;
  variablePrefix: string;
  isShimDir: (entry: string) => boolean;
}

/**
 * The integrations that a trial's agent must not inherit. Each one either wraps the agent binary or turns on hooks
 * that call the terminal's own CLI, which a trial reports as a program that is neither stubbed nor allowlisted.
 */
export const TERMINAL_INTEGRATIONS: ReadonlyArray<TerminalIntegration> = [
  {
    name: 'cmux',
    variablePrefix: 'CMUX_',
    isShimDir: (entry) => entry.split(path.sep).includes('cmux-cli-shims'),
  },
];

/** Returns a copy of an environment without each listed integration's variables and `PATH` shim directories. */
export function withoutTerminalIntegrations(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (TERMINAL_INTEGRATIONS.some((integration) => name.startsWith(integration.variablePrefix))) continue;
    cleaned[name] = value;
  }
  const searchPath = env['PATH'];
  if (searchPath !== undefined) {
    cleaned['PATH'] = searchPath
      .split(path.delimiter)
      .filter((entry) => TERMINAL_INTEGRATIONS.every((integration) => !integration.isShimDir(entry)))
      .join(path.delimiter);
  }
  return cleaned;
}
