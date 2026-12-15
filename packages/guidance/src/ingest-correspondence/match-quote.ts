/**
 * Reports whether `quote` occurs in the author's own text of `document` once both are NFC-normalized and each run of
 * whitespace is collapsed to one space. Lines that begin with `>` are quoted history from earlier messages, so a quote
 * drawn from them is not the author's and does not match. Every other character, case and punctuation included, must
 * match.
 */
export function matchQuote(input: { quote: string; document: string }): boolean {
  const quote = normalizeText(input.quote);
  return quote !== '' && normalizeText(stripQuotedLines(input.document)).includes(quote);
}

// region | Helpers

/** Normalizes text to NFC with every whitespace run collapsed to one space and the ends trimmed. */
function normalizeText(text: string): string {
  return text.normalize('NFC').replaceAll(/\s+/gu, ' ').trim();
}

/** Removes every line whose first non-blank character is `>`. */
function stripQuotedLines(document: string): string {
  return document
    .split(/\r?\n/u)
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n');
}

// endregion | Helpers
