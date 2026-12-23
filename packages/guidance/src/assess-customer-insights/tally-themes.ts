/**
 * Tallies a support source's codings into `themes.json`: the first coder's count of customer conversations per theme
 * with a sample of excerpts, and the second coder's agreement on the shared subset. The result reports the path and
 * counts, never an excerpt.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';

import { checkImpliedCodings } from './check-codings.ts';
import { readCodebook } from './codebook.ts';
import { type Coder, CODERS, type Codings, type Themes, ThemesSchema } from './coding-schemas.ts';
import { ConversationLineSchema, PreparationSchema } from './conversation-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { readAssignments } from './read-assignments.ts';
import {
  getCodingDir,
  getFileSourceDir,
  listUnthemedFiles,
  readJsonFile,
  readJsonLines,
  writeJsonFile,
} from './run-files.ts';
import { compareConversationIds } from './schema-patterns.ts';

/** The most excerpts that the theme file keeps per theme; the codings files keep the rest. */
export const MAX_EXCERPTS_PER_THEME = 10;

/** What `tally-themes` reports: the theme file and its counts. */
export interface TallyThemesResult {
  path: string;
  coded: number;
  notCustomer: number;
  customerConversations: number;
  withoutTheme: number;
  themes: number;
  sharedSize: number;
  sharedInRevision: number;
  themeBase: number;
}

/** One coder's judgment of one conversation: whether it is a customer conversation, and the themes applied. */
interface Judgment {
  customer: boolean;
  themes: ReadonlySet<string>;
}

/** The decisions of two coders on one binary judgment over a set of shared conversations. */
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

  const checked = checkImpliedCodings({ ...input, assignments, codebook, coders: CODERS });
  const preparation = readJsonFile(
    path.join(getFileSourceDir(input.runDir, input.source), 'preparation.json'),
    PreparationSchema,
    'missing-conversations',
  );
  const first = collectJudgments(checked, 'first');
  const second = collectJudgments(checked, 'second');
  const firstCodings = checked
    .filter((entry) => entry.coder === 'first')
    .flatMap((entry) => entry.codings.conversations);
  const shared = assignments.second.flatMap((batch) => batch.conversations);
  const sharedInRevision = countSharedInRevision(input.runDir, input.source, shared, codebook.version);
  const themeBase = shared.filter((id) => first.get(id)?.customer === true && second.get(id)?.customer === true);

  const perTheme = codebook.themes.map((theme) => ({
    id: theme.id,
    ...measureAgreement(
      countCells(themeBase, first, second, (id, judged) => judged.get(id)?.themes.has(theme.id) === true),
    ),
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
  const judgments = first.values().toArray();
  const customerConversations = judgments.filter((judgment) => judgment.customer).length;

  const themes: Themes = ThemesSchema.parse({
    source: input.source,
    codebookVersion: codebook.version,
    population: preparation.population,
    sample: { size: preparation.sample.size, method: preparation.sample.method },
    coded: judgments.length,
    notCustomer: judgments.length - customerConversations,
    customerConversations,
    withoutTheme: judgments.filter((judgment) => judgment.customer && judgment.themes.size === 0).length,
    themes: codebook.themes.map((theme) => {
      const conversations = judgments.filter((judgment) => judgment.themes.has(theme.id)).length;
      return {
        id: theme.id,
        name: theme.name,
        kind: theme.kind,
        area: theme.area,
        conversations,
        percentOfCustomer: customerConversations === 0 ? 0 : round((conversations / customerConversations) * 100, 1),
        excerpts: selectExcerpts(firstCodings, theme.id, assignments.seed),
      };
    }),
    agreement: {
      sharedSize: shared.length,
      sharedExcludesPilot: assignments.sharedExcludesPilot,
      sharedInRevision,
      customerConversation: measureAgreement(
        countCells(shared, first, second, (id, judged) => judged.get(id)?.customer === true),
      ),
      themeBase: themeBase.length,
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
    notCustomer: themes.notCustomer,
    customerConversations: themes.customerConversations,
    withoutTheme: themes.withoutTheme,
    themes: themes.themes.length,
    sharedSize: shared.length,
    sharedInRevision,
    themeBase: themeBase.length,
  };
}

/**
 * Returns Cohen's kappa of two coders' decisions, null when chance agreement is 1 and kappa is undefined, and the
 * observed agreement as a percentage; both are null over no decisions.
 */
export function computeKappa(cells: Cells): { percentAgreement: number | null; kappa: number | null } {
  const { both: a, firstOnly: b, secondOnly: c, neither: d } = cells;
  const n = a + b + c + d;
  if (n === 0) return { percentAgreement: null, kappa: null };
  const observed = (a + d) / n;
  const expected = ((a + b) * (a + c) + (c + d) * (b + d)) / (n * n);
  return {
    percentAgreement: round(observed * 100, 1),
    kappa: expected === 1 ? null : round((observed - expected) / (1 - expected), 3),
  };
}

// region | Helpers

/** Returns each conversation of a coder's codings with its customer judgment and the set of themes applied to it. */
function collectJudgments(
  checked: ReadonlyArray<{ coder: Coder; codings: Codings }>,
  coder: Coder,
): Map<string, Judgment> {
  const judgments = new Map<string, Judgment>();
  for (const entry of checked) {
    if (entry.coder !== coder) continue;
    for (const conversation of entry.codings.conversations) {
      judgments.set(conversation.id, {
        customer: conversation.customerConversation,
        themes: new Set(conversation.themes.map((coding) => coding.theme)),
      });
    }
  }
  return judgments;
}

/** Counts, over those conversations, which of the two coders makes the decision that `decides` reads. */
function countCells(
  ids: readonly string[],
  first: ReadonlyMap<string, Judgment>,
  second: ReadonlyMap<string, Judgment>,
  decides: (id: string, judged: ReadonlyMap<string, Judgment>) => boolean,
): Cells {
  const cells: Cells = { both: 0, firstOnly: 0, secondOnly: 0, neither: 0 };
  for (const id of ids) {
    const byFirst = decides(id, first);
    const bySecond = decides(id, second);
    if (byFirst && bySecond) cells.both += 1;
    else if (byFirst) cells.firstOnly += 1;
    else if (bySecond) cells.secondOnly += 1;
    else cells.neither += 1;
  }
  return cells;
}

/**
 * Counts the shared conversations in the inputs of the codebook's revisions: the unthemed files collected under a
 * version below the current one.
 */
function countSharedInRevision(
  runDir: string,
  source: string,
  shared: readonly string[],
  codebookVersion: number,
): number {
  const revised = new Set(
    listUnthemedFiles(getCodingDir(runDir, source))
      .filter((entry) => entry.codebookVersion < codebookVersion)
      .flatMap((entry) => readJsonLines(entry.file, ConversationLineSchema, 'invalid-input'))
      .map((line) => line.value.id),
  );
  return shared.filter((id) => revised.has(id)).length;
}

/** Returns the cells with their percent agreement and kappa. */
function measureAgreement(cells: Cells): Cells & { percentAgreement: number | null; kappa: number | null } {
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
