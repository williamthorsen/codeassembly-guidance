import type { CommandContext } from '../cli.ts';

/** Builds a command context whose clock reads a fixed time, unless the test replaces it. */
export function buildContext(root: string, overrides: Partial<Omit<CommandContext, 'root'>> = {}): CommandContext {
  return {
    root,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}
