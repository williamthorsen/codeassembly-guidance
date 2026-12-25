/** Collects the lens findings into the run's merged findings, and derives the refuter's input from them. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { findAbsentPart, keyAnswer, readAnswered } from './answer-evidence.ts';
import { listUntested, selectUntestable } from './check-lenses.ts';
import {
  type Finding,
  FindingsSchema,
  isThemeEvidence,
  LensFindingsSchema,
  type MergedFinding,
} from './finding-schemas.ts';
import { describeMetricUnit } from './metric-unit.ts';
import { listFindingTexts, requireNoPersonalData } from './personal-data-texts.ts';
import { readInputs, readJsonFile, writeJsonFile } from './run-files.ts';
import { CoverageSchema } from './schemas.ts';
import { listComparisonCandidates } from './second-source.ts';
import { resolveThemeEvidence } from './theme-evidence.ts';

/**
 * Collects every `lenses/*.json` into `findings.json`. Refuses a finding whose evidence names a question or an
 * aggregate without an answer; a figure, a table, a row, or a column that the answer does not contain; a theme or an
 * excerpt that its source's theme file does not contain; a finding that cites only themes and does not count
 * conversations (`counts-mismatch`); a text or an excerpt of a finding that matches a personal-data class; an ID that
 * two lenses use; and a join that names an unknown ID or an ID already joined. Refuses also, unless `acceptUntestable`
 * is set, while a lens lists an entry as untested that the coverage routes to a source. A joined group takes the fields
 * of its lowest ID and lists every ID of the group under `sources`.
 */
export function mergeFindings(input: {
  runDir: string;
  joins: ReadonlyArray<readonly string[]>;
  acceptUntestable?: boolean;
}): MergedFinding[] {
  const lensDir = path.join(input.runDir, 'lenses');
  const lensFiles = existsSync(lensDir)
    ? readdirSync(lensDir)
        .filter((name) => name.endsWith('.json'))
        .toSorted()
    : [];
  if (lensFiles.length === 0) throw new CommandError('missing-lens-findings', `${lensDir} has no lens findings`);

  const byId = new Map<string, Finding>();
  for (const name of lensFiles) {
    const file = path.join(lensDir, name);
    for (const finding of readJsonFile(file, LensFindingsSchema, 'missing-lens-findings').findings) {
      if (byId.has(finding.id)) throw new CommandError('invalid-input', `${file}: the ID ${finding.id} is used twice`);
      byId.set(finding.id, finding);
    }
  }
  const findings = byId.values().toArray();
  checkEvidence(input.runDir, findings);
  for (const finding of findings) {
    checkThemeEvidence(input.runDir, finding);
    requireNoPersonalData(listFindingTexts(finding));
  }
  if (input.acceptUntestable !== true) checkUntestable(input.runDir);

  const joined = new Map<string, string[]>();
  for (const group of input.joins) {
    const ids = [...group].toSorted();
    for (const id of ids) {
      if (!byId.has(id)) throw new CommandError('invalid-args', `--join names ${id}, which no lens reported`);
      if (joined.has(id)) throw new CommandError('invalid-args', `--join names ${id} in two groups`);
    }
    for (const id of ids) joined.set(id, ids);
  }

  const merged: MergedFinding[] = [];
  const entries = byId
    .entries()
    .toArray()
    .toSorted(([a], [b]) => a.localeCompare(b));
  for (const [id, finding] of entries) {
    const group = joined.get(id) ?? [id];
    if (group[0] !== id) continue;
    merged.push({ ...finding, sources: group });
  }
  writeJsonFile(path.join(input.runDir, 'findings.json'), { findings: merged });
  return merged;
}

/**
 * Writes `refuter-input.json`: each finding's claim, metric, and evidence, without its strength or reasoning, and what
 * a comparison with a second source can read.
 */
export function writeRefuterInput(runDir: string): number {
  const { findings } = readJsonFile(path.join(runDir, 'findings.json'), FindingsSchema, 'missing-findings');
  const inputs = readInputs(runDir);
  const items = findings.map((finding) => {
    const { id, claim, metric, evidence } = finding;
    return {
      id,
      claim,
      metric,
      evidence,
      ...listComparisonCandidates(runDir, inputs, finding),
    };
  });
  writeJsonFile(path.join(runDir, 'refuter-input.json'), { findings: items });
  return items.length;
}

// region | Helpers

/**
 * Refuses a finding that cites a question which no round of its source answered, or an aggregate not answered, then a
 * finding that cites a figure, a table, a row, or a column which its answer does not contain.
 */
function checkEvidence(runDir: string, findings: readonly Finding[]): void {
  const answered = readAnswered(runDir);
  for (const finding of findings) {
    for (const item of finding.evidence) {
      if (isThemeEvidence(item) || answered.has(keyAnswer(item.source, item.question))) continue;
      throw new CommandError(
        'unanswered-evidence',
        `${finding.id} cites ${item.source} ${item.question}, which has no answer`,
      );
    }
  }
  for (const finding of findings) {
    for (const item of finding.evidence) {
      if (isThemeEvidence(item)) continue;
      const answer = answered.get(keyAnswer(item.source, item.question));
      const absent = answer === undefined ? null : findAbsentPart(item, answer);
      if (absent !== null) {
        throw new CommandError(
          'unknown-evidence',
          `${finding.id} cites ${absent} of ${item.source} ${item.question}, which the answer does not contain`,
        );
      }
    }
  }
}

/** Refuses the merge while a lens lists as untested an entry that the coverage routes to a source. */
function checkUntestable(runDir: string): void {
  const untested = listUntested(runDir);
  if (untested.length === 0) return;
  const coverage = readJsonFile(path.join(runDir, 'coverage.json'), CoverageSchema, 'missing-coverage');
  const untestable = selectUntestable(untested, coverage.entries);
  if (untestable.length === 0) return;
  throw new CommandError(
    'untestable-entries',
    `a lens could not test ${untestable.map((item) => item.entry).join(', ')}; collect what each lacks and run the lenses again, or pass --accept-untestable`,
  );
}

/** Refuses theme evidence that the theme file does not support, and a theme-only finding with another unit. */
function checkThemeEvidence(runDir: string, finding: Finding): void {
  const cited = finding.evidence.filter((item) => isThemeEvidence(item));
  for (const item of cited) resolveThemeEvidence(runDir, finding.id, item);
  if (cited.length === finding.evidence.length && finding.metric.counts !== 'conversations') {
    throw new CommandError(
      'counts-mismatch',
      `${finding.id} cites only themes, which count conversations, and its metric counts ${describeMetricUnit(finding.metric)}`,
    );
  }
}

// endregion | Helpers
