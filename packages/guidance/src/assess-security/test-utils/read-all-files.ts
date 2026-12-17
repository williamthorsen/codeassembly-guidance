import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Lists the text of every file under `directory`. */
export function readAllFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));
}
