import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { SOURCE_DOMAINS, SOURCE_QUESTION_PREFIX } from '../../src/assess-customer-insights/schemas.ts';
import { isRecord } from '../../src/lib/type-guards.ts';
import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { listMarkdownFiles } from '../test-utils/list-markdown-files.ts';
import { splitFrontmatter } from '../test-utils/split-frontmatter.ts';

// The skill composes question plans from each entry's fields and names findings by each lens's prefix, so the
// lens-file contract that the brief states is pinned here for every file in the lens directory.

const INSIGHTS_DIR = path.join(CONTENT_ROOT, 'skills', '_data', 'customer-insights');
const BRIEF_PATH = path.join(INSIGHTS_DIR, 'brief.md');
const LENS_DIR = path.join(INSIGHTS_DIR, 'lenses');

const REQUIRED_STRING_KEYS = ['lens', 'label', 'prefix'] as const;
const DOMAIN_DIR = path.join(INSIGHTS_DIR, 'domains');

const ENTRY_FIELDS = ['**Look for:**', '**Ask a source:**', '**Counts:**', '**Domains:**'] as const;
const COUNTS_PATTERN = /^\*\*Counts:\*\* (customers|users|conversations)$/m;
const DOMAINS_PATTERN = /^\*\*Domains:\*\* (.+)$/m;

