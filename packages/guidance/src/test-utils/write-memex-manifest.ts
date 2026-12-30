import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { stringify } from 'yaml';

/**
 * Writes a `store.yaml` at `storePath`, which makes `kb` read the store in the memex layout. Writes `manifest` verbatim
 * when it is a string, so that a test can supply a malformed file, and otherwise serializes it.
 */
export async function writeMemexManifest(storePath: string, manifest: string | Record<string, unknown>): Promise<void> {
  const text =
    typeof manifest === 'string' ? manifest : stringify({ 'spec-version': 1, id: 'fixture-kb', ...manifest });
  await writeFile(join(storePath, 'store.yaml'), text, 'utf8');
}
