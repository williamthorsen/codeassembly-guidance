/**
 * The `pii-scan` command, which scans the exported tree for personal data and marks what `show` would leave visible.
 */
import { saveResults } from './baseline.ts';
import { CommandError } from './command-error.ts';
import type { CommandSuccess } from './data-commands.ts';
import { findFlaggedLines } from './masked-view.ts';
import { parseClasses, scanPersonalData } from './personal-data.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import { markVisibleFindings, VISIBLE_DETAIL } from './visible-personal-data.ts';

/**
 * Scans the exported tree for the given classes of personal data, all when none is given, marks each result that
 * `show` would leave visible, and records the tool in the run record.
 */
export function runPiiScan(runDir: string, classValues: readonly string[]): CommandSuccess {
  const classes = parseClasses(classValues);
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.baseline?.tools.some((tool) => tool.name === PERSONAL_DATA_TOOL) === true) {
    throw new CommandError('invalid-args', 'the run record already has a personal-data scan; use a new run directory');
  }
  const scan = scanPersonalData(exported, classes);
  const findings = markVisibleFindings(
    exported,
    scan.findings,
    findFlaggedLines(runDir, record),
    record.revealFlagged === true,
  );
  const visible = findings
    .filter(({ detail }) => detail === VISIBLE_DETAIL)
    .map(({ file, startLine, rule }) => ({ file, line: startLine, class: rule }));
  const output = saveResults(runDir, PERSONAL_DATA_TOOL, findings);
  const skipped = `skipped ${scan.skippedBinary} binary, ${scan.skippedLarge} large, and ${scan.skippedLinks} linked files`;
  updateRunRecord(runDir, (current) => ({
    ...current,
    baseline: {
      tools: [
        ...(current.baseline?.tools ?? []),
        {
          name: PERSONAL_DATA_TOOL,
          version: null,
          route: 'assess-security pii-scan',
          commands: [],
          status: 'ran',
          reason: null,
          detail: `classes: ${classes.join(', ')}; ${skipped}`,
          counts: { results: findings.length, visible: visible.length },
          output,
        },
      ],
    },
  }));
  const resultsByClass = Object.fromEntries(
    classes.map((dataClass) => [dataClass, scan.findings.filter((finding) => finding.rule === dataClass).length]),
  );
  return { ok: true, counts: { results: findings.length, resultsByClass, visible: visible.length }, visible, output };
}

// region | Helpers

/** The name under which the personal-data pass is recorded among the baseline's tools. */
const PERSONAL_DATA_TOOL = 'personal-data';

// endregion | Helpers
