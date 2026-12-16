import {
  type CloneContext,
  isPrepared,
  LOCAL_FILES,
  type PrepareResult,
  readExclude,
  readLocal,
  readState,
} from './clone-context.ts';
import { mergeSettings } from './merge-local-files.ts';

/** Reports whether the tree is clean and whether every entry that the state file records is still in place. */
export function runVerify(context: CloneContext): PrepareResult {
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  const state = stateOutcome.state;
  const status = context.git.listStatus(context.cloneDir);
  // A merge of the owned entries into the current file adds exactly the ones that are missing from it.
  const settings = mergeSettings({
    text: readLocal(context, LOCAL_FILES.settings),
    owned: state,
    denyRules: state.denyRules,
    allowWrite: state.allowWrite,
  });
  const excludeLines = new Set((readExclude(context).text ?? '').split('\n'));
  return {
    ok: true,
    clean: status.length === 0,
    status,
    prepared: isPrepared(context),
    missing: {
      denyRules: settings.ok ? settings.deny.added : state.denyRules,
      allowWrite: settings.ok ? settings.allowWrite.added : state.allowWrite,
      excludes: [...state.excludes, ...state.syncExcludes].filter((line) => !excludeLines.has(line)),
    },
  };
}
