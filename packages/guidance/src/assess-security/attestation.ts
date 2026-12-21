/** The reviewer's attestation of the sensitive files read, resolved against the queue and formatted for the report. */
import { CommandError } from './command-error.ts';
import type { QueueFile } from './queue-schemas.ts';
import type { Dispositions } from './report-input-schemas.ts';
import type { Attestation, ResolvedDisposition } from './run-record-schemas.ts';

/** The reviewer's dispositions and sensitive-code attestations, resolved against the queue. */
export interface ResolvedReview {
  dispositions: ResolvedDisposition[];
  attestations: Attestation[];
}

/** One sensitive-code row of the report, with the files that the reviewer read and those not yet reviewed by a person. */
export interface SensitiveReportRow {
  id: string;
  path: string;
  filesRead: string[];
  filesNotRead: string[];
  reviewer: string;
}

/** Lists each sensitive-code row with the files that the reviewer read and those not yet reviewed. */
export function buildSensitive(
  queue: QueueFile,
  attestationOf: ReadonlyMap<string, Attestation>,
): SensitiveReportRow[] {
  const sensitive: SensitiveReportRow[] = [];
  for (const row of queue.rows) {
    const attestation = attestationOf.get(row.id);
    if (row.type !== 'sensitive-code' || attestation === undefined) continue;
    const read = new Set(attestation.filesRead);
    const filesNotRead = row.files.filter((file) => !read.has(file));
    sensitive.push({
      id: row.id,
      path: row.path,
      filesRead: attestation.filesRead,
      filesNotRead,
      reviewer: attestation.reviewer,
    });
  }
  return sensitive;
}

/** Formats the files of a row that the reviewer read: `all files ({n})` when none is unread, with the reviewer. */
export function formatFilesRead({ filesRead, filesNotRead, reviewer }: SensitiveReportRow): string {
  if (filesRead.length === 0) return '—';
  const files = filesNotRead.length === 0 ? `all files (${filesRead.length})` : filesRead.join(', ');
  return `${files}, by ${reviewer}`;
}

/** Resolves which files of each sensitive-code row the reviewer read, from the attestations and any earlier entries. */
export function resolveAttestations(
  queue: QueueFile,
  dispositions: Dispositions,
  entryOf: ReadonlyMap<string, Dispositions['items'][number]>,
): Attestation[] {
  const rows = queue.rows.filter((row) => row.type === 'sensitive-code');
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const sensitiveFiles = new Set(rows.flatMap(({ files }) => files));
  const read = new Set<string>();
  const entries = dispositions.read ?? [];
  for (const entry of entries) {
    const row = rowOf.get(entry);
    if (row !== undefined) for (const file of row.files) read.add(file);
    else if (sensitiveFiles.has(entry)) read.add(entry);
    else {
      throw new CommandError(
        'invalid-input',
        `dispositions.json: ${entry} in \`read\` names neither a sensitive-code row nor a file of one`,
      );
    }
  }
  for (const row of rows) {
    if (entryOf.get(row.id)?.disposition === 'confirmed') for (const file of row.files) read.add(file);
  }
  return rows.map((row) => ({
    row: row.id,
    files: row.files,
    filesRead: row.files.filter((file) => read.has(file)),
    reviewer: entryOf.get(row.id)?.reviewer ?? dispositions.reviewer,
  }));
}
