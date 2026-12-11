/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// eslint-disable-next-line n/no-missing-import -- `?raw` is a Vite query, which the rule resolves as part of the subpath.
import skillThroughVite from 'codeassembly-guidance/skills/convert-agent-prompt/SKILL.md?raw';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const AGENT_LOGIC_PACKAGE = 'codeassembly-agent-logic';
const MANIFEST_PATH = fileURLToPath(new URL('../package.json', import.meta.url));
const SKILL_PATH = fileURLToPath(new URL('../content/skills/convert-agent-prompt/SKILL.md', import.meta.url));
const SUBPATH = 'codeassembly-guidance/skills/convert-agent-prompt/SKILL.md';

const require = createRequire(import.meta.url);

describe('convert-agent-prompt skill export', () => {
  it('resolves under Node to the published skill file', () => {
    expect(require.resolve(SUBPATH)).toBe(SKILL_PATH);
  });

  it('resolves under Vite to the skill file contents', () => {
    expect(skillThroughVite).toBe(readFileSync(SKILL_PATH, 'utf8'));
  });

  it.each([
    'codeassembly-guidance/content/skills/convert-agent-prompt/SKILL.md',
    'codeassembly-guidance/skills/revise-prose/SKILL.md',
  ])('refuses the unexported specifier %s', (specifier) => {
    expect(() => require.resolve(specifier)).toThrow(
      expect.objectContaining({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }),
    );
  });
});

describe('convert-agent-prompt SKILL.md', () => {
  const content = readFileSync(SKILL_PATH, 'utf8');
  const standaloneMessage = 'The package publishes this file as a standalone download, so it must stay self-contained';

  it('does not contain an include directive', () => {
    expect(findIncludeDirectives(content), standaloneMessage).toEqual([]);
  });

  it('does not link to another file', () => {
    expect(findFileLinks(content), standaloneMessage).toEqual([]);
  });

  it('does not reference a deployed harness path', () => {
    expect(content.includes('~/.claude'), standaloneMessage).toBe(false);
  });

  it(`runs the ${AGENT_LOGIC_PACKAGE} version that the package declares`, () => {
    const declared = readDeclaredDevVersion(AGENT_LOGIC_PACKAGE);
    const named = findPinnedVersions(content, AGENT_LOGIC_PACKAGE);
    const message =
      `Set every \`${AGENT_LOGIC_PACKAGE}@<version>\` in SKILL.md to ${declared}, the version that package.json ` +
      "declares, and check the skill's procedure against that release's `rules` output and its `convert` and " +
      '`check-coverage` help';

    expect(named.length, message).toBeGreaterThan(0);
    expect(named, message).toEqual(named.map(() => declared));
  });
});

describe('standalone checks', () => {
  it('detect an include directive', () => {
    expect(findIncludeDirectives('text\n  <!-- include: ../_partials/x.md / -->\n')).toHaveLength(1);
  });

  it('detect a link to another file and ignore web links and in-file anchors', () => {
    expect(findFileLinks('[a](../_data/x.md) [b](https://example.com) [c](#section)')).toEqual(['../_data/x.md']);
  });
});

// region | Helpers

/** Returns the version of each `<packageName>@<version>` specifier in `text`. */
function findPinnedVersions(text: string, packageName: string): ReadonlyArray<string> {
  return text
    .matchAll(new RegExp(String.raw`(?<![\w-])${packageName}@([^\s\x60]+)`, 'g'))
    .map((match) => match[1] ?? '')
    .toArray();
}

/** Returns the targets of the Markdown links that name neither a web URL nor an in-file anchor. */
function findFileLinks(text: string): ReadonlyArray<string> {
  return text
    .matchAll(/\]\(([^)\s]+)[^)]*\)/g)
    .map((match) => match[1] ?? '')
    .filter((target) => !/^(?:https?:|#)/.test(target))
    .toArray();
}

/** Returns the lines that the deploy pipeline reads as include directives, per `content/_partials/README.md`. */
function findIncludeDirectives(text: string): ReadonlyArray<string> {
  return text.split('\n').filter((line) => /^\s*<!--\s*include:/.test(line));
}

/** Returns the version at which the guidance package declares `packageName` as a dev dependency. */
function readDeclaredDevVersion(packageName: string): string {
  const manifest = z
    .object({ devDependencies: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')));
  const version = manifest.devDependencies[packageName];
  if (version === undefined) {
    throw new Error(`package.json does not declare ${packageName} as a dev dependency`);
  }
  return version;
}

// endregion | Helpers
