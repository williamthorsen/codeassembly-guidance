/** The journal entries of the baseline scanners, their saved results, and the leads dismissed among those results. */
import path from 'node:path';

import { readResults } from './dispose.ts';
import {
  buildDraft,
  type CommandAction,
  type DismissedResult,
  type Draft,
  findStage,
  listLocations,
  type RunSnapshot,
} from './journal-drafts.ts';
import type { RunRecord } from './run-record-schemas.ts';
import type { ScanResult, StageNumber, ToolRecord } from './schemas.ts';

/**
 * Derives each lead that the command dismissed: a result dismissed after the command and not before it, whether
 * `dispose-lead` or `merge` dismissed it. The reason stays in the results file.
 */
export function deriveDismissals(before: RunSnapshot, _action: CommandAction, after: RunSnapshot): Draft[] {
  const earlierIds = new Set(before.dismissedResults.map(({ result }) => result.id));
  const stage = findStage(after);
  return after.dismissedResults
    .filter(({ result }) => !earlierIds.has(result.id))
    .map(({ result, resultsFile }) =>
      buildDraft('lead-dismissed', [result.id, ...listLocations(result)], {
        stage,
        tool: result.tool,
        rule: result.rule,
        file: result.file,
        startLine: result.startLine,
        reasonFile: resultsFile,
      }),
    );
}

/** Derives each tool that `baseline` or `pii-scan` added to the run record, and each result that it saved. */
export function deriveScans(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const stage = findStage(after);
  const tools = (after.record.baseline?.tools ?? []).slice(before.record.baseline?.tools.length ?? 0);
  return tools.flatMap((tool) => {
    const results = tool.output === null ? [] : readResults(path.join(action.runDir, tool.output)).results;
    return [draftScanner(tool, stage), ...results.map((result) => draftResult(result, stage))];
  });
}

/** Returns every saved result of the run's scanners whose disposition is `dismissed`. */
export function listDismissedResults(runDir: string, record: RunRecord): DismissedResult[] {
  return (record.baseline?.tools ?? []).flatMap(({ output }) => {
    if (output === null) return [];
    return readResults(path.join(runDir, output))
      .results.filter(({ disposition }) => disposition === 'dismissed')
      .map((result) => ({ result, resultsFile: output }));
  });
}

// region | Helpers

/** Builds the entry of one saved result, by its location only. */
function draftResult(result: ScanResult, stage: StageNumber | null): Draft {
  const subjects = [result.id, ...listLocations(result)];
  if (result.tool === 'personal-data') {
    return buildDraft('personal-data-result', subjects, {
      stage,
      class: result.rule,
      file: result.file,
      startLine: result.startLine,
    });
  }
  const place = result.detail === 'tree' ? 'tree' : result.detail?.startsWith('history') === true ? 'history' : null;
  return buildDraft('scan-result', subjects, {
    stage,
    tool: result.tool,
    rule: result.rule,
    file: result.file,
    startLine: result.startLine,
    place,
    commit: place === 'history' ? result.commit : null,
    disposition: result.disposition,
  });
}

/** Builds the entry of one scanner by its status. */
function draftScanner(tool: ToolRecord, stage: StageNumber | null): Draft {
  const data = { stage, name: tool.name, version: tool.version, counts: tool.counts };
  if (tool.status === 'ran') return buildDraft('scanner-ran', [tool.name], data);
  return buildDraft(tool.status === 'failed' ? 'scanner-failed' : 'scanner-not-run', [tool.name], data);
}

// endregion | Helpers
