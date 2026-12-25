/** Renders the client report of a customer-insights run: a static HTML page that prints to PDF. */
import { CommandError } from '../assess-security/command-error.ts';
import { formatDate, renderDefinitions } from '../assess-usability/page-markup.ts';
import { escapeHtml } from '../lib/escape-html.ts';
import { renderMarkdown } from '../lib/render-markdown.ts';
import type { ReportTemplate } from '../lib/report-template.ts';
import { CLIENT_REPORT_STYLES } from './client-report-styles.ts';
import { describeMetricUnit } from './metric-unit.ts';
import type { ADDRESSEES, ReportNotes } from './report-notes-schemas.ts';
import type { RankedFinding } from './review.ts';
import type {
  COMPARISON_DIMENSIONS,
  IMPACT_LEVELS,
  Inputs,
  SECOND_SOURCE_RESULTS,
  SecondSource,
  STRENGTHS,
} from './schemas.ts';

export const CLIENT_BLOCKS = [
  'client-header',
  'client-summary',
  'client-recommendations',
  'client-findings',
  'client-requests',
  'client-unanswered',
  'client-limitations',
  'client-scale',
  'client-terms',
] as const;

export type ClientBlock = (typeof CLIENT_BLOCKS)[number];

/** What the client report reads of a run. */
export interface ClientReportData {
  inputs: Inputs;
  notes: ReportNotes;
  ranked: readonly RankedFinding[];
  now: Date;
}

/**
 * The plain phrase that the client report prints for each level of the brief's evidence-strength and impact scales,
 * with the definition that its appendix gives.
 */
export const CLIENT_SCALE: {
  strength: Readonly<Record<(typeof STRENGTHS)[number], ScaleEntry>>;
  impact: Readonly<Record<(typeof IMPACT_LEVELS)[number], ScaleEntry>>;
} = {
  strength: {
    strong: {
      phrase: 'Well supported',
      definition:
        'Every figure behind the finding states how it was counted and over which period, the figures agree with each other, and every group compared is large enough to compare.',
    },
    moderate: {
      phrase: 'Supported, with one caveat',
      definition:
        'One limitation remains, such as a short or seasonal period, or a compared group that is only just large enough.',
    },
    weak: {
      phrase: 'Indicative only',
      definition:
        'The finding rests on a figure with an unresolved doubt, or on a group too small to compare reliably.',
    },
  },
  impact: {
    high: {
      phrase: 'Answers a research question',
      definition:
        'The finding answers one of the research questions, or would change a decision that a question names.',
    },
    medium: {
      phrase: 'Qualifies an answer',
      definition:
        'The finding narrows or qualifies an answer, or would change how a decision is carried out, without settling either.',
    },
    low: {
      phrase: 'Background',
      definition: 'The finding is context, without a bearing on a research question.',
    },
  },
};

/**
 * What the client report prints for a finding's second-source result: the verb of a comparison with the sources that
 * the result cites, the name of each dimension, and the appendix's term and definition for each result. An article
 * prints the term of a result that could not be tested.
 */
export const CLIENT_SECOND_SOURCE: {
  verb: Readonly<Record<Exclude<(typeof SECOND_SOURCE_RESULTS)[number], 'cannot-test'>, string>>;
  dimension: Readonly<Record<(typeof COMPARISON_DIMENSIONS)[number], string>>;
  definitions: Readonly<Record<(typeof SECOND_SOURCE_RESULTS)[number], { phrase: string; definition: string }>>;
} = {
  verb: { supports: 'Agrees with', contradicts: 'Disagrees with' },
  dimension: { 'feature-area': 'feature area', period: 'period', plan: 'plan' },
  definitions: {
    supports: {
      phrase: 'Agrees with a source',
      definition:
        'Another data source of the study shows the same direction or order for the same feature area, period, or plan, counted in its own unit.',
    },
    contradicts: {
      phrase: 'Disagrees with a source',
      definition:
        'Another data source of the study shows the opposite direction or order for the same feature area, period, or plan.',
    },
    'cannot-test': {
      phrase: 'Not tested against a second source',
      definition:
        'The other data sources of the study do not record the subject of the finding in a form that can be compared. The evidence rating of the finding is unaffected.',
    },
  },
};

