import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { isEnoent, isRecord } from '../../lib/type-guards.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { GIT_STUB, TWG_STUB } from './command-stubs.ts';

/** What one run of the helper printed, and its exit code. */
export interface CliResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

/** The scratch project's directories and the operations that tests run against it. */
export interface CliHarness {
  readonly homeDir: string;
  readCalls: () => Promise<unknown[]>;
  readSubcommands: () => Promise<string[]>;
  runCli: (argv: readonly string[], stubEnv?: Readonly<Record<string, string>>) => Promise<CliResult>;
  runCliWithoutTwg: (argv: readonly string[]) => Promise<CliResult>;
  setUp: () => Promise<void>;
  readonly workDir: string;
  writeGlobalPreferences: (content: string) => Promise<void>;
  writeInput: (name: string, content: string) => Promise<string>;
  writePreferences: (content: string) => Promise<void>;
  writeStub: (name: string, content: string) => Promise<void>;
}

/**
 * Creates a harness that runs the helper's source in a scratch project with `twg` and `git` stand-ins first on
 * `PATH`. `setUp` makes a fresh scratch directory, and each test calls it before any other method.
 */
export function createCliHarness(): CliHarness {
  let workDir = '';
  let projectDir = '';
  let homeDir = '';

  /** Makes the scratch project, its home directory, and the `twg` and `git` stand-ins. */
  async function setUp(): Promise<void> {
    workDir = makeScratchDir('manage-jira-ticket-');
    projectDir = path.join(workDir, 'project');
    homeDir = path.join(workDir, 'home');
    await mkdir(path.join(projectDir, '.agents'), { recursive: true });
    await mkdir(homeDir);
    await writeStub('twg', TWG_STUB);
    await writeStub('git', GIT_STUB);
  }

  /** Reads the calls that the `twg` stand-in recorded, in call order. */
  async function readCalls(): Promise<unknown[]> {
    let log: string;
    try {
      log = await readFile(path.join(workDir, 'calls.log'), 'utf8');
    } catch (error) {
      if (isEnoent(error)) {
        return [];
      }
      throw error;
    }
    return log
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line): unknown => JSON.parse(line));
  }

  /**
   * Reads the commands that the stand-ins recorded, in call order, as the command and its subcommand words up to the
   * first flag, without `jira`: `twg access`, `twg workitem comment query`.
   */
  async function readSubcommands(): Promise<string[]> {
    const calls = await readCalls();
    return calls.map((call) => {
      if (!isRecord(call) || !Array.isArray(call['args']) || typeof call['command'] !== 'string') {
        throw new Error('unexpected stand-in log entry');
      }
      const words: unknown[] = call['args'];
      const end = words.findIndex((word) => typeof word === 'string' && word.startsWith('-'));
      const subcommand = (end === -1 ? words : words.slice(0, end)).filter(
        (word) => word !== 'jira' && !(typeof word === 'string' && /^[A-Z]+-\d+$/.test(word)),
      );
      return [call['command'], ...subcommand.slice(0, 3)].join(' ');
    });
  }

  /** Runs the helper's source from the project directory, with the command stand-ins first on `PATH`. */
  async function runCli(argv: readonly string[], stubEnv: Readonly<Record<string, string>> = {}): Promise<CliResult> {
    return await runCliOnPath(argv, stubEnv, `${workDir}${path.delimiter}${process.env['PATH'] ?? ''}`);
  }

  /** Runs the helper's source with `PATH` holding only the stand-ins other than `twg`, so that no `twg` is found. */
  async function runCliWithoutTwg(argv: readonly string[]): Promise<CliResult> {
    await rm(path.join(workDir, 'twg'));
    return await runCliOnPath(argv, {}, workDir);
  }

  /** Runs the helper's source from the project directory with the given `PATH`. */
  async function runCliOnPath(
    argv: readonly string[],
    stubEnv: Readonly<Record<string, string>>,
    searchPath: string,
  ): Promise<CliResult> {
    const env = {
      ...process.env,
      ...stubEnv,
      HOME: homeDir,
      PATH: searchPath,
      STUB_GIT_TOPLEVEL: projectDir,
      STUB_LOG: path.join(workDir, 'calls.log'),
      STUB_THOR_LOG: path.join(workDir, 'thor.log'),
    };
    try {
      const { stderr, stdout } = await execFileAsync(process.execPath, [CLI_PATH, ...argv], { cwd: projectDir, env });
      return { exitCode: 0, stderr, stdout };
    } catch (error) {
      if (isExecError(error)) {
        return { exitCode: error.code, stderr: error.stderr, stdout: error.stdout };
      }
      throw error;
    }
  }

  /** Writes the stand-in home directory's global preferences file. */
  async function writeGlobalPreferences(content: string): Promise<void> {
    await mkdir(path.join(homeDir, '.agents'), { recursive: true });
    await writeFile(path.join(homeDir, '.agents', 'preferences.yaml'), content);
  }

  /** Writes an input file into the working directory and returns its absolute path. */
  async function writeInput(name: string, content: string): Promise<string> {
    const filePath = path.join(workDir, name);
    await writeFile(filePath, content);
    return filePath;
  }

  /** Writes the project's preferences file. */
  async function writePreferences(content: string): Promise<void> {
    await writeFile(path.join(projectDir, '.agents', 'preferences.yaml'), content);
  }

  /** Writes an executable stand-in for a command into the directory that leads `PATH`. */
  async function writeStub(name: string, content: string): Promise<void> {
    const stubPath = path.join(workDir, name);
    await writeFile(stubPath, content);
    await chmod(stubPath, 0o755);
  }

  return {
    get homeDir() {
      return homeDir;
    },
    readCalls,
    readSubcommands,
    runCli,
    runCliWithoutTwg,
    setUp,
    get workDir() {
      return workDir;
    },
    writeGlobalPreferences,
    writeInput,
    writePreferences,
    writeStub,
  };
}

// region | Helpers

const CLI_PATH = fileURLToPath(new URL('../cli.ts', import.meta.url));

const execFileAsync = promisify(execFile);

/** Returns true for the rejection that `execFile` produces when the child exits non-zero. */
function isExecError(error: unknown): error is CliResult & { code: number } {
  return (
    isRecord(error) &&
    typeof error['code'] === 'number' &&
    typeof error['stderr'] === 'string' &&
    typeof error['stdout'] === 'string'
  );
}

// endregion | Helpers
