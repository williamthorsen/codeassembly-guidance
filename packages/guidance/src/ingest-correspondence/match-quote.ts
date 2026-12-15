/**
 * Reports whether `quote` occurs in `document` once both are NFC-normalized and each run of whitespace is collapsed to
 * one space. Every other character, case and punctuation included, must match.
 */
export function matchQuote(input: { quote: string; document: string }): boolean {
  const quote = normalizeText(input.quote);
  return quote !== '' && normalizeText(input.document).includes(quote);
}

// region | Helpers

/** Normalizes text to NFC with every whitespace run collapsed to one space and the ends trimmed. */
function normalizeText(text: string): string {
  return text.normalize('NFC').replaceAll(/\s+/gu, ' ').trim();
}

// endregion | Helpers
