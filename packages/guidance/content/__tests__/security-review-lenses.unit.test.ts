import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { isRecord } from '../../src/lib/type-guards.ts';
import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { listMarkdownFiles } from '../test-utils/list-markdown-files.ts';
import { splitFrontmatter } from '../test-utils/split-frontmatter.ts';

// A security review limits a lens by entry ID, and the skill that runs the brief reads the same format, so the
// lens-file contract that the brief states is pinned here for every file in the lens directory.

const REVIEW_DIR = path.join(CONTENT_ROOT, 'skills', '_data', 'security-review');
const BRIEF_PATH = path.join(REVIEW_DIR, 'brief.md');
const LENS_DIR = path.join(REVIEW_DIR, 'lenses');

const REQUIRED_STRING_KEYS = ['standard', 'edition', 'label', 'prefix'] as const;

describe('security-review lens files', async () => {
  const lensFiles = await listMarkdownFiles(LENS_DIR);

  it('the lens directory contains at least one lens', () => {
    expect(lensFiles.length).toBeGreaterThan(0);
  });

  describe.each(lensFiles.map((file) => path.relative(REVIEW_DIR, file)))('%s', (relativePath) => {
    it('satisfies the lens-file contract', async () => {
      const content = await readFile(path.join(REVIEW_DIR, relativePath), 'utf8');
      expect(findLensViolations(content)).toEqual([]);
    });
  });
});

describe('security-review brief', () => {
  it('declares an integer version', async () => {
    const { lines } = splitFrontmatter(await readFile(BRIEF_PATH, 'utf8'));
    const frontmatter: unknown = parse(lines.join('\n'));
    expect(isRecord(frontmatter) && Number.isSafeInteger(frontmatter['version'])).toBe(true);
  });

  it('links every lens file', async () => {
    const brief = await readFile(BRIEF_PATH, 'utf8');
    const lensFiles = await listMarkdownFiles(LENS_DIR);
    const unlinked = lensFiles
      .map((file) => path.relative(REVIEW_DIR, file).split(path.sep).join('/'))
      .filter((target) => !brief.includes(`](${target})`));
    expect(unlinked).toEqual([]);
  });
});

describe(findLensViolations, () => {
  const VALID = [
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
    '## E01: First',
    '',
    '**Look for:** A flaw.',
    '',
    '**Where:** Handlers.',
    '',
  ].join('\n');

  it('accepts a valid lens', () => {
    expect(findLensViolations(VALID)).toEqual([]);
  });

  it('accepts a list of sources', () => {
    const content = VALID.replace(
      'source: https://example.com/',
      'source:\n  - https://a.example/\n  - https://b.example/',
    );
    expect(findLensViolations(content)).toEqual([]);
  });

  it('reports a missing frontmatter key', () => {
    expect(findLensViolations(VALID.replace("edition: '2026'\n", ''))).toEqual([
      'frontmatter `edition` is missing or empty',
    ]);
  });

  it('reports a malformed heading', () => {
    expect(findLensViolations(VALID.replace('## E01: First', '## First'))).toEqual([
      'heading `## First` is not an entry heading with prefix `E`',
    ]);
  });

  it('reports a duplicate ID', () => {
    const content = `${VALID}\n## E01: Second\n\n**Look for:** A flaw.\n\n**Where:** Handlers.\n`;
    expect(findLensViolations(content)).toEqual(['entry ID `E01` appears more than once']);
  });

  it('reports an entry without a required field', () => {
    expect(findLensViolations(VALID.replace('**Where:** Handlers.', ''))).toEqual(['entry `E01` lacks `**Where:**`']);
  });
});

// region | Helpers

/** Returns every way in which a lens file departs from the lens-file contract that the brief states. */
function findLensViolations(content: string): ReadonlyArray<string> {
  const violations: Array<string> = [];
  const { lines, body } = splitFrontmatter(content);
  const frontmatter: unknown = parse(lines.join('\n'));
  const fields = isRecord(frontmatter) ? frontmatter : {};

  for (const key of REQUIRED_STRING_KEYS) {
    if (!isNonEmptyString(fields[key])) {
      violations.push(`frontmatter \`${key}\` is missing or empty`);
    }
  }
  const source = fields['source'];
  const isValidSource =
    isNonEmptyString(source) || (Array.isArray(source) && source.length > 0 && source.every(isNonEmptyString));
  if (!isValidSource) {
    violations.push('frontmatter `source` is missing or empty');
  }

  const prefix = isNonEmptyString(fields['prefix']) ? fields['prefix'] : '';
  const headingPattern = new RegExp(String.raw`^## (${escapeRegExp(prefix)}\d{2}): \S.*$`);
  const sections = body.split(/^(?=## )/m).filter((section) => section.startsWith('## '));
  if (sections.length === 0) {
    violations.push('the file does not contain any entry');
  }

  const seen = new Set<string>();
  for (const section of sections) {
    const heading = section.split('\n', 1)[0] ?? '';
    const match = headingPattern.exec(heading);
    const id = match?.[1];
    if (id === undefined) {
      violations.push(`heading \`${heading}\` is not an entry heading with prefix \`${prefix}\``);
      continue;
    }
    if (seen.has(id)) {
      violations.push(`entry ID \`${id}\` appears more than once`);
    }
    seen.add(id);
    for (const field of ['**Look for:**', '**Where:**']) {
      if (!section.includes(field)) {
        violations.push(`entry \`${id}\` lacks \`${field}\``);
      }
    }
  }

  return violations;
}

/** Escapes the characters that a regular expression treats as syntax. */
function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** Reports whether a value is a string with content. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// endregion | Helpers
