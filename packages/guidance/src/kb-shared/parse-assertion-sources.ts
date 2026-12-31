import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { KbAssertionSource } from '@williamthorsen/kb/store';

// `kb`'s own patterns for a URL and a memex record reference (`URL_PATTERN` and `MEMEX_REFERENCE` in
// `store/map-sources.js` of `@williamthorsen/kb`), which `kb` does not export.
const URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
const MEMEX_REFERENCE = /^([a-z0-9]+(-[a-z0-9]+)*--)?[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

/**
 * Converts the values of `--sources` into the typed sources of an assertion in a store of `layout`, dropping a value
 * that converts to a source already listed. A URL becomes `{ url }` in either layout. In a memex store, a record
 * reference, bare or as a `[[…]]` link, becomes the bare reference, and any other value becomes `{ ref }`. In a legacy
 * store, every other value is a `record` entry written as given, which `kb` renders as the string that it was.
 */
export function parseAssertionSources(values: readonly string[], layout: StoreLayout): KbAssertionSource[] {
  const sources = new Map<string, KbAssertionSource>();
  for (const value of values) {
    const source = parseSource(value, layout);
    const key = JSON.stringify(source);
    if (!sources.has(key)) sources.set(key, source);
  }
  return sources.values().toArray();
}

// region | Helpers

/** Converts one `--sources` value into a typed source. */
function parseSource(value: string, layout: StoreLayout): KbAssertionSource {
  if (URL_PATTERN.test(value)) {
    return { url: value };
  }
  if (layout === 'legacy') {
    return { record: value };
  }
  const target = value.startsWith('[[') && value.endsWith(']]') ? value.slice(2, -2) : value;
  return MEMEX_REFERENCE.test(target) ? { record: target } : { ref: value };
}

// endregion | Helpers
