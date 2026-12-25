/** Converts Markdown that a run or a reviewer wrote to HTML for a report page. */
import { Marked } from 'marked';

import { escapeHtml } from './escape-html.ts';

/** Renders Markdown as HTML, with raw HTML and images shown as text and only web and mail links kept. */
export function renderMarkdown(text: string): string {
  return MARKDOWN.parse(text, { async: false });
}

// region | Helpers

const MARKDOWN = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    image({ text }) {
      return escapeHtml(text);
    },
    link({ href, text }) {
      return SAFE_LINK_PATTERN.test(href) ? false : escapeHtml(text);
    },
  },
});

/** A link target that a report page keeps: a web address or a mail address. */
const SAFE_LINK_PATTERN = /^(?:https?:|mailto:)/i;

// endregion | Helpers
