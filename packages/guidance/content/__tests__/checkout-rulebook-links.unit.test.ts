import { describe, expect, it } from 'vitest';

import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { resolveEveryRulebook } from '../test-utils/resolve-every-rulebook.ts';

// A rulebook rendered into a tracked file is read by an agent that has only the checkout, where a link, a template
// token, or a path into a harness directory names nothing. The body is read with its includes expanded, so a reference
// added to an included partial fails here as well.

/** The rulebooks that a repository may render into a tracked file. */
const CHECKOUT_RULEBOOKS: ReadonlyArray<string> = ['checkout-conventions'];

/** A reference that resolves only where CodeAssembly deploys content, paired with a pattern that matches it. */
const UNSAFE_REFERENCES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'a Markdown link', pattern: /\]\(/ },
  { label: 'a skill or rulebook token', pattern: /\{(?:skill\??|rulebook):/ },
  { label: 'the harness-home token', pattern: /\{harness_home_dir\}/ },
  { label: 'a path into a harness directory', pattern: /~\/\.claude|skills\/_data|_sources\// },
];

const RESOLVED = resolveEveryRulebook(CONTENT_ROOT);

describe('checkout-safe rulebooks', () => {
  it.each(CHECKOUT_RULEBOOKS)('%s does not contain a reference that only a deployment resolves', async (slug) => {
    const rulebook = (await RESOLVED).get(slug);
    if (rulebook === undefined) throw new Error(`The catalog does not contain the rulebook ${slug}`);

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

// endregion | Helpers
