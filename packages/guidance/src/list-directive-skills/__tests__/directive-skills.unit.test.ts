import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { listDirectiveSkills } from '../directive-skills.ts';

describe(listDirectiveSkills, () => {
  let root: string;
  let home: string;
  let projectRoot: string;

  beforeEach(() => {
    root = makeScratchDir('directive-skills-');
    home = path.join(root, 'home');
    projectRoot = path.join(root, 'project');
  });

  it('lists a skill that declares the boolean false, with the path of its SKILL.md', () => {
    const skillPath = deploySkill(home, 'audit-licenses', 'name: audit-licenses\npublishes-branch: false');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot: undefined });

    expect(result.skills).toEqual([{ name: 'audit-licenses', path: skillPath }]);
    expect(result.unreadable).toEqual([]);
  });

  it.each([
    ['an absent key', 'name: subject'],
    ['true', 'name: subject\npublishes-branch: true'],
    ['the string "false"', 'name: subject\npublishes-branch: "false"'],
    ['null', 'name: subject\npublishes-branch:'],
  ])('does not list a skill that declares %s', (_label, frontmatter) => {
    deploySkill(home, 'subject', frontmatter);

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot: undefined });

    expect(result.skills).toEqual([]);
    expect(result.unreadable).toEqual([]);
  });

  it('reports a SKILL.md whose frontmatter is malformed or absent, and lists the others', () => {
    deploySkill(home, 'declaring', 'name: declaring\npublishes-branch: false');
    const malformed = deploySkill(home, 'malformed', 'name: [unclosed\npublishes-branch: false');
    const bare = path.join(home, '.claude', 'skills', 'bare', 'SKILL.md');
    mkdirSync(path.dirname(bare), { recursive: true });
    writeFileSync(bare, '# Bare\n\npublishes-branch: false\n');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot: undefined });

    expect(result.skills.map((skill) => skill.name)).toEqual(['declaring']);
    expect(result.unreadable).toEqual([bare, malformed]);
  });

  it('names a skill by its directory when the frontmatter does not contain a name', () => {
    deploySkill(home, 'unnamed', 'publishes-branch: false');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot: undefined });

    expect(result.skills.map((skill) => skill.name)).toEqual(['unnamed']);
  });

  it('searches the project scope, the given directory, and the home scope, each once', () => {
    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot });

    expect(result.searched).toEqual([
      path.join(projectRoot, '.claude', 'skills'),
      path.join(home, '.claude', 'skills'),
    ]);
    expect(result.skills).toEqual([]);
  });

  it('derives the home scope when the given directory is the project scope', () => {
    deploySkill(home, 'home-skill', 'name: home-skill\npublishes-branch: false');
    deploySkill(projectRoot, 'project-skill', 'name: project-skill\npublishes-branch: false');

    const result = listDirectiveSkills({ harnessDir: path.join(projectRoot, '.claude'), home, projectRoot });

    expect(result.skills.map((skill) => skill.name)).toEqual(['home-skill', 'project-skill']);
  });

  it.each([
    ['the home scope', 'home'],
    ['the project scope', 'project'],
  ])('does not list a name whose copy in %s does not declare the key', (_label, undeclaring) => {
    deploySkill(home, 'shared', undeclaring === 'home' ? 'name: shared' : 'name: shared\npublishes-branch: false');
    deploySkill(
      projectRoot,
      'shared',
      undeclaring === 'project' ? 'name: shared' : 'name: shared\npublishes-branch: false',
    );

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot });

    expect(result.skills).toEqual([]);
  });

  it('lists a name once, by its first searched copy, when every copy declares the key', () => {
    deploySkill(home, 'shared', 'name: shared\npublishes-branch: false');
    const projectCopy = deploySkill(projectRoot, 'shared', 'name: shared\npublishes-branch: false');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot });

    expect(result.skills).toEqual([{ name: 'shared', path: projectCopy }]);
  });

  it('does not list a name that an unreadable or differently named copy could run under', () => {
    deploySkill(home, 'shared', 'name: shared\npublishes-branch: false');
    deploySkill(projectRoot, 'shared', 'name: [unclosed');
    deploySkill(home, 'renamed', 'name: renamed\npublishes-branch: false');
    deploySkill(projectRoot, 'renamed', 'name: other-name');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot });

    expect(result.skills).toEqual([]);
  });

  it('skips the support directories beside the skills', () => {
    deploySkill(home, '_sources', 'name: sources\npublishes-branch: false');

    const result = listDirectiveSkills({ harnessDir: path.join(home, '.claude'), home, projectRoot: undefined });

    expect(result.skills).toEqual([]);
  });
});

// region | Helpers

/** Writes a `SKILL.md` with the given frontmatter under a scope's `.claude/skills/` and returns its path. */
function deploySkill(scope: string, directory: string, frontmatter: string): string {
  const skillPath = path.join(scope, '.claude', 'skills', directory, 'SKILL.md');
  mkdirSync(path.dirname(skillPath), { recursive: true });
  writeFileSync(skillPath, `---\n${frontmatter}\n---\n\n# Skill\n`);
  return skillPath;
}

// endregion | Helpers
