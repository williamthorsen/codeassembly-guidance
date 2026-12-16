import { spawnSync } from 'node:child_process';

import { isEnoent } from '../lib/type-guards.ts';
import {
  type CloneContext,
  isPrepared,
  LOCAL_FILES,
  type PrepareResult,
  readExclude,
  readState,
  writeFile,
  writeLocal,
} from './clone-context.ts';
import { mergeExcludes, serializeState } from './merge-local-files.ts';

/** The outcome of running `codeassembly sync` in the clone. */
export interface SyncRun {
  status: number | null;
  stderr: string;
  missing: boolean;
}

/** Runs `codeassembly sync --harness claude` in the clone, reporting a missing command rather than throwing. */
export function runCodeassemblySync(cloneDir: string): SyncRun {
  const result = spawnSync('codeassembly', ['sync', '--harness', 'claude'], { cwd: cloneDir, encoding: 'utf8' });
  const missing = isEnoent(result.error);
  if (result.error !== undefined && !missing) {
    throw result.error;
  }
  return { status: result.status, stderr: result.stderr, missing };
}

/** Runs `codeassembly sync` in the clone and excludes the paths that it creates. */
export function runSync(context: CloneContext, run: (cloneDir: string) => SyncRun): PrepareResult {
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  if (!isPrepared(context)) {
    return {
      ok: false,
      error: 'not-applied',
      message: 'run apply before sync, so that the clone declares its sources',
    };
  }
  const outcome = runAndListCreated(context, run);
  if (outcome.result.missing) {
    return { ok: false, error: 'codeassembly-missing', message: 'the codeassembly command is not on PATH' };
  }
  if (outcome.result.status !== 0) {
    return { ok: false, error: 'sync-failed', message: outcome.result.stderr.trim().split('\n').slice(-5).join('\n') };
  }
  const changed = context.git.listChangedTracked(context.cloneDir);
  if (changed.length > 0) {
    return {
      ok: false,
      error: 'tracked-file-changed',
      message: 'codeassembly sync changed files that the client tracks; they are left as the sync wrote them',
      details: { changed },
    };
  }

  const state = stateOutcome.state;
  const exclude = readExclude(context);
  const excludes = mergeExcludes({
    text: exclude.text,
    owned: state.syncExcludes,
    desired: [...new Set([...state.syncExcludes, ...outcome.created])],
  });
  writeFile(exclude.path, excludes.text);
  writeLocal(context, LOCAL_FILES.state, serializeState({ ...state, syncExcludes: excludes.owned }));
  return { ok: true, excluded: excludes.added };
}

// region | Helpers

/** Runs the sync and returns, as exclude lines, the untracked paths that it added. */
function runAndListCreated(
  context: CloneContext,
  run: (cloneDir: string) => SyncRun,
): { result: SyncRun; created: string[] } {
  const before = new Set(context.git.listUntracked(context.cloneDir));
  const result = run(context.cloneDir);
  const created = context.git
    .listUntracked(context.cloneDir)
    .filter((entry) => !before.has(entry))
    .map((entry) => `/${entry}`);
  return { result, created };
}

// endregion | Helpers
