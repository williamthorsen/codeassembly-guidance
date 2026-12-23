/** Escapes the pipes of a Markdown table cell and folds its line breaks. */
export function escapeTableCell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll('\n', ' ');
}
