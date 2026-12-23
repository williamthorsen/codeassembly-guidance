/** The text of a rendered deliverable, as Markdown, for a reader that checks what the client reads. */

/**
 * Converts the deliverable's body to Markdown in reading order: headings as Markdown headings, table rows as
 * Markdown table rows, list items as bullets, definition terms in bold before their values, and every other tag
 * removed, with the escaped characters restored.
 */
export function extractDeliverableText(html: string): string {
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? html;
  const text = body
    .replaceAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_match, level: string, heading: string) => {
      return `\n\n${'#'.repeat(Number(level))} ${heading}\n\n`;
    })
    .replaceAll(/<tr>([\s\S]*?)<\/tr>/g, (_match, cells: string) => `${renderRow(cells)}\n`)
    .replaceAll(/<\/thead>/g, '')
    .replaceAll(/<li>/g, '\n- ')
    .replaceAll(/<dt>([\s\S]*?)<\/dt><dd>/g, '\n**$1**: ')
    .replaceAll(/<br\s*\/?>/g, '\n')
    .replaceAll(/<\/(?:p|ul|ol|table|dl|article|div|section)>/g, '\n\n')
    .replaceAll(/<[^>]+>/g, '');
  return `${decodeEntities(text)
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}

// region | Helpers

/** The characters that `escapeHtml` escapes, by their entity. */
const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** Restores the characters that `escapeHtml` escapes. */
function decodeEntities(text: string): string {
  return text.replaceAll(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** Renders a table row's cells as one Markdown table row, with the line breaks inside a cell joined by `; `. */
function renderRow(cells: string): string {
  const values = cells
    .matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)
    .map((match) =>
      (match[1] ?? '')
        .replaceAll(/<br\s*\/?>/g, '; ')
        .replaceAll(/<[^>]+>/g, '')
        .replaceAll('|', String.raw`\|`)
        .trim(),
    )
    .toArray();
  const row = `| ${values.join(' | ')} |`;
  return cells.includes('<th scope="col">') ? `${row}\n|${values.map(() => ' --- |').join('')}` : row;
}

// endregion | Helpers
