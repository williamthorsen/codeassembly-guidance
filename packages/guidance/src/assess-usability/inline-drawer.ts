/** The opening tag of the element that holds the inlined drawer, by which a later run finds it. */
export const DRAWER_ELEMENT_OPENING = '<script data-usability-drawer>';

const CLOSING = '</script>';

/** The page with the drawer inlined, and whether it replaced a drawer already there; or why it could not be inlined. */
export type InlineDrawerResult = { ok: true; html: string; replaced: boolean } | { ok: false; message: string };

/**
 * Inlines the drawer's script into a page: replaces the element that an earlier run inserted, or inserts one before
 * the page's last `</body>`. The script must not contain `</script>`, which `renderDrawerScript` guarantees by
 * escaping every `<`.
 */
export function inlineDrawer(page: string, script: string): InlineDrawerResult {
  const element = `${DRAWER_ELEMENT_OPENING}${script}${CLOSING}`;
  const start = page.indexOf(DRAWER_ELEMENT_OPENING);
  if (start !== -1) {
    const close = page.indexOf(CLOSING, start + DRAWER_ELEMENT_OPENING.length);
    if (close === -1) {
      return { ok: false, message: `the page's ${DRAWER_ELEMENT_OPENING} element is not closed` };
    }
    return { ok: true, html: page.slice(0, start) + element + page.slice(close + CLOSING.length), replaced: true };
  }
  const bodyEnd = page.toLowerCase().lastIndexOf('</body>');
  if (bodyEnd === -1) {
    return { ok: false, message: `the page has neither </body> nor a ${DRAWER_ELEMENT_OPENING} element` };
  }
  return { ok: true, html: page.slice(0, bodyEnd) + element + page.slice(bodyEnd), replaced: false };
}
