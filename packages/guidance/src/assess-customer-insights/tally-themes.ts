/**
 * Tallies a support source's codings into `themes.json`: the first coder's count of conversations per theme with a
 * sample of excerpts, and the second coder's agreement on the shared subset. The result reports the path and counts,
 * never an excerpt.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { checkCodingsFile } from './check-codings.ts';
import { readCodebook } from './codebook.ts';
import { type Coder, CODERS, type Codings, type Themes, ThemesSchema } from './coding-schemas.ts';
import { PreparationSchema } from './conversation-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { readAssignments } from './read-assignments.ts';
import {
  getCodingDir,
  getCodingsPath,
  getFileSourceDir,
  listCoderFiles,
  readJsonFile,
  writeJsonFile,
} from './run-files.ts';
import { compareConversationIds } from './schema-patterns.ts';

/** The most excerpts that the theme file keeps per theme; the codings files keep the rest. */
export const MAX_EXCERPTS_PER_THEME = 10;

/** What `tally-themes` reports: the theme file and its counts. */
export interface TallyThemesResult {
  path: string;
  coded: number;
  withoutTheme: number;
  themes: number;
  sharedSize: number;
}

/** The decisions of two coders on one theme over the shared subset. */
interface Cells {
  both: number;
  firstOnly: number;
  secondOnly: number;
  neither: number;
}

/**
 * Checks every codings file that the assignments imply, then writes `themes.json`. Refuses with `uncoded-batch` while
 * a codings file is absent, with `codings-refused` while one fails its check, and with `unknown-codings-file` for a
 * codings file that the assignments do not imply; a refusal leaves an earlier theme file in place.
 */
export function tallyThemes(input: { runDir: string; source: string; now: Date }): TallyThemesResult {
  requireConversationSource(input.runDir, input.source, 'tally-themes');
  const assignments = readAssignments(input.runDir, input.source);
  const codebook = readCodebook(input.runDir, input.source);

  const implied = CODERS.flatMap((coder) =>
    assignments[coder].map((batch) => ({
      coder,
      batch: batch.batch,
      file: getCodingsPath(input.runDir, input.source, coder, batch.batch),
    })),
  );
  const impliedFiles = new Set(implied.map((entry) => entry.file));
  const unknown = listCoderFiles(getCodingDir(input.runDir, input.source), /\.codings\.json$/).filter(
    (file) => !impliedFiles.has(file),
  );
  if (unknown.length > 0) {
    throw new CommandError('unknown-codings-file', `${unknown.join(', ')}: the assignments do not imply these files`, {
      files: unknown,
    });
  }
  const uncoded = implied.filter((entry) => !existsSync(entry.file)).map(({ coder, batch }) => ({ coder, batch }));
  if (uncoded.length > 0) {
    throw new CommandError(
      'uncoded-batch',
      `${uncoded.length} batches are not coded: ${uncoded.map((entry) => `${entry.coder} ${entry.batch}`).join(', ')}`,
      { batches: uncoded },
    );
  }
  const checked = implied.map((entry) => ({
    ...entry,
    ...checkCodingsFile({ ...input, file: entry.file, assignments, codebook }),
  }));
  const refused = checked
    .filter((entry) => entry.refusals.length > 0)
    .map((entry) => ({ file: entry.file, refusals: entry.refusals.length }));
  if (refused.length > 0) {
    throw new CommandError(
      'codings-refused',
      `${refused.length} codings files fail check-codings; run it on each and repair the refusals`,
      { files: refused },
    );
  }

  const preparation = readJsonFile(
    path.join(getFileSourceDir(input.runDir, input.source), 'preparation.json'),
    PreparationSchema,
    'missing-conversations',
  );
  const first = collectThemeSets(checked, 'first');
  const second = collectThemeSets(checked, 'second');
  const firstCodings = checked
    .filter((entry) => entry.coder === 'first')
    .flatMap((entry) => entry.codings.conversations);
  const shared = assignments.second.flatMap((batch) => batch.conversations);

  const perTheme = codebook.themes.map((theme) => ({
    id: theme.id,
    ...measureAgreement(countCells(shared, first, second, theme.id)),
  }));
  const overallCells = perTheme.reduce<Cells>(
    (sum, cells) => ({
      both: sum.both + cells.both,
      firstOnly: sum.firstOnly + cells.firstOnly,
      secondOnly: sum.secondOnly + cells.secondOnly,
      neither: sum.neither + cells.neither,
    }),
    { both: 0, firstOnly: 0, secondOnly: 0, neither: 0 },
  );

  const themes: Themes = ThemesSchema.parse({
    source: input.source,
    codebookVersion: codebook.version,
    population: preparation.population,
    sample: { size: preparation.sample.size, method: preparation.sample.method },
    coded: first.size,
    withoutTheme: first
      .values()
      .filter((set) => set.size === 0)
      .toArray().length,
    themes: codebook.themes.map((theme) => ({
      id: theme.id,
      name: theme.name,
      kind: theme.kind,
      area: theme.area,
      conversations: first
        .values()
        .filter((set) => set.has(theme.id))
        .toArray().length,
      excerpts: selectExcerpts(firstCodings, theme.id, assignments.seed),
    })),
    agreement: {
      sharedSize: shared.length,
      sharedExcludesPilot: assignments.sharedExcludesPilot,
      overall: measureAgreement(overallCells),
      themes: perTheme,
    },
    talliedAt: input.now.toISOString(),
  });
  const themesPath = path.join(getFileSourceDir(input.runDir, input.source), 'themes.json');
  writeJsonFile(themesPath, themes);
  return {
    path: themesPath,
    coded: themes.coded,
    withoutTheme: themes.withoutTheme,
    themes: themes.themes.length,
    sharedSize: shared.length,
  };
}

