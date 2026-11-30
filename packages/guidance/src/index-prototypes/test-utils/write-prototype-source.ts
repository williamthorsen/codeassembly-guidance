import { writeFile } from 'node:fs/promises';

import { type BandData, renderBand } from '../band.ts';

/**
 * Writes a minimal prototype page whose `<title>` is `title`, or one without a `<title>` when `title` is `null`. The
 * page contains the standard band for `band`, which defaults to the id and title that a `{set} - {id} {title}` page
 * title names; a page without either does not contain a band.
 */
export async function writePrototypeSource(
  sourcePath: string,
  title: string | null,
  band: BandData | null = deriveBandData(title),
): Promise<void> {
  const head = title === null ? '' : `<title>${title}</title>\n`;
  const block = band === null ? '' : `${renderBand(band)}\n`;
  await writeFile(sourcePath, `${head}<body>\n${block}<main><p>Prototype</p></main>\n</body>\n`);
}

// region | Helpers

/** Returns the band data that a `{set} - {id} {title}` page title names, or `null` for any other title. */
function deriveBandData(title: string | null): BandData | null {
  const match = title === null ? null : /^.* - (\d+\.\d+) (.+)$/.exec(title);
  if (match?.[1] === undefined || match[2] === undefined) {
    return null;
  }
  return { id: match[1], title: match[2] };
}

// endregion | Helpers
