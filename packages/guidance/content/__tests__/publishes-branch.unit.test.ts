import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { listCatalog, readArtifact } from 'codeassembly/api';
import { describe, expect, it } from 'vitest';

import { listDirectiveSkills } from '../../src/list-directive-skills/directive-skills.ts';
import { makeScratchDir } from '../../src/test-utils/make-scratch-dir.ts';
import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { renderLibrary } from '../test-utils/rendered-library.ts';

// A skill that declares `publishes-branch: false` is one to which `start-ticket` routes a ticket's directive without
// asking, on its author's word. The declaration is checked here against the skill's own source. References are not
// followed: A skill names other skills as later steps without directing them, so a chain of names ends at a
// publishing skill from most of the library. Includes are not expanded either: A shared partial names publishing
// commands as examples.

/**
 * The skills to which `start-ticket` routes a ticket's directive: the assessment skills, the prose sweep, and the
 * streamline review.
 */
const DIRECTIVE_SKILLS = [
  'analyze-performance',
  'assess-code-health',
  'assess-customer-insights',
  'assess-security',
  'assess-usability',
  'revise-prose',
  'streamline-guidance',
  'triage-spike-findings',
];

/** The library's skills whose work is to open or merge a pull request. */
const PUBLISHING_SKILLS = new Set(['create-gh-pr', 'create-pr', 'merge-gh-pr', 'merge-pr']);

/** Command text that pushes a branch, opens a pull request, or merges one. */
const PUBLISHING_COMMAND = /\bgit push\b|\bgh pr (?:create|merge)\b/;

describe('the publishes-branch declaration', () => {
  it('is made by exactly the directive skills', async () => {
    const declaring = await listDeclaringSkills();

    expect(declaring.map((skill) => skill.slug)).toEqual(DIRECTIVE_SKILLS);
  });

  it('reaches the deployed skills, where the helper of `start-ticket` reads it', async () => {
    const harnessDir = path.join(makeScratchDir('publishes-branch-'), '.claude');
    const deployedSkills = Object.entries(await renderLibrary('claude')).filter(([deployedPath]) =>
      /^skills\/[^/]+\/SKILL\.md$/.test(deployedPath),
    );
    for (const [deployedPath, entry] of deployedSkills) {
      mkdirSync(path.dirname(path.join(harnessDir, deployedPath)), { recursive: true });
      writeFileSync(path.join(harnessDir, deployedPath), entry.content);
    }

    const result = listDirectiveSkills({ harnessDir, home: path.dirname(harnessDir), projectRoot: undefined });

    expect(result.skills.map((skill) => skill.name)).toEqual(DIRECTIVE_SKILLS);
    expect(result.unreadable).toEqual([]);
  });

  it('is made only by a skill whose own body does not publish the branch', async () => {
    const violations = (await listDeclaringSkills()).flatMap((skill) => [
      ...(PUBLISHING_COMMAND.test(skill.content) ? [`${skill.slug} contains a publishing command`] : []),
      ...skill.references
        .filter((reference) => PUBLISHING_SKILLS.has(reference))
        .map((reference) => `${skill.slug} names ${reference}`),
    ]);

    expect(violations).toEqual([]);
  });

  it('finds a publishing command and a publishing skill in the skills that publish', async () => {
    const createPullRequest = await readSkill('create-gh-pr');
    const mergePullRequest = await readSkill('merge-pr');

    expect(createPullRequest.content).toMatch(PUBLISHING_COMMAND);
    expect(mergePullRequest.references.filter((reference) => PUBLISHING_SKILLS.has(reference))).not.toEqual([]);
  });
});

// region | Helpers

/** A skill's source file, with the skills that its frontmatter and its body name. */
interface SkillSource {
  readonly slug: string;
  readonly declaration: unknown;
  readonly content: string;
  readonly references: readonly string[];
}

/** Returns the library's skills that declare `publishes-branch: false`, ordered by slug. */
async function listDeclaringSkills(): Promise<SkillSource[]> {
  const { skill } = await listCatalog(CONTENT_ROOT);
  const sources = await Promise.all(skill.map((slug) => readSkill(slug)));
  return sources.filter((source) => source.declaration === false).toSorted((a, b) => a.slug.localeCompare(b.slug));
}

/** Reads one skill with the skills that its invocation tokens and its `dependencies.skills` name. */
async function readSkill(slug: string): Promise<SkillSource> {
  const { frontmatter } = await readArtifact(CONTENT_ROOT, 'skill', slug);
  const content = await readFile(path.join(CONTENT_ROOT, 'skills', slug, 'SKILL.md'), 'utf8');
  const tokens = content
    .matchAll(/\{skill\??:([a-z0-9-]+)\}/g)
    .map((match) => match[1] ?? '')
    .toArray();
  const dependencies: unknown = frontmatter['dependencies'];
  const declared: unknown =
    typeof dependencies === 'object' && dependencies !== null && 'skills' in dependencies ? dependencies.skills : [];
  const names = Array.isArray(declared) ? declared.filter((name): name is string => typeof name === 'string') : [];
  return { slug, declaration: frontmatter['publishes-branch'], content, references: [...tokens, ...names] };
}

// endregion | Helpers
