import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentNotFoundError, type TrialContext } from '../adapter.ts';
import { ClaudeCodeAdapter } from '../claude-code.ts';

const FAKE_CLAUDE = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const FILLER_LINES = 500;

describe(ClaudeCodeAdapter, () => {
  let savedMode: string | undefined;

  beforeEach(() => {
    savedMode = process.env['FAKE_CLAUDE_MODE'];
  });

  afterEach(() => {
    if (savedMode === undefined) delete process.env['FAKE_CLAUDE_MODE'];
    else process.env['FAKE_CLAUDE_MODE'] = savedMode;
    vi.unstubAllEnvs();
  });

  it('places the deployed guidance in the repository', async () => {
    const trial = makeTrial();

    await makeFakeAdapter().prepare(trial);

    expect(existsSync(path.join(trial.repoDir, '.claude', 'skills', 'create-ticket', 'SKILL.md'))).toBe(true);
    expect(readFileSync(path.join(trial.repoDir, '.claude', 'CLAUDE.md'), 'utf8')).toBe('global guidance');
  });

  it('routes commands through the trial shell and reports the outcome', async () => {
    process.env['FAKE_CLAUDE_MODE'] = 'complete';
    vi.stubEnv('FAKE_CLAUDE_FILLER_LINES', String(FILLER_LINES));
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
    const streamLines = readFileSync(path.join(trial.trialDir, 'stream.jsonl'), 'utf8').trimEnd().split('\n');
    // The init line, the filler, the final assistant message, and the result.
    expect(streamLines).toHaveLength(FILLER_LINES + 3);
    expect(streamLines.at(-1)).toContain('"type":"result"');
    const stderrLines = readFileSync(path.join(trial.trialDir, 'stderr.txt'), 'utf8').trimEnd().split('\n');
    expect(stderrLines).toHaveLength(FILLER_LINES);
    expect(stderrLines.at(-1)).toBe(`stderr line ${FILLER_LINES - 1}`);
  });

  it('reports a run that fails to spawn once its trial files exist', async () => {
    const baseTrial = makeTrial();
    const trial = { ...baseTrial, repoDir: path.join(baseTrial.trialDir, 'missing-repo') };

    const outcome = await makeFakeAdapter().run(trial, { maxTurns: 3, timeoutSeconds: 5 });

    expect(outcome.endReason).toBe('harness-error');
    expect(outcome.error).toContain('ENOENT');
    expect(existsSync(path.join(trial.trialDir, 'stream.jsonl'))).toBe(true);
    expect(existsSync(path.join(trial.trialDir, 'stderr.txt'))).toBe(true);
  });

  it("runs the real binary past a terminal's shim and without the terminal's variables", async () => {
    process.env['FAKE_CLAUDE_MODE'] = 'complete';
    const { shimMarker, searchPath } = makeShimmedPath();
    vi.stubEnv('PATH', searchPath);
    vi.stubEnv('CMUX_SURFACE_ID', 'surface');
    const trial = makeTrial();

    const outcome = await new ClaudeCodeAdapter().run(trial, { maxTurns: 5, timeoutSeconds: 20 });

    expect(outcome).toMatchObject({ endReason: 'completed', harnessVersion: '9.9.9' });
    expect(outcome.finalText).toContain('cmux=[]');
    expect(existsSync(shimMarker)).toBe(false);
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

/**
 * Creates a `PATH` whose first entry is a cmux shim directory holding a `claude` that records its run and fails, and
 * whose second holds a `claude` that runs the fake.
 */
function makeShimmedPath(): { shimMarker: string; searchPath: string } {
  const { dir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-shim-' }));
  const shimDir = path.join(dir, 'cmux-cli-shims', 'surface');
  const realDir = path.join(dir, 'bin');
  const shimMarker = path.join(dir, 'shim-ran');
  writeExecutable(path.join(shimDir, 'claude'), `#!/bin/sh\ntouch '${shimMarker}'\nexit 1\n`);
  writeExecutable(path.join(realDir, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${FAKE_CLAUDE}' "$@"\n`);
  return { shimMarker, searchPath: [shimDir, realDir].join(path.delimiter) };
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

/** Writes an executable file, creating its directory. */
function writeExecutable(filePath: string, content: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
  chmodSync(filePath, 0o755);
}

// endregion | Helpers
