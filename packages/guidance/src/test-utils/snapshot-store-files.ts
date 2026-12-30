import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

/** Reads every file under `root`, keyed by its path relative to `root`, so that a test can compare a store's state. */
export async function snapshotStoreFiles(root: string): Promise<Map<string, string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  files.sort();
  const snapshot = new Map<string, string>();
  for (const path of files) {
    snapshot.set(relative(root, path), await readFile(path, 'utf8'));
  }
  return snapshot;
}
