import { readFileSync } from 'node:fs';
import path from 'node:path';

import { MergedFileSchema } from '../merge-schemas.ts';
import { QueueFileSchema } from '../queue-schemas.ts';

/** Reads and validates the run directory's `merged.json`. */
export function readMerged(runDir: string): ReturnType<typeof MergedFileSchema.parse> {
  return MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8')));
}

/** Reads and validates the run directory's `queue.json`. */
export function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

/** Reads the rendered report from the run directory. */
export function readReport(runDir: string): string {
  return readFileSync(path.join(runDir, 'report.md'), 'utf8');
}
