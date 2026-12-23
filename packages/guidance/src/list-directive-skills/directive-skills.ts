/** Finds the deployed skills to which `start-ticket` may route a ticket's directive. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { isMissingFile, isRecord } from '../lib/type-guards.ts';

/** The frontmatter key by which a skill's author states whether the skill publishes the branch. */
export const DECLARATION_KEY = 'publishes-branch';

/** A deployed skill whose frontmatter declares that it does not publish the branch. */
export interface DirectiveSkill {
  /** The name under which the harness lists the skill. */
  name: string;
  /** The absolute path of the deployed `SKILL.md`. */
  path: string;
}

/** What a scan of the deployed skills found. */
export interface DirectiveSkills {
  /** The declaring skills, ordered by name. */
  skills: DirectiveSkill[];
  /** Every skills directory in which the scan looked, in precedence order, whether or not it exists. */
  searched: string[];
  /** Each `SKILL.md` whose frontmatter is absent or is not a YAML mapping. */
  unreadable: string[];
}

/**
 * Lists the skills, across the harness's deploy scopes, whose frontmatter sets `publishes-branch` to the boolean
 * `false`. The scopes are the project's harness directory, `harnessDir` itself, and the home harness directory, in
 * that order, and the first scope that contains a skill's name decides for that name.
 */
export function listDirectiveSkills(input: {
  harnessDir: string;
  home: string;
  /** The working tree's root, or undefined outside a repository, where the project scope does not exist. */
  projectRoot: string | undefined;
}): DirectiveSkills {
  const harnessDir = path.resolve(input.harnessDir);
  const harnessName = path.basename(harnessDir);
  const scopes = [
    ...(input.projectRoot === undefined ? [] : [path.join(input.projectRoot, harnessName)]),
    harnessDir,
    path.join(input.home, harnessName),
  ];
  const searched = [...new Set(scopes.map((scope) => path.join(scope, 'skills')))];

  const declarations = new Map<string, DirectiveSkill | null>();
  const unreadable: string[] = [];
  for (const skillsDir of searched) {
    for (const skillPath of listSkillFiles(skillsDir)) {
      const frontmatter = readFrontmatter(skillPath);
      if (frontmatter === undefined) {
        unreadable.push(skillPath);
        continue;
      }
      const declaredName = frontmatter['name'];
      const name =
        typeof declaredName === 'string' && declaredName !== '' ? declaredName : path.basename(path.dirname(skillPath));
      if (!declarations.has(name)) {
        declarations.set(name, frontmatter[DECLARATION_KEY] === false ? { name, path: skillPath } : null);
      }
    }
  }

  const skills = declarations
    .values()
    .filter((skill) => skill !== null)
    .toArray()
    .toSorted((left, right) => left.name.localeCompare(right.name));
  return { skills, searched, unreadable };
}

// region | Helpers

/** Returns the `SKILL.md` of each skill directory under `skillsDir`, ordered by path, or none when it is absent. */
function listSkillFiles(skillsDir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(skillsDir);
  } catch (error) {
    if (isMissingFile(error)) {
      return [];
    }
    throw error;
  }
  // Skip `_sources`, `_data`, and the other support directories, which never contain a skill.
  return entries
    .filter((entry) => !entry.startsWith('_') && !entry.startsWith('.'))
    .toSorted()
    .map((entry) => path.join(skillsDir, entry, 'SKILL.md'))
    .filter((skillPath) => readOptionalFile(skillPath) !== undefined);
}

/** Returns the mapping in a `SKILL.md` file's frontmatter, or undefined when the file does not open with one. */
function readFrontmatter(skillPath: string): Record<string, unknown> | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(readOptionalFile(skillPath) ?? '');
  if (match === null) {
    return undefined;
  }
  try {
    const parsed: unknown = parseYaml(match[1] ?? '');
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Returns a file's text, or undefined when the file is absent. */
function readOptionalFile(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
}

// endregion | Helpers
