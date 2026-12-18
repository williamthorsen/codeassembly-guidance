import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { CommandError } from '../command-error.ts';
import { readLensEntries } from '../lens-entries.ts';
import { SECURITY_REVIEW_DIR } from '../test-utils/library-content.ts';

describe(readLensEntries, () => {
  it.each(['owasp-top-10', 'owasp-llm-top-10', 'supplementary'])(
    'names every entry that the library lens %s declares',
    (name) => {
      const file = path.join(SECURITY_REVIEW_DIR, 'lenses', `${name}.md`);
      const headings = readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('## '));

      const lens = readLensEntries(file);

      expect(lens.entries.size).toBe(headings.length);
      expect(lens.entries.values().every(({ name: entryName }) => entryName !== '')).toBe(true);
      expect(lens.sources.length).toBeGreaterThan(0);
    },
  );

  it('reads a single source as a list, and each entry with its CWEs or none', () => {
    const lens = readLensEntries(path.join(SECURITY_REVIEW_DIR, 'lenses', 'owasp-llm-top-10.md'));

    expect(lens).toMatchObject({ standard: 'OWASP Top 10 for LLM Applications', edition: '2026' });
    expect(lens.sources).toEqual(['https://genai.owasp.org/resource/owasp-genai-llm-top-10-2026/']);
    expect(lens.entries.get('LLM02')).toEqual({
      name: 'Sensitive Information Disclosure',
      cwes: ['CWE-200', 'CWE-359', 'CWE-532'],
    });
    expect(lens.entries.get('LLM03')).toEqual({ name: 'Excessive Agency', cwes: [] });
  });

  it('reads a list of sources', () => {
    const lens = readLensEntries(path.join(SECURITY_REVIEW_DIR, 'lenses', 'supplementary.md'));

    expect(lens.sources).toHaveLength(2);
  });

  it.each([
    ['is missing', undefined],
    ['has no frontmatter', '# Lens\n\n## A01: Name\n'],
    ['has no entries', '---\nstandard: X\nedition: "1"\nsource: https://example.com/\n---\n\n# Lens\n'],
  ])('refuses a lens file that %s, naming its path', (_label, content) => {
    const file = path.join(makeScratchDir('security-lens-'), 'lens.md');
    if (content !== undefined) writeFileSync(file, content);

    expect(() => readLensEntries(file)).toThrow(CommandError);
    expect(() => readLensEntries(file)).toThrow(file);
  });
});
