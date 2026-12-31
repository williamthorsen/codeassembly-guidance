import { markdownToAdf } from 'marklassian';

/** Converts a Markdown body to an ADF document, mapping GFM task lists to `taskList` and `taskItem` nodes. */
export function convertMarkdownToAdf(markdown: string): ReturnType<typeof markdownToAdf> {
  return markdownToAdf(markdown);
}

/**
 * Removes the `[ ]` or `[x]` marker of each GFM task-list item, keeping its bullet, so that a Markdown client that
 * does not map task lists posts plain bullets rather than escaped brackets. Lines inside fenced code blocks stay as
 * they are.
 */
export function flattenTaskLists(markdown: string): string {
  let fence: string | undefined;
  return markdown
    .split('\n')
    .map((line) => {
      const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence === undefined && opener !== undefined) {
        fence = opener;
        return line;
      }
      if (fence !== undefined) {
        if (new RegExp(String.raw`^ {0,3}${fence.charAt(0)}{${String(fence.length)},}\s*$`).test(line)) {
          fence = undefined;
        }
        return line;
      }
      return line.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]\s+/, '$1');
    })
    .join('\n');
}
