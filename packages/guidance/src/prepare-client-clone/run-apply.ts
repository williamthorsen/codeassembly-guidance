import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { formatKbResolutionFailure } from '../kb-shared/format-kb-resolution-failure.ts';
import { resolveWritableKb } from '../kb-shared/resolve-writable-kb.ts';
import {
  type CloneContext,
  LOCAL_FILES,
  type PrepareResult,
  readExclude,
  readInventory,
  readLocal,
  readState,
  writeFile,
  writeLocal,
} from './clone-context.ts';
import { deriveDenyRules, parseClassification } from './deny-rules.ts';
import { findConductSource, USER_DECLARATIONS } from './find-conduct-source.ts';
import {
  CONDUCT_COLLECTION,
  mergeCodeassemblyLocal,
  mergeExcludes,
  mergeKbBinding,
  mergeSettings,
  type OwnedState,
  serializeState,
} from './merge-local-files.ts';

/**
 * Writes the deny rules, the sandbox grant, the conduct collection, and the KB binding, and excludes each file. The
 * KB and the classification are checked, and every target is checked to be untracked, before anything is written.
 */
export async function runApply(
  context: CloneContext,
  input: { kb: string; classification: string; kbHome?: string },
): Promise<PrepareResult> {
  const resolved = await resolveWritableKb({
    startDir: context.cwd,
    explicitKb: input.kb,
    ...(input.kbHome !== undefined && { home: input.kbHome }),
  });
  if (!resolved.ok) {
    return { ok: false, error: resolved.reason, message: formatKbResolutionFailure(resolved) };
  }

  let classificationValue: unknown;
  try {
    classificationValue = JSON.parse(readFileSync(path.resolve(context.cwd, input.classification), 'utf8'));
  } catch (error) {
    return { ok: false, error: 'invalid-classification', message: describeError(error) };
  }
  const inventory = readInventory(context);
  const classification = parseClassification(classificationValue, inventory.entryPoints);
  if (!classification.ok) {
    return classification;
  }

  const tracked = Object.values(LOCAL_FILES).filter((file) => context.git.isTracked(context.cloneDir, file));
  if (tracked.length > 0) {
    return {
      ok: false,
      error: 'tracked-target',
      message: 'the client tracks a file that the skill would write; it is left unchanged',
      details: { tracked },
    };
  }
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  const state = stateOutcome.state;
  const kb = { name: resolved.kb.name ?? input.kb, path: resolved.kb.path };

  const settings = mergeSettings({
    text: readLocal(context, LOCAL_FILES.settings),
    owned: state,
    denyRules: deriveDenyRules(inventory.entryPoints, classification.classes),
    allowWrite: [kb.path],
  });
  if (!settings.ok) return settings;
  const conductSource = findConductSource(context.home);
  if (conductSource === undefined) {
    return {
      ok: false,
      error: 'conduct-source-missing',
      message: `none of the sources that ~/${USER_DECLARATIONS.join(' or ~/')} declares provides the ${CONDUCT_COLLECTION} collection`,
    };
  }
  const codeassemblyLocal = mergeCodeassemblyLocal(readLocal(context, LOCAL_FILES.codeassemblyLocal), conductSource);
  if (!codeassemblyLocal.ok) return codeassemblyLocal;
  const kbBinding = mergeKbBinding({ text: readLocal(context, LOCAL_FILES.kbBinding), owned: state.kb, kb });
  if (!kbBinding.ok) return kbBinding;

  const exclude = readExclude(context);
  const excludes = mergeExcludes({
    text: exclude.text,
    owned: state.excludes,
    desired: listDesiredExcludes(context, state),
  });
  const nextState: OwnedState = {
    version: 1,
    kb,
    denyRules: settings.deny.owned,
    allowWrite: settings.allowWrite.owned,
    excludes: excludes.owned,
    syncExcludes: state.syncExcludes,
  };

  writeLocal(context, LOCAL_FILES.settings, settings.text);
  writeLocal(context, LOCAL_FILES.codeassemblyLocal, codeassemblyLocal.text);
  writeLocal(context, LOCAL_FILES.kbBinding, kbBinding.text);
  writeLocal(context, LOCAL_FILES.state, serializeState(nextState));
  writeFile(exclude.path, excludes.text);

  return {
    ok: true,
    kb,
    denyRules: { count: nextState.denyRules.length, added: settings.deny.added, removed: settings.deny.removed },
    allowWrite: nextState.allowWrite,
    excludes: { added: excludes.added, removed: excludes.removed },
    written: Object.values(LOCAL_FILES),
  };
}

// region | Helpers

/**
 * Lists the exclude lines that the files written by `apply` need: one per file that the client's rules do not ignore.
 * A line that the skill already owns stays, because the file then reads as ignored through that line.
 */
function listDesiredExcludes(context: CloneContext, state: OwnedState): string[] {
  return Object.values(LOCAL_FILES)
    .map((file) => `/${file}`)
    .filter((line) => state.excludes.includes(line) || !context.git.isIgnored(context.cloneDir, line.slice(1)));
}

// endregion | Helpers
