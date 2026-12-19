import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { resolveClosure } from 'codeassembly/api';
import { describe, expect, it } from 'vitest';

import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { readContentFile } from '../test-utils/read-content-file.ts';

// `create-ticket` makes every decision and its platform delegates make every platform call, so that a platform is
// added as a delegate rather than as another path through each step.

/** Text that only a platform call or a platform rule contains. */
const PLATFORM_TEXT: ReadonlyArray<string> = ['gh issue', 'acli', 'manage-jira-ticket', 'integrations.jira', 'level-0'];

const DELEGATES: ReadonlyArray<string> = ['create-gh-ticket', 'create-jira-ticket'];

const INTERFACE = 'skills/_partials/ticket-delegate-interface.md';

describe('create-ticket delegation', () => {
  it('keeps platform calls and rules out of the orchestrator', async () => {
    const content = await readContentFile('skills/create-ticket/SKILL.md');
    const found = PLATFORM_TEXT.filter((text) => content.includes(text));

    const message = `Platform text belongs in the platform's delegate; create-ticket contains:\n  ${found.join('\n  ')}`;
    expect(found, message).toEqual([]);
  });

  it.each(['create-ticket', ...DELEGATES])('inlines the delegate interface in %s', async (skill) => {
    const partial = (await readFile(path.join(CONTENT_ROOT, INTERFACE), 'utf8')).trim();
    const content = await readContentFile(`skills/${skill}/SKILL.md`);

    expect(content).toContain(partial);
  });

  it('pulls the GitHub delegate into the closure and leaves the Jira delegate optional', async () => {
    const closure = await resolveClosure(CONTENT_ROOT, { skill: ['create-ticket'] });

    expect(closure.skill).toContain('create-gh-ticket');
    expect(closure.skill).not.toContain('create-jira-ticket');
  });
});
