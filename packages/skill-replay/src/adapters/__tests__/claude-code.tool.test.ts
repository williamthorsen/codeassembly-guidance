import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentNotFoundError, type TrialContext } from '../adapter.ts';
import { ClaudeCodeAdapter } from '../claude-code.ts';

const FAKE_CLAUDE = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

describe(ClaudeCodeAdapter, () => {
  let savedMode: string | undefined;

  beforeEach(() => {
    savedMode = process.env['FAKE_CLAUDE_MODE'];
  });

  afterEach(() => {
    if (savedMode === undefined) delete process.env['FAKE_CLAUDE_MODE'];
    else process.env['FAKE_CLAUDE_MODE'] = savedMode;
  });

  it('places the deployed guidance in the repository', async () => {
    const trial = makeTrial();

    await makeFakeAdapter().prepare(trial);

    expect(existsSync(path.join(trial.repoDir, '.claude', 'skills', 'create-ticket', 'SKILL.md'))).toBe(true);
    expect(readFileSync(path.join(trial.repoDir, '.claude', 'CLAUDE.md'), 'utf8')).toBe('global guidance');
  });

  it('routes commands through the trial shell and reports the outcome', async () => {
    process.env['FAKE_CLAUDE_MODE'] = 'complete';
    const trial = makeTrial();

    const outcome = await makeFakeAdapter().run(trial, { maxTurns: 5, timeoutSeconds: 20 });

    expect(outcome).toMatchObject({
      endReason: 'completed',
      turns: 1,
      model: 'fake-model',
      costUsd: 0.5,
      harnessVersion: '9.9.9',
    });
    expect(outcome.finalText).toContain(`prefix=${trial.shellPath} shell=${trial.bashPath}`);
    expect(outcome.finalText).toContain('--setting-sources project');
    expect(readFileSync(path.join(trial.trialDir, 'stream.jsonl'), 'utf8')).toContain('"type":"result"');
  });

  it('kills a run past the turn limit', async () => {
    process.env['FAKE_CLAUDE_MODE'] = 'chatty';

    const outcome = await makeFakeAdapter().run(makeTrial(), { maxTurns: 3, timeoutSeconds: 20 });

    expect(outcome).toMatchObject({ endReason: 'turn-limit' });
    expect(outcome.turns).toBeGreaterThan(3);
  });

  it('kills a run past the timeout', async () => {
    process.env['FAKE_CLAUDE_MODE'] = 'hang';

    const outcome = await makeFakeAdapter().run(makeTrial(), { maxTurns: 3, timeoutSeconds: 1 });

    expect(outcome.endReason).toBe('timeout');
  });

  it('reports a harness that is not installed', async () => {
    const adapter = new ClaudeCodeAdapter('skill-replay-no-such-agent');

    await expect(adapter.run(makeTrial(), { maxTurns: 3, timeoutSeconds: 5 })).rejects.toThrow(AgentNotFoundError);
  });
});

// region | Helpers

/** Returns an adapter that runs the fake `claude` under this test's `node`. */
function makeFakeAdapter(): ClaudeCodeAdapter {
  return new ClaudeCodeAdapter(process.execPath, [FAKE_CLAUDE]);
}

/** Creates a trial whose home contains a deployed skill and global guidance. */
function makeTrial(): TrialContext {
  const { dir } = disposeOnTestFinished(
    createTempTree(
      {
        'home/.claude/skills/create-ticket/SKILL.md': 'skill',
        'home/.claude/CLAUDE.md': 'global guidance',
        'repo/README.md': 'repo',
      },
      { prefix: 'skill-replay-adapter-' },
    ),
  );
  const trialDir = path.join(dir, 'trial');
  mkdirSync(trialDir);
  const shellPath = path.join(dir, 'trial-shell.sh');
  writeFileSync(shellPath, '#!/bin/sh\n');
  return {
    repoDir: path.join(dir, 'repo'),
    home: path.join(dir, 'home'),
    shellPath,
    bashPath: '/bin/bash',
    prompt: '/create-ticket Add a widget export',
    trialDir,
  };
}

// endregion | Helpers
