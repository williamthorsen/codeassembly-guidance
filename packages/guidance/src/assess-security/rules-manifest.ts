import { readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

/** The file that records where a staged semgrep ruleset came from. */
export const RULES_MANIFEST = 'manifest.json';

/** The standing ruleset's directory under the user's home. */
export const DEFAULT_RULES_DIR_SEGMENTS = ['.codeassembly', 'assess-security', 'semgrep-rules'] as const;

export const RulesManifestSchema = z.object({
  source: z.string(),
  commit: z.string(),
  rules: z.number().int().nonnegative(),
  stagedAt: z.string(),
});

export type RulesManifest = z.infer<typeof RulesManifestSchema>;

/** Returns the manifest of the ruleset staged in `rulesDir`, or undefined when it is absent or unreadable. */
export function readRulesManifest(rulesDir: string): RulesManifest | undefined {
  try {
    const parsed = RulesManifestSchema.safeParse(JSON.parse(readFileSync(path.join(rulesDir, RULES_MANIFEST), 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
