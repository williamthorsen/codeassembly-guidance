import type { QueueFile, QueueRow } from '../schemas.ts';

/** The earlier-finding row that `addEarlierRow` inserts: M09, an earlier high finding whose file the export lacks. */
export const EARLIER_ROW: Extract<QueueRow, { type: 'earlier-finding' }> = {
  type: 'earlier-finding',
  id: 'M09',
  finding: {
    id: 'M09',
    label: 'OWASP Top 10:2025',
    entry: 'A01',
    entryName: 'Broken Access Control',
    likelihood: 2,
    impact: 3,
    severity: 'high',
    condition: null,
    file: 'app/admin.ts',
    startLine: 12,
    endLine: 18,
    flaw: 'The admin route does not check the role.',
    fixes: ['Check the role before the handler runs.'],
    references: ['https://owasp.org/Top10/A01_2021-Broken_Access_Control/'],
  },
  earlierCommit: 'abcdef0123456789abcdef0123456789abcdef01',
  inExport: false,
  recommendation: null,
};

/** Returns the queue with `EARLIER_ROW` after its finding rows, as `queue` places an earlier finding in a retest. */
export function addEarlierRow(queue: QueueFile): QueueFile {
  const findings = queue.rows.filter(({ type }) => type === 'finding');
  const rest = queue.rows.filter(({ type }) => type !== 'finding');
  return { ...queue, rows: [...findings, EARLIER_ROW, ...rest] };
}