/**
 * Returns Cohen's kappa of two coders' decisions on one theme, null when chance agreement is 1 and kappa is
 * undefined, and the observed agreement as a percentage.
 */
export function computeKappa(cells: Cells): { percentAgreement: number; kappa: number | null } {
  const { both: a, firstOnly: b, secondOnly: c, neither: d } = cells;
  const n = a + b + c + d;
  const observed = (a + d) / n;
  const expected = ((a + b) * (a + c) + (c + d) * (b + d)) / (n * n);
  return {
    percentAgreement: round(observed * 100, 1),
    kappa: expected === 1 ? null : round((observed - expected) / (1 - expected), 3),
  };
}

// region | Helpers

/** Returns each conversation of a coder's codings with the set of themes applied to it. */
function collectThemeSets(
  checked: ReadonlyArray<{ coder: Coder; codings: Codings }>,
  coder: Coder,
): Map<string, Set<string>> {
  const sets = new Map<string, Set<string>>();
  for (const entry of checked) {
    if (entry.coder !== coder) continue;
    for (const conversation of entry.codings.conversations) {
      sets.set(conversation.id, new Set(conversation.themes.map((coding) => coding.theme)));
    }
  }
  return sets;
}

/** Counts both coders' decisions on one theme over the shared conversations. */
function countCells(
  shared: readonly string[],
  first: ReadonlyMap<string, ReadonlySet<string>>,
  second: ReadonlyMap<string, ReadonlySet<string>>,
  theme: string,
): Cells {
  const cells: Cells = { both: 0, firstOnly: 0, secondOnly: 0, neither: 0 };
  for (const id of shared) {
    const byFirst = first.get(id)?.has(theme) === true;
    const bySecond = second.get(id)?.has(theme) === true;
    if (byFirst && bySecond) cells.both += 1;
    else if (byFirst) cells.firstOnly += 1;
    else if (bySecond) cells.secondOnly += 1;
    else cells.neither += 1;
  }
  return cells;
}

/** Returns the cells with their percent agreement and kappa. */
function measureAgreement(cells: Cells): Cells & { percentAgreement: number; kappa: number | null } {
  return { ...cells, ...computeKappa(cells) };
}

/** Rounds a number to that many decimals. */
function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Returns up to `MAX_EXCERPTS_PER_THEME` of a theme's excerpts, those with the lowest SHA-256 of
 * `{seed}:excerpt:{theme}:{conversation}`, a tie going to the lower conversation ID, in conversation order.
 */
function selectExcerpts(
  conversations: Codings['conversations'],
  theme: string,
  seed: string,
): Themes['themes'][number]['excerpts'] {
  return conversations
    .flatMap((conversation) =>
      conversation.themes
        .filter((coding) => coding.theme === theme)
        .map((coding) => ({ conversation: conversation.id, text: coding.excerpt })),
    )
    .map((excerpt) => ({
      excerpt,
      rank: createHash('sha256').update(`${seed}:excerpt:${theme}:${excerpt.conversation}`).digest('hex'),
    }))
    .toSorted(
      (a, b) => a.rank.localeCompare(b.rank) || compareConversationIds(a.excerpt.conversation, b.excerpt.conversation),
    )
    .slice(0, MAX_EXCERPTS_PER_THEME)
    .map((entry) => entry.excerpt)
    .toSorted((a, b) => compareConversationIds(a.conversation, b.conversation));
}

// endregion | Helpers
