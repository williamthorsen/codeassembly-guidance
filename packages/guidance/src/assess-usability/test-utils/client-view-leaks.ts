import type { Report } from '../schema.ts';

/** Returns every object key at any depth of a value. */
export function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectKeys);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...collectKeys(child)]);
}

/** The keys of the report that the client view omits, at any depth. */
export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  'commit',
  'disposition',
  'evidence',
  'evidenceRoot',
  'files',
  'ideas',
  'lenses',
  'pullRequest',
  'records',
  'repository',
  'sources',
  'ticket',
]);

/** Returns the report's values that only the developer reads: source ids, evidence paths, tickets, PRs, and files. */
export function internalValuesOf(report: Report): string[] {
  const values = [
    ...report.findings.flatMap((finding) => [...finding.sources, ...finding.evidence]),
    report.subject.ticket,
    report.subject.evidenceRoot,
    report.subject.repository,
    report.subject.commit,
    ...report.records.flatMap((record) =>
      record.type === 'disposition' ? (record.ticket ?? '') : [record.pullRequest ?? '', ...(record.files ?? [])],
    ),
  ];
  return [...new Set(values.filter((value) => value !== ''))];
}
