/** Collects the lens findings into the run's merged findings, and derives the refuter's input from them. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { listFindingTexts, requireNoPersonalData } from './personal-data-texts.ts';
import {
  getFileSourceDir,
  getRoundDir,
  listFileSources,
  listRounds,
  listSources,
  readJsonFile,
  writeJsonFile,
} from './run-files.ts';
import {
  AnswersSchema,
  type Finding,
  FindingsSchema,
  isThemeEvidence,
  LensFindingsSchema,
  type MergedFinding,
} from './schemas.ts';
import { resolveThemeEvidence } from './theme-evidence.ts';

/**
 * Collects every `lenses/*.json` into `findings.json`. Refuses a finding whose evidence names a question or an
 * aggregate without an answer, or a theme or an excerpt that its source's theme file does not contain; a finding that
 * cites only themes and does not count conversations (`counts-mismatch`); a text or an excerpt of a finding that
 * matches a personal-data class; an ID that two lenses use; and a join that names an unknown ID or an ID already
 * joined. A joined group takes the fields of its lowest ID and lists every ID of the group under `sources`.
 */
export function mergeFindings(input: { runDir: string; joins: ReadonlyArray<readonly string[]> }): MergedFinding[] {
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

/** Writes `refuter-input.json`: each finding's claim, metric, and evidence, without its strength or reasoning. */
export function writeRefuterInput(runDir: string): number {
  const { findings } = readJsonFile(path.join(runDir, 'findings.json'), FindingsSchema, 'missing-findings');
  const items = findings.map(({ id, claim, metric, evidence }) => ({ id, claim, metric, evidence }));
  writeJsonFile(path.join(runDir, 'refuter-input.json'), { findings: items });
  return items.length;
}

// region | Helpers

/** Refuses a finding that cites a question which no round of its source answered, or an aggregate not answered. */
function checkEvidence(runDir: string, findings: readonly Finding[]): void {
  const answered = new Set<string>();
  const answerFiles = [
    ...listSources(runDir).flatMap((source) =>
      listRounds(runDir, source).map((round) => ({
        source,
        file: path.join(getRoundDir(runDir, source, round), 'answers.json'),
      })),
    ),
    ...listFileSources(runDir).map((source) => ({
      source,
      file: path.join(getFileSourceDir(runDir, source), 'answers.json'),
    })),
  ];
  for (const { source, file } of answerFiles) {
    if (!existsSync(file)) continue;
    for (const answer of readJsonFile(file, AnswersSchema, 'missing-transcription').answers) {
      if (answer.status === 'answered') answered.add(`${source}:${answer.id}`);
    }
  }
  for (const finding of findings) {
    for (const item of finding.evidence) {
      if (isThemeEvidence(item) || answered.has(`${item.source}:${item.question}`)) continue;
      throw new CommandError(
        'unanswered-evidence',
        `${finding.id} cites ${item.source} ${item.question}, which has no answer`,
      );
    }
  }
}

/** Refuses theme evidence that the theme file does not support, and a theme-only finding with another unit. */
function checkThemeEvidence(runDir: string, finding: Finding): void {
  const cited = finding.evidence.filter((item) => isThemeEvidence(item));
  for (const item of cited) resolveThemeEvidence(runDir, finding.id, item);
  if (cited.length === finding.evidence.length && finding.metric.counts !== 'conversations') {
    throw new CommandError(
      'counts-mismatch',
      `${finding.id} cites only themes, which count conversations, and its metric counts ${finding.metric.counts}`,
    );
  }
}

// endregion | Helpers
