import path from 'node:path';

/** The library's security-review data directory, which contains the brief, the lenses, and the report templates. */
export const SECURITY_REVIEW_DIR = path.join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'skills',
  '_data',
  'security-review',
);

/** The library's brief, which `report` reads as `--brief`. */
export const BRIEF_FILE = path.join(SECURITY_REVIEW_DIR, 'brief.md');

/** Returns the path of one of the library's report templates. */
export function resolveReportTemplate(name: 'default' | 'interim'): string {
  return path.join(SECURITY_REVIEW_DIR, 'report-templates', `${name}.md`);
}
