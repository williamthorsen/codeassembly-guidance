/**
 * Renders the result of `rank` as text for a person: the ranked scopes, the scopes set apart, and the warnings.
 */
import type { RankEntry, RankSignal } from './rank.ts';
import type { RankResult, RankWarning } from './run-rank.ts';

/** Renders the ranked entries as a table, followed by the set-apart entries and the warnings. */
export function formatRankTable(result: RankResult): string {
  const sections: string[] = [];
  if (result.entries.length === 0) {
    sections.push('No scopes to rank.');
  } else {
    const header = ['#', 'Repository', 'Scope', 'Kind', 'Status', 'Score', 'Due', 'Highest signal'];
    const rows = result.entries.map((entry, index) => [
      String(index + 1),
      entry.repository,
      describeScope(entry),
      entry.kind,
      entry.status,
      entry.score === null ? '-' : entry.score.toFixed(2),
      entry.due ? 'yes' : '',
      describeHighestSignal(entry.signals),
    ]);
    sections.push(renderColumns([header, ...rows]));
  }
  if (result.apart.length > 0) {
    const rows = result.apart.map((entry) => [entry.repository, describeScope(entry), entry.kind, entry.status]);
    sections.push(`Set apart:\n${indent(renderColumns(rows))}`);
  }
  if (result.warnings.length > 0) {
    sections.push(`Warnings:\n${result.warnings.map((warning) => `  ${describeWarning(warning)}`).join('\n')}`);
  }
  return `${sections.join('\n\n')}\n`;
}

// region | Helpers

/** Describes the signal with the highest ratio as `name value/threshold`, or `-` when every signal is unknown. */
function describeHighestSignal(signals: readonly RankSignal[]): string {
  let highest: RankSignal | undefined;
  for (const signal of signals) {
    if (signal.ratio !== null && (highest?.ratio === null || highest === undefined || signal.ratio > highest.ratio)) {
      highest = signal;
    }
  }
  if (highest === undefined || highest.value === null) return '-';
  return `${highest.name} ${formatNumber(highest.value)}/${formatNumber(highest.threshold)}`;
}

/** Names an entry's scope, with the path at which its record was taken when the scope has since moved. */
function describeScope(entry: RankEntry): string {
  return entry.movedFrom === undefined ? entry.scope : `${entry.scope} (recorded at ${entry.movedFrom})`;
}

/**
 * Prefixes a warning with the repository, kind, and scope that it concerns, when known, and joins a multi-line message,
 * such as a tool's error output, onto one line.
 */
function describeWarning(warning: RankWarning): string {
  const subject = [warning.repository, warning.scope, warning.kind === undefined ? undefined : `(${warning.kind})`]
    .filter((part) => part !== undefined)
    .join(' ');
  const message = warning.message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');
  return subject === '' ? message : `${subject}: ${message}`;
}

/** Formats a number with at most two decimals. */
function formatNumber(value: number): string {
  return Number.isSafeInteger(value) ? String(value) : value.toFixed(2);
}

/** Indents every line by two spaces. */
function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}

/** Pads each column to its widest cell and joins the rows, trimming trailing spaces. */
function renderColumns(rows: readonly string[][]): string {
  const widths: number[] = [];
  for (const row of rows)
    for (const [index, cell] of row.entries()) widths[index] = Math.max(widths[index] ?? 0, cell.length);
  return rows
    .map((row) =>
      row
        .map((cell, index) => cell.padEnd(widths[index] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

// endregion | Helpers
