import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';

/** Writes a user-global `kb.yaml` registering each named KB in a fresh home directory, and returns that directory. */
export async function writeRegistry(kbs: Record<string, { path: string; readonly?: boolean }>): Promise<string> {
  const homeDir = makeScratchDir('kb-add-registry-');
  await mkdir(join(homeDir, '.agents'), { recursive: true });
  const entries = Object.entries(kbs).map(
    ([name, kb]) => `  ${name}:\n    path: ${kb.path}\n${kb.readonly === true ? '    readonly: true\n' : ''}`,
  );
  await writeFile(join(homeDir, '.agents', 'kb.yaml'), `kbs:\n${entries.join('')}`, 'utf8');
  return homeDir;
}
