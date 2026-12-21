import { describe, expect, it } from 'vitest';

import { DRAWER_ELEMENT_OPENING, inlineDrawer } from '../inline-drawer.ts';

const PAGE = '<!DOCTYPE html>\n<html><body>\n<main data-ur-demo="G1">Page</main>\n</body></html>\n';

describe(inlineDrawer, () => {
  it('inserts the drawer before </body> and leaves every other byte in place', () => {
    const result = inlineDrawer(PAGE, 'drawer();');

    expect(result).toEqual({
      ok: true,
      html: PAGE.replace('</body>', () => `${DRAWER_ELEMENT_OPENING}drawer();</script></body>`),
      replaced: false,
    });
  });

  it('replaces the drawer that an earlier run inserted, and is idempotent', () => {
    const first = expectInlined(inlineDrawer(PAGE, 'old();'));
    const second = expectInlined(inlineDrawer(first.html, 'new();'));
    const third = expectInlined(inlineDrawer(second.html, 'new();'));

    expect(second).toEqual({ ok: true, html: expectInlined(inlineDrawer(PAGE, 'new();')).html, replaced: true });
    expect(third.html).toBe(second.html);
  });

  it('inserts before the last </body>, in any case', () => {
    const page = '<body><template></body></template>\n</BODY>';

    const result = expectInlined(inlineDrawer(page, 'x'));

    expect(result.html).toBe(`<body><template></body></template>\n${DRAWER_ELEMENT_OPENING}x</script></BODY>`);
  });

  it('keeps other scripts of the page', () => {
    const page = '<body><script>band();</script></body>';

    const result = expectInlined(inlineDrawer(page, 'x'));

    expect(result.html).toBe(`<body><script>band();</script>${DRAWER_ELEMENT_OPENING}x</script></body>`);
  });

  it.each([
    ['a page without </body> or a drawer', '<p>fragment</p>', 'neither </body>'],
    ['a drawer element that is not closed', `<body>${DRAWER_ELEMENT_OPENING}x</body>`, 'is not closed'],
  ])('fails on %s', (_case, page, message) => {
    const result = inlineDrawer(page, 'x');

    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(message) });
  });
});

// region | Helpers

/** Returns a successful result, failing the test on a failure. */
function expectInlined(result: ReturnType<typeof inlineDrawer>): { ok: true; html: string; replaced: boolean } {
  if (!result.ok) {
    throw new Error(`expected the drawer to be inlined: ${result.message}`);
  }
  return result;
}

// endregion | Helpers
