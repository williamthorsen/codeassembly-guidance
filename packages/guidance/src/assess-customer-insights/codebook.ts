/** Reads a support source's codebook and checks each theme's feature area against the run's feature areas. */
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { type Codebook, CodebookSchema } from './coding-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { getCodingDir, readInputs, readJsonFile } from './run-files.ts';

/** Checks the codebook of a support source, reporting its path, its version, and its count of themes. */
export function checkCodebook(input: { runDir: string; source: string }): {
  path: string;
  version: number;
  themes: number;
} {
  requireConversationSource(input.runDir, input.source, 'check-codebook');
  const codebook = readCodebook(input.runDir, input.source);
  return {
    path: getCodebookPath(input.runDir, input.source),
    version: codebook.version,
    themes: codebook.themes.length,
  };
}

/**
 * Returns `coding/codebook.json` of a source, refusing with `unknown-area` a theme whose area is not null and not
 * an ID of the feature areas of `inputs.md`.
 */
export function readCodebook(runDir: string, source: string): Codebook {
  const codebook = readJsonFile(getCodebookPath(runDir, source), CodebookSchema, 'missing-codebook');
  const areas = new Set(readInputs(runDir).featureAreas.map((area) => area.id));
  for (const theme of codebook.themes) {
    if (theme.area !== null && !areas.has(theme.area)) {
      throw new CommandError('unknown-area', `${theme.id}: the area ${theme.area} is not a feature area of inputs.md`);
    }
  }
  return codebook;
}

// region | Helpers

/** Returns the path of a source's codebook. */
function getCodebookPath(runDir: string, source: string): string {
  return path.join(getCodingDir(runDir, source), 'codebook.json');
}

// endregion | Helpers
