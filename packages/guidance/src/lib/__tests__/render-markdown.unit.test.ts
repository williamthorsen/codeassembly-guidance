import { describe, expect, it } from 'vitest';

import { renderMarkdown } from '../render-markdown.ts';

describe(renderMarkdown, () => {
  it('renders paragraphs, emphasis, and lists', () => {
    expect(renderMarkdown('A **bold** word.\n\n- one\n- two\n')).toBe(
      '<p>A <strong>bold</strong> word.</p>\n<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n',
    );
  });

  it('shows raw HTML as text', () => {
    const html = renderMarkdown('Before <script>alert(1)</script> after.\n\n<div onclick="x()">block</div>\n');

    expect(html).not.toMatch(/<script|<div/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;div onclick=&quot;x()&quot;&gt;');
  });

  it('keeps a web or a mail link, and shows any other link and an image as their text', () => {
    const html = renderMarkdown(
      '[site](https://example.com) [mail](mailto:a@example.com) [script](javascript:alert(1)) ![logo](https://example.com/a.png)\n',
    );

    expect(html).toContain('<a href="https://example.com">site</a>');
    expect(html).toContain('<a href="mailto:a@example.com">mail</a>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<img');
    expect(html).toContain('script');
    expect(html).toContain('logo');
  });
});
