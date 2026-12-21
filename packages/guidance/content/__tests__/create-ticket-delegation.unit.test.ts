import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { resolveClosure } from 'codeassembly/api';
import { describe, expect, it } from 'vitest';

import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { readContentFile } from '../test-utils/read-content-file.ts';
import { splitFrontmatter } from '../test-utils/split-frontmatter.ts';

// `create-ticket` makes every decision and its platform delegates make every platform call, so that a platform is
// added as a delegate rather than as another path through each step.

/** Text that only a platform call or a platform rule contains. */
const PLATFORM_TEXT: ReadonlyArray<string> = [
  'gh issue',
  'acli',
  'manage-jira-ticket',
  'integrations.jira',
  'integrations.linear',
  'level-0',
  'save_issue',
];

/** Each delegate with the platform that it declares for the `ticket-creation` slot. */
const DELEGATES: ReadonlyArray<[string, string]> = [
  ['create-gh-ticket', 'github'],
  ['create-jira-ticket', 'jira'],
  ['create-linear-ticket', 'linear'],
];

const INTERFACE = 'skills/_partials/ticket-delegate-interface.md';

describe('create-ticket delegation', () => {
  it('keeps platform calls and rules out of the orchestrator', async () => {
    const content = await readContentFile('skills/create-ticket/SKILL.md');
    const found = PLATFORM_TEXT.filter((text) => content.includes(text));

    const message = `Platform text belongs in the platform's delegate; create-ticket contains:\n  ${found.join('\n  ')}`;
    expect(found, message).toEqual([]);
  });

  it('names its delegates only through the delegate slot', async () => {
    const { body } = splitFrontmatter(await readContentFile('skills/create-ticket/SKILL.md'));

    expect(body).toContain('<!-- delegate-slot: ticket-creation [');
    expect(body).not.toMatch(/create-[a-z]+-ticket/);
  });

  it.each(DELEGATES)('declares %s as the %s delegate of the ticket-creation slot', async (skill, platform) => {
    const { lines } = splitFrontmatter(await readContentFile(`skills/${skill}/SKILL.md`));

    expect(lines).toEqual(expect.arrayContaining(['delegate:', '  slot: ticket-creation', `  platform: ${platform}`]));
  });

  it.each(['create-ticket', ...DELEGATES.map(([skill]) => skill)])(
    'inlines the delegate interface in %s',
    async (skill) => {
      const partial = (await readFile(path.join(CONTENT_ROOT, INTERFACE), 'utf8')).trim();
      const content = await readContentFile(`skills/${skill}/SKILL.md`);

      expect(content).toContain(partial);
    },
  );

  it.each(['create', 'relate', 'comment'])(
    'makes the GitHub call of the %s part through the helper',
    async (subcommand) => {
      const content = await readFile(path.join(CONTENT_ROOT, 'skills/create-gh-ticket/SKILL.md'), 'utf8');
      const blocks = content
        .matchAll(/^```bash\n([\s\S]*?)^```$/gm)
        .map(([, block = '']) => block.trim())
        .toArray();

      expect(blocks.filter((block) => block.includes(`create-gh-ticket.mjs ${subcommand} `))).toHaveLength(1);
      expect(blocks.filter((block) => /^gh |\bgh (?:api|issue|label)\b/m.test(block))).toEqual([]);
    },
  );

  it('pulls the GitHub delegate into the closure and leaves the other delegates to their collections', async () => {
    const closure = await resolveClosure(CONTENT_ROOT, { skill: ['create-ticket'] });

    expect(closure.skill).toContain('create-gh-ticket');
    expect(closure.skill).not.toContain('create-jira-ticket');
    expect(closure.skill).not.toContain('create-linear-ticket');
  });
});
