import type { CommandContext } from '../cli.ts';
import { realExportDependencies } from '../export-tree.ts';
import { realRunFiles } from '../run-location.ts';

/**
 * Builds a command context that runs real git, finds no other tool and no browser, and reads a fixed clock, unless the
 * test replaces them.
 */
export function buildContext(root: string, overrides: Partial<Omit<CommandContext, 'root'>> = {}): CommandContext {
  return {
    root,
    home: '/nowhere-home',
    tmpdir: '/nowhere-tmp',
    scan: {
      git: (args, root) => realExportDependencies.git(args, root),
      which: () => {},
      runTool: (invocation) => ({ spawnError: `${invocation.command} must not run` }),
    },
    browser: { chromePath: undefined, exists: () => false },
    tree: realExportDependencies,
    files: realRunFiles,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}
