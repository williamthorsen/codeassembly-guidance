import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isScalar, isSeq, parseDocument } from 'yaml';

/** The library's content root within the repository, which a deploy exports at the ref. */
export const CONTENT_PATH = 'packages/guidance/content';

/**
 * The collections that every deploy declares ahead of the requested ones: the vetted set, and the unexamined set that
 * holds the rest of the global guidance that users opt into, such as `create-commit`.
 */
const BASE_COLLECTIONS = ['recommended', 'triage'];

/** The name under which the deploy declares the exported library as a source. */
const SOURCE_NAME = 'codeassembly-guidance';

/** What a deploy needs: the ref to export, the skill and collections to add, and where to work. */
export interface DeployOptions {
  repoRoot: string;
  ref: string;
  skill: string;
  collections?: string[] | undefined;
  /** The value that `codeassembly sync --global --harness` takes, such as `claude`. */
  harness: string;
  workDir: string;
  nodePath: string;
}

/** A deployed reference environment. */
export interface Deployment {
  /** The `HOME` that every trial runs in, at the path that the deploy rendered into the guidance. */
  home: string;
  /** A copy of `home` as the deploy left it, from which `restoreHome` resets it. */
  pristine: string;
  sha: string;
}

/** Reports a deploy that could not complete, with the command that failed and its output. */
export class DeployError extends Error {
  override name = 'DeployError';
}

/**
 * Exports the library at `ref`, then deploys it into a scratch `HOME` with the declaration that
 * `codeassembly init --global` writes, plus `BASE_COLLECTIONS`, `skill`, and `collections`, so that every trial
 * starts from the same reference environment. The deploy declares the base collections itself, so that the
 * environment does not depend on which collections `init` declares.
 */
export function deploy(options: DeployOptions): Deployment {
  const sha = run('git', ['-C', options.repoRoot, 'rev-parse', '--verify', `${options.ref}^0`]).trim();
  const exportDir = path.join(options.workDir, 'export');
  const home = path.join(options.workDir, 'home');
  const pristine = path.join(options.workDir, 'home.pristine');
  mkdirSync(exportDir, { recursive: true });
  mkdirSync(home, { recursive: true });

  // The helper bundles are tracked, so the exported tree deploys without a build.
  const archive = execFileSync('git', ['-C', options.repoRoot, 'archive', '--format=tar', sha, CONTENT_PATH], {
    maxBuffer: 1024 * 1024 * 1024,
  });
  execFileSync('tar', ['-x', '-f', '-', '-C', exportDir], { input: archive });

  function codeassembly(args: string[]): void {
    run(options.nodePath, [resolveCodeassemblyBin(), ...args], { cwd: home, env: { ...process.env, HOME: home } });
  }
  codeassembly(['init', '--global']);
  writeFileSync(
    path.join(home, '.agents', 'codeassembly.local.yaml'),
    `sources:\n  - name: ${SOURCE_NAME}\n    path: ${path.join(exportDir, CONTENT_PATH)}\n`,
  );
  const declarationPath = path.join(home, '.agents', 'codeassembly.yaml');
  addToList(declarationPath, 'skills', [options.skill]);
  addToList(declarationPath, 'collections', [...BASE_COLLECTIONS, ...(options.collections ?? [])]);
  // `install` targets only the harnesses whose directory exists under `HOME`, which `sync` creates.
  codeassembly(['sync', '--global', '--harness', options.harness]);
  codeassembly(['install', '--harness', options.harness]);

  cpSync(home, pristine, { recursive: true, verbatimSymlinks: true });
  return { home, pristine, sha };
}

/** Resets a deployment's `HOME` to the state that the deploy left, discarding what a trial wrote. */
export function restoreHome(deployment: Deployment): void {
  rmSync(deployment.home, { recursive: true, force: true });
  cpSync(deployment.pristine, deployment.home, { recursive: true, verbatimSymlinks: true });
}

// region | Helpers

/**
 * Adds each of `names` that the `use` list of `kind` does not already contain to that list in the declaration at
 * `filePath`, keeping its comments.
 */
function addToList(filePath: string, kind: 'collections' | 'skills', names: string[]): void {
  if (names.length === 0) return;
  const document = parseDocument(readFileSync(filePath, 'utf8'));
  for (const name of names) {
    const existing: unknown = document.getIn([kind, 'use']);
    if (existing === undefined) document.setIn([kind, 'use'], [name]);
    else if (!isSeq(existing) || existing.items.every((item) => !isScalar(item) || item.value !== name)) {
      document.addIn([kind, 'use'], name);
    }
  }
  writeFileSync(filePath, document.toString());
}

/** Returns the path of the `codeassembly` CLI that this package depends on. */
function resolveCodeassemblyBin(): string {
  const manifest = fileURLToPath(import.meta.resolve('codeassembly/package.json'));
  return path.join(path.dirname(manifest), 'bin', 'codeassembly.js');
}

/** Runs a command and returns its stdout, throwing a `DeployError` that contains its output when it fails. */
function run(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): string {
  try {
    return execFileSync(command, args, { ...options, encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    const output = error instanceof Error && 'stderr' in error ? String(error.stderr) : '';
    throw new DeployError(`${path.basename(command)} ${args.join(' ')} failed\n${output}`.trimEnd());
  }
}

// endregion | Helpers
