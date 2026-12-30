import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { makeScratchDir } from './make-scratch-dir.ts';

/**
 * Creates a scratch home whose `.agents/kb.yaml` registers the store at `storePath` under `name` and names it the
 * `default_kb`, and returns the home's path.
 */
export async function registerKbStore(input: { name: string; storePath: string }): Promise<string> {
  const home = makeScratchDir('kb-registry-home-');
  await mkdir(join(home, '.agents'), { recursive: true });
  await writeFile(
    join(home, '.agents', 'kb.yaml'),
    `default_kb: ${input.name}\nkbs:\n  ${input.name}:\n    path: ${input.storePath}\n`,
    'utf8',
  );
  return home;
}
