/** Markdown rendering shared by the queue and the report. */
import { severityOf } from './input-schemas.ts';
import { listLocations, type LocatedHolder } from './locations.ts';
import type { QueueEntry } from './queue-input-schemas.ts';
import type { ScoredSeverity } from './queue-schemas.ts';

/**
 * Formats a recommendation or a disposition as `{disposition}: {reason}`, with the severity of a `changed` one and the
 * rows into which a `consolidated` one goes.
 */
export function formatEntry(entry: Omit<QueueEntry, 'row'> | null): string {
  if (entry === null) return '—';
  const { disposition, likelihood, impact, condition, into, reason } = entry;
  if (disposition === 'consolidated') return `consolidated into ${(into ?? []).join(', ')}: ${reason}`;
  if (disposition !== 'changed' || likelihood === undefined || impact === undefined) return `${disposition}: ${reason}`;
  const severity = severityOf(likelihood, impact);
  return `changed to ${formatSeverity({ likelihood, impact, severity, condition: condition ?? null })}: ${reason}`;
}

/** Formats a location as `file:start` or `file:start-end`. */
export function formatLocation(file: string | null, startLine: number | null, endLine: number | null = null): string {
  if (file === null) return '—';
  if (startLine === null) return file;
  return endLine === null || endLine === startLine ? `${file}:${startLine}` : `${file}:${startLine}-${endLine}`;
}

/**
 * Formats every location of a flaw, separated by semicolons, each as a code span when `code` is set. When there are
 * several and `attributed` is set, each names the lens findings that report the flaw there.
 */
export function formatLocations(
  holder: LocatedHolder,
  { attributed, code }: { attributed: boolean; code: boolean },
): string {
  const locations = listLocations(holder);
  const named = attributed && locations.length > 1;
  return locations
    .map(({ file, startLine, endLine, sources }) => {
      const location = formatLocation(file, startLine, endLine);
      const place = code ? `\`${location}\`` : location;
      return named && sources.length > 0 ? `${place} (${sources.join(', ')})` : place;
    })
    .join('; ');
}

/** Formats a flaw's primary location, followed by `(+N)` when it has N more. */
export function formatPrimaryLocation(holder: LocatedHolder): string {
  const more = listLocations(holder).length - 1;
  const primary = formatLocation(holder.file, holder.startLine, holder.endLine);
  return more > 0 ? `${primary} (+${more})` : primary;
}

/** Formats a severity as `{severity} (L{l}×I{i})`, followed by its condition in words after a comma. */
export function formatSeverity({ severity, likelihood, impact, condition }: ScoredSeverity): string {
  const scored = `${severity} (L${likelihood}×I${impact})`;
  return condition === null ? scored : `${scored}, ${condition}`;
}

/** Renders a Markdown table, escaping each cell so that its text cannot break the row. */
export function renderTable(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const lines = [header, header.map(() => '---'), ...rows].map((cells) => `| ${cells.map(escapeCell).join(' | ')} |`);
  return lines.join('\n');
}

// region | Helpers

/** Escapes the pipes in a cell and folds its line breaks into spaces. */
function escapeCell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll(/\s*\n\s*/g, ' ');
}

// endregion | Helpers
