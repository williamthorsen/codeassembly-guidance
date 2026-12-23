import { describe, expect, it } from 'vitest';

import { toPlainText } from '../plain-text.ts';

const NO_BREAK_SPACE = '\u{A0}';

describe(toPlainText, () => {
  it('turns a body in HTML and the same body in plain text with entities into the same text', () => {
    const html = '<p>Tom &amp; Jerry&#39;s plan</p><p>costs &lt; $5</p>';
    const plain = 'Tom &amp; Jerry&#39;s plan\n\ncosts &lt; $5';

    expect(toPlainText(html)).toBe("Tom & Jerry's plan\n\ncosts < $5");
    expect(toPlainText(plain)).toBe(toPlainText(html));
  });

  it('breaks lines at <br> and list items, and keeps a link text without its target', () => {
    expect(toPlainText('One<br>Two<ul><li>a</li><li>b <a href="https://example.org/x">here</a></li></ul>')).toBe(
      'One\nTwo\n\na\n\nb here',
    );
  });

  it('drops images, scripts, and styles', () => {
    expect(toPlainText('<p>Hi<img src="x.png"></p><script>alert(1)</script><style>p{}</style>')).toBe('Hi');
  });

  it('collapses runs of spaces and of blank lines, and trims', () => {
    expect(toPlainText(`  a ${NO_BREAK_SPACE}  b \n\n\n\n c  `)).toBe('a b\n\nc');
  });

  it('returns an empty string for a body without text', () => {
    expect(toPlainText('<p> </p><img src="x.png">')).toBe('');
  });
});
