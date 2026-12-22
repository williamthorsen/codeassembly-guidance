/** Reads the JSON objects of a conversation export: a directory of `.json` and `.jsonl` files. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';

/**
 * Returns the path of each `.json` and `.jsonl` file under the export directory, in path order, without descending into
 * a directory named `attachments`.
 */
export function listExportFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === ATTACHMENTS_DIR ? [] : listExportFiles(absolute);
      return entry.isFile() && EXPORT_EXTENSIONS.has(path.extname(entry.name)) ? absolute : [];
    });
}

/**
 * Returns the objects of one export file: the object of a `.json` file, each element of a `.json` array, or the
 * object on each non-empty line of a `.jsonl` file. A file that does not parse is `export-unreadable`.
 */
export function readExportFile(file: string): unknown[] {
  const content = readFileSync(file, 'utf8');
  try {
    if (path.extname(file) === '.jsonl') {
      return content
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line): unknown => JSON.parse(line));
    }
    const parsed: unknown = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    throw new CommandError('export-unreadable', `${file} is not valid JSON or JSON Lines`);
  }
}

// region | Helpers

/** The directory in which Intercom's export writes the files attached to conversations, which the run does not read. */
const ATTACHMENTS_DIR = 'attachments';

const EXPORT_EXTENSIONS: ReadonlySet<string> = new Set(['.json', '.jsonl']);

// endregion | Helpers
