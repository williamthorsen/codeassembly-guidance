import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import { isRecord } from '../../src/lib/type-guards.ts';
import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { resolveEveryRulebook } from '../test-utils/resolve-every-rulebook.ts';

// A rulebook rendered into a tracked file is read by an agent that has only the checkout, where a link, a template
// token, or a path into a harness directory names nothing. The body is read with its includes expanded, so a reference
// added to an included partial fails here as well.

/** This repository's committed declaration, whose `tracked-guidance` names the rulebooks rendered into tracked files. */
const DECLARATION_URL = new URL('../../../../.agents/codeassembly.yaml', import.meta.url);

/** A reference that resolves only where CodeAssembly deploys content, paired with a pattern that matches it. */
const UNSAFE_REFERENCES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'a Markdown link', pattern: /\]\(/ },
  { label: 'a skill or rulebook token', pattern: /\{(?:skill\??|rulebook):/ },
  { label: 'the harness-home token', pattern: /\{harness_home_dir\}/ },
  { label: 'a path into a harness directory', pattern: /~\/\.claude|skills\/_data|_sources\// },
];

const RESOLVED = resolveEveryRulebook(CONTENT_ROOT);
const TRACKED_RULEBOOKS = readTrackedRulebooks();

describe('tracked-guidance rulebooks', () => {
  it('include a library rulebook', async () => {
    const resolved = await RESOLVED;

    expect(TRACKED_RULEBOOKS.filter((slug) => resolved.has(slug))).not.toEqual([]);
  });

  it.each(TRACKED_RULEBOOKS)('%s does not contain a reference that only a deployment resolves', async (slug) => {
    // A rulebook from the repository's own source is checked by `sync` alone.
    const rulebook = (await RESOLVED).get(slug);
    if (rulebook === undefined) return;

    const found = listUnsafeReferences(rulebook.body);
    const message =
      `${slug} is rendered into a repository's tracked files, where an agent reads it without any deployed file. ` +
      `Its expanded body contains:\n  ${found.join('\n  ')}`;
    expect(found, message).toEqual([]);
  });
});

describe(listUnsafeReferences, () => {
  it.each([
    ['[the spec](../_data/spec.md)', 'a Markdown link'],
    ['[docs](https://example.com)', 'a Markdown link'],
    ['{skill:create-commit}', 'a skill or rulebook token'],
    ['{skill?:create-commit}', 'a skill or rulebook token'],
    ['{rulebook:commit-conventions}', 'a skill or rulebook token'],
    ['`{harness_home_dir}/scripts/x.mjs`', 'the harness-home token'],
    ['`~/.claude/scripts/x.mjs`', 'a path into a harness directory'],
    ['`skills/_data/work-types.json`', 'a path into a harness directory'],
  ])('reports %s', (text, label) => {
    expect(listUnsafeReferences(`Before ${text} after.\n`)).toStrictEqual([`${label}: Before ${text} after.`]);
  });

  it('accepts a repository path and plain prose', () => {
    expect(listUnsafeReferences('Read `.agents/preferences.yaml` at the repository root.\n')).toStrictEqual([]);
  });
});

// region | Helpers

/** Lists each line of `body` that contains an unsafe reference, prefixed with the kind of reference that it contains. */
function listUnsafeReferences(body: string): string[] {
  return body
    .split('\n')
    .flatMap((line) =>
      UNSAFE_REFERENCES.filter(({ pattern }) => pattern.test(line)).map(({ label }) => `${label}: ${line.trim()}`),
    );
}

/** Reads the slugs that the declaration's `tracked-guidance` entries name, in order and without duplicates. */
function readTrackedRulebooks(): string[] {
  const declaration: unknown = parseYaml(readFileSync(DECLARATION_URL, 'utf8'));
  const entries = isRecord(declaration) ? declaration['tracked-guidance'] : undefined;
  if (!Array.isArray(entries)) return [];
  const slugs = entries.flatMap((entry: unknown) => {
    const rulebooks = isRecord(entry) ? entry['rulebooks'] : undefined;
    return Array.isArray(rulebooks) ? rulebooks.filter((slug: unknown) => typeof slug === 'string') : [];
  });
  return [...new Set(slugs)];
}

// endregion | Helpers