describe('customer-insights lens files', async () => {
  const lensFiles = await listMarkdownFiles(LENS_DIR);

  it('the lens directory contains at least one lens', () => {
    expect(lensFiles.length).toBeGreaterThan(0);
  });

  it('gives every lens a distinct prefix', async () => {
    const prefixes = await Promise.all(lensFiles.map(async (file) => readPrefix(await readFile(file, 'utf8'))));
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  describe.each(lensFiles.map((file) => path.relative(INSIGHTS_DIR, file)))('%s', (relativePath) => {
    it('satisfies the lens-file contract', async () => {
      const content = await readFile(path.join(INSIGHTS_DIR, relativePath), 'utf8');
      expect(findLensViolations(content)).toEqual([]);
    });
  });
});

describe('customer-insights brief', () => {
  it('declares an integer version', async () => {
    const { lines } = splitFrontmatter(await readFile(BRIEF_PATH, 'utf8'));
    const frontmatter: unknown = parse(lines.join('\n'));
    expect(isRecord(frontmatter) && Number.isSafeInteger(frontmatter['version'])).toBe(true);
  });

  it('links every domain profile, each named for a source domain', async () => {
    const brief = await readFile(BRIEF_PATH, 'utf8');
    const profiles = (await listMarkdownFiles(DOMAIN_DIR)).map((file) => path.basename(file, '.md'));
    expect(profiles.filter((domain) => SOURCE_DOMAINS.every((candidate) => candidate !== domain))).toEqual([]);
    expect(profiles.filter((domain) => !brief.includes(`](domains/${domain}.md)`))).toEqual([]);
  });

  it('links every lens file', async () => {
    const brief = await readFile(BRIEF_PATH, 'utf8');
    const lensFiles = await listMarkdownFiles(LENS_DIR);
    const unlinked = lensFiles
      .map((file) => path.relative(INSIGHTS_DIR, file).split(path.sep).join('/'))
      .filter((target) => !brief.includes(`](${target})`));
    expect(unlinked).toEqual([]);
  });
});

describe(findLensViolations, () => {
  const VALID = [
    '---',
    'lens: Example',
    'label: Example',
    'prefix: EX',
    '---',
    '',
    '# Example lens',
    '',
    '## EX01: First',
    '',
    '**Look for:** A pattern.',
    '',
    '**Ask a source:** A topic.',
    '',
    '**Counts:** customers',
    '',
    '**Domains:** application, billing',
    '',
  ].join('\n');

  it('accepts a valid lens', () => {
    expect(findLensViolations(VALID)).toEqual([]);
  });

  it('reports a missing frontmatter key', () => {
    expect(findLensViolations(VALID.replace('label: Example\n', ''))).toEqual([
      'frontmatter `label` is missing or empty',
    ]);
  });

  it('reports a malformed heading', () => {
    expect(findLensViolations(VALID.replace('## EX01: First', '## First'))).toEqual([
      'heading `## First` is not an entry heading with prefix `EX`',
    ]);
  });

  it('reports a duplicate ID', () => {
    const entry =
      '## EX01: Second\n\n**Look for:** A.\n\n**Ask a source:** B.\n\n**Counts:** users\n\n**Domains:** billing\n';
    expect(findLensViolations(`${VALID}\n${entry}`)).toEqual(['entry ID `EX01` appears more than once']);
  });

  it('reports an entry without a required field', () => {
    expect(findLensViolations(VALID.replace('**Ask a source:** A topic.', ''))).toEqual([
      'entry `EX01` lacks `**Ask a source:**`',
    ]);
  });

  it('reports a domain that is not a source domain', () => {
    expect(findLensViolations(VALID.replace('application, billing', 'billing, marketing'))).toEqual([
      'entry `EX01` names the unknown domain `marketing`',
    ]);
  });

  it('reports the reserved prefix', () => {
    expect(findLensViolations(VALID.replaceAll('EX', () => SOURCE_QUESTION_PREFIX))).toEqual([
      'the prefix `SRC` is reserved for the question that asks a source what it records',
    ]);
  });

  it('reports a unit other than customers, users, or conversations', () => {
    expect(findLensViolations(VALID.replace('**Counts:** customers', '**Counts:** seats'))).toEqual([
      'entry `EX01` does not count `customers`, `users`, or `conversations`',
    ]);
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

  const prefix = isNonEmptyString(fields['prefix']) ? fields['prefix'] : '';
  if (prefix === SOURCE_QUESTION_PREFIX) {
    violations.push(`the prefix \`${prefix}\` is reserved for the question that asks a source what it records`);
  }
  const headingPattern = new RegExp(String.raw`^## (${escapeRegExp(prefix)}\d{2}): \S.*$`);
  const sections = body.split(/^(?=## )/m).filter((section) => section.startsWith('## '));
  if (sections.length === 0) {
    violations.push('the file does not contain any entry');
  }

  const seen = new Set<string>();
  for (const section of sections) {
    const heading = section.split('\n', 1)[0] ?? '';
    const id = headingPattern.exec(heading)?.[1];
    if (id === undefined) {
      violations.push(`heading \`${heading}\` is not an entry heading with prefix \`${prefix}\``);
      continue;
    }
    if (seen.has(id)) {
      violations.push(`entry ID \`${id}\` appears more than once`);
    }
    seen.add(id);
    const missing = ENTRY_FIELDS.filter((field) => !section.includes(field));
    for (const field of missing) {
      violations.push(`entry \`${id}\` lacks \`${field}\``);
    }
    if (!missing.includes('**Counts:**') && !COUNTS_PATTERN.test(section)) {
      violations.push(`entry \`${id}\` does not count \`customers\`, \`users\`, or \`conversations\``);
    }
    const declared =
      DOMAINS_PATTERN.exec(section)?.[1]
        ?.split(',')
        .map((domain) => domain.trim()) ?? [];
    for (const domain of declared) {
      if (SOURCE_DOMAINS.every((candidate) => candidate !== domain)) {
        violations.push(`entry \`${id}\` names the unknown domain \`${domain}\``);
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

/** Returns a lens file's `prefix`, or an empty string when it lacks one. */
function readPrefix(content: string): string {
  const frontmatter: unknown = parse(splitFrontmatter(content).lines.join('\n'));
  return isRecord(frontmatter) && isNonEmptyString(frontmatter['prefix']) ? frontmatter['prefix'] : '';
}

// endregion | Helpers
