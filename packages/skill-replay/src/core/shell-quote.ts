/** Quotes a string as one word for a POSIX shell. */
export function quoteShell(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}
