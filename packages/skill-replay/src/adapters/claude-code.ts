import { execFile, spawn } from 'node:child_process';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { promisify } from 'node:util';

import { withoutTerminalIntegrations } from '../core/agent-env.ts';
import {
  AgentNotFoundError,
  type HarnessAdapter,
  type TrialContext,
  type TrialLimits,
  type TrialOutcome,
} from './adapter.ts';
import { StreamReader } from './claude-code-stream.ts';

/** The tools that a trial denies, because a scenario's world ends at the stubs. */
const DISALLOWED_TOOLS = ['WebFetch', 'WebSearch'];

/** Runs trials with Claude Code's headless mode. */
export class ClaudeCodeAdapter implements HarnessAdapter {
  readonly name = 'claude-code';
  readonly codeassemblyHarness = 'claude';
  private readonly command: string;
  private readonly leadingArgs: ReadonlyArray<string>;
  private version: Promise<string | undefined> | undefined;

  /** Takes the command that launches Claude Code and any arguments before its own, which a test replaces. */
  constructor(command = 'claude', leadingArgs: ReadonlyArray<string> = []) {
    this.command = command;
    this.leadingArgs = leadingArgs;
  }

  /**
   * Places the deployed skills, subagents, and global guidance in the repository's `.claude/`, the only place that
   * `--setting-sources project` loads them from.
   */
  prepare(trial: TrialContext): Promise<void> {
    const source = path.join(trial.home, '.claude');
    const target = path.join(trial.repoDir, '.claude');
    mkdirSync(target, { recursive: true });
    for (const name of ['skills', 'agents']) {
      if (existsSync(path.join(source, name))) symlinkSync(path.join(source, name), path.join(target, name));
    }
    copyFileSync(path.join(source, 'CLAUDE.md'), path.join(target, 'CLAUDE.md'));
    return Promise.resolve();
  }

  /** Runs the prompt with `claude -p`, writing the raw stream to the trial directory as it arrives. */
  async run(trial: TrialContext, limits: TrialLimits): Promise<TrialOutcome> {
    const harnessVersion = await this.readVersion();
    const mcpConfig = path.join(trial.trialDir, 'mcp.json');
    writeFileSync(mcpConfig, JSON.stringify({ mcpServers: {} }));
    const args = [
      '-p',
      trial.prompt,
      '--setting-sources',
      'project',
      '--output-format',
      'stream-json',
      '--verbose',
      '--strict-mcp-config',
      '--mcp-config',
      mcpConfig,
      '--no-session-persistence',
      // A headless run cannot answer a permission prompt; the trial shell and scratch `HOME` contain the commands.
      '--permission-mode',
      'bypassPermissions',
      '--disallowedTools',
      DISALLOWED_TOOLS.join(','),
      ...(trial.model === undefined ? [] : ['--model', trial.model]),
    ];
    const env = {
      ...withoutTerminalIntegrations(process.env),
      CLAUDE_CODE_SHELL_PREFIX: trial.shellPath,
      SHELL: trial.bashPath,
    };

    const { reader, endReason, spawnError } = await this.spawnBounded(args, env, trial, limits);
    const summary = reader.summarize();
    const base = { finalText: summary.finalText, turns: summary.turns, model: summary.model, harnessVersion };
    if (endReason !== undefined) return { ...base, endReason, costUsd: summary.costUsd };
    if (spawnError !== undefined) return { ...base, endReason: 'harness-error', error: spawnError };
    if (!summary.succeeded)
      return { ...base, endReason: 'harness-error', costUsd: summary.costUsd, error: summary.error };
    return { ...base, endReason: 'completed', costUsd: summary.costUsd };
  }

  /** Returns the harness's version, read once from `claude --version`. */
  private async readVersion(): Promise<string | undefined> {
    this.version ??= this.queryVersion();
    return this.version;
  }

  /** Runs `claude --version` and returns its version number. */
  private async queryVersion(): Promise<string | undefined> {
    try {
      const { stdout } = await promisify(execFile)(this.command, [...this.leadingArgs, '--version'], {
        encoding: 'utf8',
        env: withoutTerminalIntegrations(process.env),
      });
      return stdout.trim().split(/\s+/u, 1)[0];
    } catch (error) {
      if (isEnoent(error)) throw new AgentNotFoundError(`${this.command} is not installed or not on PATH`);
      return undefined;
    }
  }

  /**
   * Spawns the harness, killing it past the turn limit or the timeout, and resolves once it exits and its trial files
   * are written.
   */
  private async spawnBounded(
    args: string[],
    env: NodeJS.ProcessEnv,
    trial: TrialContext,
    limits: TrialLimits,
  ): Promise<{ reader: StreamReader; endReason?: 'turn-limit' | 'timeout'; spawnError?: string }> {
    const reader = new StreamReader();
    const stream = createWriteStream(path.join(trial.trialDir, 'stream.jsonl'));
    const stderr = createWriteStream(path.join(trial.trialDir, 'stderr.txt'));
    // Listen from the start, so that a write error is the run's rejection rather than an unhandled `error` event.
    let writeError: Error | undefined;
    for (const file of [stream, stderr]) {
      file.on('error', (error) => {
        writeError ??= error;
      });
    }
    const child = spawn(this.command, [...this.leadingArgs, ...args], {
      cwd: trial.repoDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let endReason: 'turn-limit' | 'timeout' | undefined;
    const timer = setTimeout(() => {
      endReason ??= 'timeout';
      child.kill('SIGTERM');
    }, limits.timeoutSeconds * 1000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stream.write(chunk);
      reader.push(chunk);
      if (!(reader.turns > limits.maxTurns && endReason === undefined)) {
        return;
      }

      endReason = 'turn-limit';
      child.kill('SIGTERM');
    });
    child.stderr.pipe(stderr);

    let spawnError: string | undefined;
    child.on('error', (error) => {
      spawnError ??= error.message;
    });
    // Node emits `close` after a spawn error too, once the stdio streams close; the stderr pipe has then ended its
    // file.
    await new Promise<void>((resolve) => child.on('close', () => resolve()));
    clearTimeout(timer);
    stream.end();
    if (writeError !== undefined) throw writeError;
    await Promise.all([finished(stream), finished(stderr)]);
    return {
      reader,
      ...(endReason !== undefined && { endReason }),
      ...(spawnError !== undefined && { spawnError }),
    };
  }
}

// region | Helpers

/** Reports whether an error is a spawn's "no such file". */
function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

// endregion | Helpers
