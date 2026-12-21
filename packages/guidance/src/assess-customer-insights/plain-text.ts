/** Converts a message body, in HTML or in plain text, to plain text. */
import { Parser } from 'htmlparser2';

/**
 * Returns a body as plain text: entities decoded, a line break at `<br>` and around each block element, a link's text
 * without its target, without images, scripts, or styles, and with runs of spaces and of blank lines collapsed.
 */
export function toPlainText(body: string): string {
  const pieces: string[] = [];
  let skippedDepth = 0;
  const parser = new Parser(
    {
      onopentag(name) {
        if (SKIPPED_ELEMENTS.has(name)) skippedDepth += 1;
        else if (name === 'br' || BLOCK_ELEMENTS.has(name)) pieces.push('\n');
      },
      onclosetag(name) {
        if (SKIPPED_ELEMENTS.has(name)) skippedDepth = Math.max(0, skippedDepth - 1);
        else if (BLOCK_ELEMENTS.has(name)) pieces.push('\n');
      },
      ontext(text) {
        if (skippedDepth === 0) pieces.push(text);
      },
    },
    { decodeEntities: true },
  );
  parser.parseComplete(body);
  return pieces
    .join('')
    .replaceAll(/[^\S\n]+/g, ' ')
    .replaceAll(/ ?\n ?/g, '\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}

// region | Helpers

const BLOCK_ELEMENTS: ReadonlySet<string> = new Set([
  'blockquote',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ol',
  'p',
  'pre',
  'tr',
  'ul',
]);

/** Elements whose content is not text that a reader sees. */
const SKIPPED_ELEMENTS: ReadonlySet<string> = new Set(['script', 'style']);

// endregion | Helpers