/** The blocks that every client template places: the findings' articles, and the terms that name no finding. */
export const REQUIRED_CLIENT_BLOCKS: readonly ClientBlock[] = ['client-findings', 'client-terms'];

/**
 * Renders the page in the template's order: the template's own Markdown and each section of the report notes as HTML,
 * and each block from the run. Refuses a section that the notes do not fill with `missing-section`.
 */
export function renderClientReport(template: ReportTemplate<string, string>, data: ClientReportData): string {
  const layout = layOutFindings(data);
  const body = template.parts.map((part) => {
    if (part.kind === 'text') return renderMarkdown(part.text);
    if (part.kind === 'block') return findRenderer(part.block)(data, layout);
    const text = data.notes.sections[part.key];
    if (text === undefined) {
      throw new CommandError('missing-section', `report-notes.json does not fill the section "${part.key}"`);
    }
    return renderMarkdown(text);
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(readTitle(template))}</title>
<style>
${CLIENT_REPORT_STYLES}
</style>
</head>
<body class="ur-root">
<main>
${body.map((part) => part.trim()).join('\n')}
</main>
</body>
</html>
`;
}

// region | Helpers

/**
 * States a second-source result for the client: whether the cited sources agree, by their names in `inputs.md`, once
 * each and in the order of their first citation, and the dimension of the comparison.
 */
function describeSecondSourceForClient(secondSource: SecondSource, inputs: Inputs): string {
  if (secondSource.result === 'cannot-test') return CLIENT_SECOND_SOURCE.definitions['cannot-test'].phrase;
  const names = [...new Set(secondSource.evidence.map((item) => item.source))].map(
    (id) => inputs.sources.find((source) => source.id === id)?.name ?? id,
  );
  const { verb, dimension } = CLIENT_SECOND_SOURCE;
  return `${verb[secondSource.result]} ${names.join(', ')}, by ${dimension[secondSource.dimension]}`;
}

/** Returns a metric's window as one date when it covers one day, and as a range otherwise. */
function describeWindow(window: { from: string; to: string }): string {
  return window.from === window.to ? window.from : `${window.from} to ${window.to}`;
}

/** Where each finding's article is, and the number of its anchor. */
interface FindingLayout {
  /** Each finding's number, by the order of the articles on the page. */
  numbers: ReadonlyMap<string, number>;
  /** The findings whose articles each research question shows, in the order of the notes' questions. */
  byQuestion: ReadonlyArray<readonly RankedFinding[]>;
  /** The findings that no research question names, in ranked order. */
  observations: readonly RankedFinding[];
}

interface ScaleEntry {
  phrase: string;
  definition: string;
}

const DEFAULT_TITLE = 'Customer-insights report';

const NONE = '<p>None.</p>';

const RENDERERS: Readonly<Record<ClientBlock, (data: ClientReportData, layout: FindingLayout) => string>> = {
  'client-header': renderHeader,
  'client-summary': (data) => renderMarkdown(data.notes.executiveSummary),
  'client-recommendations': (data, layout) =>
    renderEntries(
      data.notes.recommendations.map((entry) => ({ text: entry.recommendation, findings: entry.findings })),
      'Rests on',
      data,
      layout,
    ),
  'client-findings': renderFindings,
  'client-requests': (data, layout) => renderOpenQuestions(data, layout, 'product-owner'),
  'client-unanswered': (data, layout) => renderOpenQuestions(data, layout, 'source'),
  'client-limitations': (data) =>
    data.notes.studyLimitations.length === 0
      ? NONE
      : `<ul>${data.notes.studyLimitations.map((text) => `<li>${renderMarkdown(text)}</li>`).join('')}</ul>`,
  'client-scale': renderScale,
  'client-terms': renderTerms,
};

/** Returns the renderer of a client block, which `renderReport` has checked that the template's blocks all are. */
function findRenderer(block: string): (data: ClientReportData, layout: FindingLayout) => string {
  const known = CLIENT_BLOCKS.find((candidate) => candidate === block);
  if (known === undefined) throw new CommandError('invalid-input', `"${block}" is not a block of the client report`);
  return RENDERERS[known];
}

/**
 * Assigns each finding to the first research question of the notes that names it, or to the further observations, and
 * numbers the findings in that order.
 */
function layOutFindings(data: ClientReportData): FindingLayout {
  const byId = new Map(data.ranked.map((entry) => [entry.finding.id, entry]));
  const placed = new Set<string>();
  const byQuestion = data.notes.researchQuestions.map(({ findings }) =>
    findings.flatMap((id) => {
      const entry = byId.get(id);
      if (entry === undefined || placed.has(id)) return [];
      placed.add(id);
      return [entry];
    }),
  );
  const observations = data.ranked.filter((entry) => !placed.has(entry.finding.id));
  const order = [...byQuestion.flat(), ...observations];
  return { numbers: new Map(order.map((entry, index) => [entry.finding.id, index + 1])), byQuestion, observations };
}

/** Lists the terms that a finding's article defines: those whose first named finding, in page order, it is. */
function listTermsOf(id: string, data: ClientReportData, layout: FindingLayout): ReportNotes['terms'] {
  return data.notes.terms.filter(({ findings }) => {
    const first = findings.toSorted((a, b) => (layout.numbers.get(a) ?? 0) - (layout.numbers.get(b) ?? 0))[0];
    return first === id;
  });
}

/** Returns the template's first `#` heading, or the default title. */
function readTitle(template: ReportTemplate<string, string>): string {
  for (const part of template.parts) {
    const match = part.kind === 'text' ? /^# (.+)$/m.exec(part.text) : null;
    if (match?.[1] !== undefined) return match[1].trim();
  }
  return DEFAULT_TITLE;
}

/**
 * Renders one finding's article: its claim, its meaning, its figure with what it counts and its period, and how far
 * to rely on it.
 */
function renderArticle(entry: RankedFinding, data: ClientReportData, layout: FindingLayout): string {
  const { finding, claim, meaning, strength, impact } = entry;
  const { metric } = finding;
  const caveat = data.notes.caveats.find((candidate) => candidate.finding === finding.id)?.caveat ?? null;
  const terms = listTermsOf(finding.id, data, layout);
  const rows: Array<readonly [string, string]> = [
    ['Figure', escapeHtml(`${metric.name}: ${metric.value}`)],
    ['Counts', escapeHtml(describeMetricUnit(metric))],
    ['Period', escapeHtml(describeWindow(metric.window))],
    ['Evidence', escapeHtml(CLIENT_SCALE.strength[strength].phrase)],
    ['Second source', escapeHtml(describeSecondSourceForClient(entry.refutation.secondSource, data.inputs))],
    ['Bearing on the questions', escapeHtml(CLIENT_SCALE.impact[impact].phrase)],
    ...(caveat === null ? [] : [['Caveat', renderMarkdown(caveat)] as const]),
    ...(terms.length === 0 ? [] : [['Terms', renderTermList(terms)] as const]),
  ];
  return `<article class="box finding" id="finding-${layout.numbers.get(finding.id)}">
<h4>${escapeHtml(claim)}</h4>
<p>${escapeHtml(meaning)}</p>
${renderDefinitions(rows)}
</article>`;
}

/** Renders a list of notes entries, each followed by links to the findings that it names. */
function renderEntries(
  entries: ReadonlyArray<{ text: string; findings: readonly string[] }>,
  label: string,
  data: ClientReportData,
  layout: FindingLayout,
): string {
  if (entries.length === 0) return NONE;
  const items = entries.map(({ text, findings }) => {
    const links = findings.map((id) => `<li>${renderFindingLink(id, data, layout)}</li>`).join('');
    const basis = findings.length === 0 ? '' : `<p class="basis">${label}:</p><ul>${links}</ul>`;
    return `<li>${renderMarkdown(text)}${basis}</li>`;
  });
  return `<ul>${items.join('\n')}</ul>`;
}

/** Renders a link to a finding's article, with the finding's claim as its text. */
function renderFindingLink(id: string, data: ClientReportData, layout: FindingLayout): string {
  const claim = data.ranked.find((entry) => entry.finding.id === id)?.claim ?? '';
  return `<a href="#finding-${layout.numbers.get(id)}">${escapeHtml(claim)}</a>`;
}

/**
 * Renders each research question with its answer and its findings, then the findings that no question names. A
 * finding that an earlier question already shows is a link to its article.
 */
function renderFindings(data: ClientReportData, layout: FindingLayout): string {
  const questions = data.notes.researchQuestions.map(({ question, answer, findings }, index) => {
    const articles = layout.byQuestion[index] ?? [];
    const shown = new Set(articles.map((entry) => entry.finding.id));
    const repeated = findings.filter((id) => !shown.has(id));
    const links =
      repeated.length === 0
        ? ''
        : `<p class="basis">Also supports this answer:</p><ul>${repeated.map((id) => `<li>${renderFindingLink(id, data, layout)}</li>`).join('')}</ul>`;
    return `<section class="question">
<h3>${escapeHtml(question)}</h3>
${renderMarkdown(answer).trim()}
${articles.map((entry) => renderArticle(entry, data, layout)).join('\n')}
${links}
</section>`;
  });
  const observations =
    layout.observations.length === 0
      ? ''
      : `<section class="observations">
<h3>Further observations</h3>
${layout.observations.map((entry) => renderArticle(entry, data, layout)).join('\n')}
</section>`;
  return [...questions, observations].filter((section) => section !== '').join('\n');
}

/** Renders the header: the study's period, its data sources, and the date of the report. */
function renderHeader(data: ClientReportData): string {
  return renderDefinitions(
    [
      ['Period', escapeHtml(data.inputs.context.window.value ?? 'Not settled')],
      ['Data sources', escapeHtml(data.inputs.sources.map((source) => source.name).join(', '))],
      ['Prepared', escapeHtml(formatDate(data.now.toISOString().slice(0, 10)))],
    ],
    'meta',
  );
}

/** Renders the notes' open questions for one addressee, each with the findings that depend on it. */
function renderOpenQuestions(
  data: ClientReportData,
  layout: FindingLayout,
  addressee: (typeof ADDRESSEES)[number],
): string {
  return renderEntries(
    data.notes.openQuestions
      .filter((entry) => entry.addressee === addressee)
      .map((entry) => ({ text: entry.question, findings: entry.findings })),
    'Affects',
    data,
    layout,
  );
}

/**
 * Renders the definition of each phrase of `CLIENT_SCALE` and of each result of `CLIENT_SECOND_SOURCE`, under the label
 * that an article gives it.
 */
function renderScale(): string {
  const groups = [
    ['Evidence', Object.values(CLIENT_SCALE.strength)],
    ['Second source', Object.values(CLIENT_SECOND_SOURCE.definitions)],
    ['Bearing on the questions', Object.values(CLIENT_SCALE.impact)],
  ] as const;
  return groups
    .map(
      ([label, entries]) =>
        `<h4>${label}</h4>\n${renderDefinitions(entries.map(({ phrase, definition }) => [escapeHtml(phrase), escapeHtml(definition)]))}`,
    )
    .join('\n');
}

/** Renders terms with their definitions. */
function renderTermList(terms: ReportNotes['terms']): string {
  return renderDefinitions(terms.map(({ term, definition }) => [escapeHtml(term), renderMarkdown(definition)]));
}

/** Renders the terms that name no finding, which no article defines. */
function renderTerms(data: ClientReportData): string {
  const terms = data.notes.terms.filter(({ findings }) => findings.length === 0);
  return terms.length === 0 ? NONE : renderTermList(terms);
}

// endregion | Helpers
