import type { CommandContext } from '../cli.ts';
import { realExportDependencies } from '../export-tree.ts';

/** Builds a command context that runs real git and reads a fixed clock, unless the test replaces either. */
export function buildContext(root: string, overrides: Partial<Omit<CommandContext, 'root'>> = {}): CommandContext {
  return {
    root,
    tree: realExportDependencies,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}
