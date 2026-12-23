/** Renders the report's account of how each support source was sampled and coded, with every theme of its theme file. */
import path from 'node:path';

import type { Themes } from './coding-schemas.ts';
import { PreparationSchema } from './conversation-schemas.ts';
import { getFileSourceDir, readJsonFile } from './run-files.ts';
import type { Inputs } from './schemas.ts';
import { escapeTableCell } from './table-cell.ts';
import { listThemeSources, readThemes } from './theme-evidence.ts';

const AGREEMENT_NOTE =
  'The agreement figures below state agreement between two model passes that applied the codebook independently to the shared conversations, not agreement between human raters.';

const OUTSIDE_AREAS = 'Outside the listed areas';

/**
 * Renders one section per file source that has a theme file: the window, the population, the sample and its method,
 * the customer conversations as the base of every count, the agreement between the two coding passes, and every theme
 * by feature area. Refuses a themed source without a `preparation.json` with `missing-conversations`.
 */
export function renderCodedThemes(runDir: string, inputs: Inputs): string {
  const sources = listThemeSources(runDir);
  if (sources.length === 0) return 'The run does not contain a support source with coded themes.';
  return sources
    .map((source) => {
      const themes = readThemes(runDir, source);
      const { window } = readJsonFile(
        path.join(getFileSourceDir(runDir, source), 'preparation.json'),
        PreparationSchema,
        'missing-conversations',
      );
      const name = inputs.sources.find((candidate) => candidate.id === source)?.name ?? source;
      return [
        `#### ${name} (\`${source}\`)`,
        '',
        `From ${window.from} to ${window.to}, the source contains ${themes.population} conversations in which a customer wrote. ${describeSample(themes)} Of the ${themes.coded} coded conversations, ${themes.notCustomer} are not customer conversations. The remaining ${themes.customerConversations} customer conversations are the base of every count and percentage of a theme in this report, and ${themes.withoutTheme} of them do not have a theme. The coders applied version ${themes.codebookVersion} of the codebook.`,
        '',
        renderAgreement(themes),
        '',
        renderThemeTable(themes, inputs),
      ].join('\n');
    })
    .join('\n\n');
}

// region | Helpers

/** States how the coded conversations were selected from the window's conversations. */
function describeSample(themes: Themes): string {
  return themes.sample.method === 'whole'
    ? 'Every conversation of the window was coded.'
    : `A sample of ${themes.sample.size} conversations was coded, drawn per calendar month in proportion to the month's share of the conversations.`;
}

/** Formats a percent agreement and a kappa, either of which is null when the cells do not allow it. */
function formatAgreement(cells: { percentAgreement: number | null; kappa: number | null }): string {
  const percent = cells.percentAgreement === null ? 'not computable' : `${cells.percentAgreement}%`;
  return `agreement ${percent}, kappa ${cells.kappa ?? 'not computable'}`;
}

/** Renders the agreement of the two coding passes on the shared conversations. */
function renderAgreement(themes: Themes): string {
  const { agreement } = themes;
  const revision =
    agreement.sharedInRevision === 0
      ? []
      : [
          `- ${agreement.sharedInRevision} of the shared conversations shaped a revision of the codebook, which raises the agreement on them.`,
        ];
  return [
    AGREEMENT_NOTE,
    '',
    `- Shared conversations: ${agreement.sharedSize}`,
    `- Whether a conversation is a customer conversation: ${formatAgreement(agreement.customerConversation)}`,
    `- Themes overall, on the ${agreement.themeBase} conversations that both passes judged to be customer conversations: ${formatAgreement(agreement.overall)}`,
    ...revision,
  ].join('\n');
}

/** Renders every theme in the order of the run's feature areas, with the themes outside every area last. */
function renderThemeTable(themes: Themes, inputs: Inputs): string {
  if (themes.themes.length === 0) return 'The theme file does not contain any theme.';
  const areas: Array<{ id: string | null; name: string }> = [
    ...inputs.featureAreas.map((area) => ({ id: area.id, name: area.name })),
    { id: null, name: OUTSIDE_AREAS },
  ];
  const listed = new Set(areas.map((area) => area.id));
  const rows = [
    ...areas.flatMap((area) =>
      themes.themes.filter((theme) => theme.area === area.id).map((theme) => ({ area: area.name, theme })),
    ),
    ...themes.themes.filter((theme) => !listed.has(theme.area)).map((theme) => ({ area: theme.area ?? '', theme })),
  ];
  const agreement = new Map(themes.agreement.themes.map((entry) => [entry.id, entry.kappa]));
  return [
    '| Feature area | Theme | Kind | Conversations | Share of customer conversations | Kappa |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      ({ area, theme }) =>
        `| ${escapeTableCell(area)} | ${theme.id}: ${escapeTableCell(theme.name)} | ${theme.kind} | ${theme.conversations} | ${theme.percentOfCustomer}% | ${agreement.get(theme.id) ?? 'not computable'} |`,
    ),
  ].join('\n');
}

// endregion | Helpers
