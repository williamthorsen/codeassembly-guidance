import type { HarnessAdapter } from './adapter.ts';
import { ClaudeCodeAdapter } from './claude-code.ts';

/** The adapters that `--adapter` selects, by name. */
export const ADAPTERS: Readonly<Record<string, () => HarnessAdapter>> = {
  'claude-code': () => new ClaudeCodeAdapter(),
};

/** The adapter that a run uses when `--adapter` is absent. */
export const DEFAULT_ADAPTER = 'claude-code';
