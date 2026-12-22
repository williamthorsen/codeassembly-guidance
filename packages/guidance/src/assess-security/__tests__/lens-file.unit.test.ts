import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { CommandError } from '../command-error.ts';
import { describeLensSource, listReferences, parseLensFile, readLenses, readLensFiles } from '../lens-file.ts';
import { buildLensReport } from '../test-utils/build-lens-report.ts';
import { SECURITY_REVIEW_DIR } from '../test-utils/library-content.ts';

const LENS = [
  '---',
  'standard: Example',
  "edition: '2026'",
  'source: https://example.com/',
  'label: Example 2026',
  'prefix: E',
  '---',
  '',
  '# Example lens',
  '',
  'Introductory prose.',
  '',
  '## E01: First category',
  '',
  '**Look for:** A handler that trusts `input`',
  'across two lines.',
  '',
  '**Where:** Handlers.',
  '',
  '**CWEs:** CWE-22, CWE-918',
  '',
  '## E02: Second category',
  '',
  '**Look for:** A flaw.',
  '',
  '**Where:** Anywhere.',
  '',
  '**Source:** CWE Top 25 2025: CWE-787.',
  '',
].join('\n');

describe(parseLensFile, () => {
  it("reads the standard, its edition, and each entry's name, Look-for text, CWE numbers, and source line", () => {
    const lens = parseLensFile(LENS);

    expect(lens).toMatchObject({ standard: 'Example', edition: '2026', label: 'Example 2026' });
    expect(lens.sources).toEqual(['https://example.com/']);
    expect(lens.entries.get('E01')).toEqual({
      name: 'First category',
      lookFor: 'A handler that trusts `input` across two lines.',
      cwes: [22, 918],
      source: null,
    });
    expect(lens.entries.get('E02')).toEqual({
      name: 'Second category',
      lookFor: 'A flaw.',
      cwes: [],
      source: 'CWE Top 25 2025: CWE-787.',
    });
  });

  it('reads a list of sources', () => {
    const lens = parseLensFile(
      LENS.replace('source: https://example.com/', 'source:\n  - https://a.example/\n  - https://b.example/'),
    );

    expect(lens.sources).toEqual(['https://a.example/', 'https://b.example/']);
  });

  it('refuses a file without frontmatter, a standard, an edition, a label, a source, or entries', () => {
    expect(() => parseLensFile('# No frontmatter\n')).toThrow('frontmatter');
    const fields = [
      'standard: Example\n',
      "edition: '2026'\n",
      'label: Example 2026\n',
      'source: https://example.com/\n',
    ];
    for (const field of fields) {
      expect(() => parseLensFile(LENS.replace(field, ''))).toThrow('`source`');
    }
    expect(() => parseLensFile(LENS.split('## E01', 1)[0] ?? '')).toThrow('entry');
  });

  it('refuses an entry without its Look-for text', () => {
    expect(() => parseLensFile(LENS.replace('**Look for:** A flaw.', ''))).toThrow('E02');
  });
});

describe(readLensFiles, () => {
  it.each(['owasp-top-10', 'owasp-llm-top-10', 'supplementary'])(
    'reads every entry that the library lens %s declares, from its path relative to the brief',
    (name) => {
      const lensPath = `lenses/${name}.md`;
      const headings = readFileSync(path.join(SECURITY_REVIEW_DIR, lensPath), 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('## '));

      const lens = readLensFiles(new Map([[lensPath, { report: 'app.json' }]]), SECURITY_REVIEW_DIR).get(lensPath);

      expect(lens?.entries.size).toBe(headings.length);
      expect(lens?.sources.length).toBeGreaterThan(0);
    },
  );

  it('reads an absolute path as given, keyed as the report records it', () => {
    const lensPath = path.join(SECURITY_REVIEW_DIR, 'lenses', 'owasp-llm-top-10.md');

    const lenses = readLensFiles(new Map([[lensPath, { report: 'app.json' }]]), '/nowhere');

    expect(lenses.get(lensPath)?.entries.get('LLM02')).toMatchObject({
      name: 'Sensitive Information Disclosure',
      cwes: [200, 359, 532],
    });
  });

  it('refuses a lens file that cannot be read as `missing-lens`, naming it and its report', () => {
    const briefDir = makeScratchDir('security-lens-');

    expect(() => readLensFiles(new Map([['lenses/absent.md', { report: 'app.json' }]]), briefDir)).toThrow(
      expect.objectContaining({
        code: 'missing-lens',
        message: expect.stringContaining(path.join(briefDir, 'lenses', 'absent.md')),
        details: { path: path.join(briefDir, 'lenses', 'absent.md'), report: 'app.json' },
      }),
    );
  });

  it('refuses a lens file that does not parse as `invalid-input`, naming it and its report', () => {
    const briefDir = makeScratchDir('security-lens-');
    writeFileSync(path.join(briefDir, 'lens.md'), '# No frontmatter\n');

    expect(() => readLensFiles(new Map([['lens.md', { report: 'app.json' }]]), briefDir)).toThrow(CommandError);
    expect(() => readLensFiles(new Map([['lens.md', { report: 'app.json' }]]), briefDir)).toThrow(
      /lens\.md, named by the lens report app\.json/,
    );
  });
});

describe(readLenses, () => {
  it("reads each report's lens and each carried finding's lens once, naming a carried finding whose lens is missing", () => {
    const lensPath = 'lenses/owasp-top-10.md';
    const report = { name: 'app', report: buildLensReport() };

    const lenses = readLenses([report, report], SECURITY_REVIEW_DIR, [{ lens: lensPath, source: { finding: 'M01' } }]);

    expect(lenses.keys().toArray()).toEqual([lensPath]);
    expect(() =>
      readLenses([], SECURITY_REVIEW_DIR, [{ lens: 'lenses/absent.md', source: { finding: 'M02' } }]),
    ).toThrow(expect.objectContaining({ code: 'missing-lens', details: expect.objectContaining({ finding: 'M02' }) }));
  });
});

describe(listReferences, () => {
  it("lists the lens's sources, then each of the entry's CWEs as `CWE-{n}`", () => {
    const lens = parseLensFile(LENS);
    const entry = lens.entries.get('E01');

    expect(entry === undefined ? [] : listReferences(lens, entry)).toEqual([
      'https://example.com/',
      'CWE-22',
      'CWE-918',
    ]);
  });
});

describe(describeLensSource, () => {
  it('names a lens report, a carried finding, or an added finding', () => {
    expect(describeLensSource({ report: 'top10' })).toBe('the lens report top10');
    expect(describeLensSource({ finding: 'M02' })).toBe('the carried finding M02');
    expect(describeLensSource({ added: 'M05' })).toBe('the added finding M05');
  });
});
