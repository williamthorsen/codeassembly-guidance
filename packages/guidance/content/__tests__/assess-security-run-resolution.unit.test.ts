import { describe, expect, it } from 'vitest';

import { readContentFile } from '../test-utils/read-content-file.ts';

const SKILL = 'skills/assess-security/SKILL.md';

describe('assess-security run resolution', () => {
  it('resumes a named run and a ticket run through locate-run, probing each for writes', async () => {
    const resume = await findLine('2. **Resume.**');

    expect(resume).toContain('`locate-run --run-dir {run dir} --probe-write`');
    expect(resume).toContain('`locate-run --ticket-dir {ticket_dir} --probe-write`');
    expect(resume).toContain('when `writable` is false');
  });

  it('creates the run directory with init-run, recording the brief and leaving a pointer for a run in a KB', async () => {
    const output = await findLine('4. **Output location.**');

    expect(output).toContain('`init-run --run-dir {run dir} --brief {absolute path of the brief}`');
    expect(output).toContain('a run whose `run.json` does not record `brief`');
    expect(output).toContain('`--ticket-dir {ticket_dir} --kb {name} --kb-path {kb.path}`');
    expect(output).toContain('On `run-dir-not-writable`, take the [grant step](#grant-step)');
  });

  it("states that writing the run to the engagement's KB from the ticket's worktree is the normal case", async () => {
    const output = await findLine('4. **Output location.**');

    expect(output).toContain("is the run's normal case, not work in another repository");
  });

  it("writes the grant into the worktree's local settings, before the preflight", async () => {
    const content = await readContentFile(SKILL);
    const grant = content.slice(content.indexOf('#### Grant step'), content.indexOf('### Preflight'));

    expect(grant).toContain('Halt before the preflight');
    expect(grant).toContain('`sandbox.filesystem.allowWrite` in `{repository root}/.claude/settings.local.json`');
  });
});

// region | Helpers

/** Returns the line of the skill that starts with `prefix`. */
async function findLine(prefix: string): Promise<string | undefined> {
  const content = await readContentFile(SKILL);
  return content.split('\n').find((line) => line.startsWith(prefix));
}

// endregion | Helpers
