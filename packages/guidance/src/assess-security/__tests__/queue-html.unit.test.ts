import { readFileSync } from 'node:fs';
import path from 'node:path';

import { type Document, Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';

import { renderQueueHtml } from '../queue-html.ts';
import { renderQueue } from '../queue-markdown.ts';
import { type QueueFile, QueueFileSchema } from '../queue-schemas.ts';
import { appendRecords } from '../records.ts';
import { ADDED_LIMIT, ADDING_REVIEWER, buildAddedRun, runAdd, runQueue } from '../test-utils/build-added-run.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildQueuedRetest, requeue } from '../test-utils/build-match-retest.ts';
import { buildRecommendedRun } from '../test-utils/build-recommended-run.ts';
import { buildFollowUp } from '../test-utils/build-records.ts';

/** A value that breaks out of its element or attribute unless the page escapes it. */
const PAYLOAD = `<b data-probe="1">&"'</b>`;

/** The enum values of the queue, which the renderer branches on and the probe therefore leaves as they are. */
const ENUM_VALUES: ReadonlySet<string> = new Set([
  'agree',
  'carried',
  'challenged',
  'changed',
  'confirmed',
  'coverage',
  'critical',
  'disagree',
  'dismissed-lead',
  'disputed',
  'duplicate-of',
  'false-positive',
  'finding',
  'fixed',
  'follow-up',
  'full',
  'high',
  'link',
  'low',
  'medium',
  'no-recommendation',
  'not-retested',
  'open',
  'outside-export',
  'recommendation',
  'rehearsal',
  'rejected',
  'review',
  'risk-based',
  'ruling',
  'sensitive-code',
  'severity',
  'untraced-flow',
  'upheld',
]);

const NOW = new Date('2026-12-19T12:00:00.000Z');

describe('renderQueueHtml', () => {
  it('escapes every value taken from the queue', () => {
    const probed = probeStrings(readQueue(buildCompleteQueueRun()));

    const document = parsePage(renderQueueHtml(probed));

    expect(document.querySelectorAll('[data-probe]')).toHaveLength(0);
    const text = document.body.textContent;
    expect(text.split(PAYLOAD).length - 1).toBeGreaterThan(20);
  });

  it('leads with the findings that need a ruling, then the sensitive code, then the collapsed classes', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const headings = Array.from(document.querySelectorAll('h2'), (heading) => heading.textContent);
    expect(headings).toEqual([
      'How to read this page',
      'Findings that need a ruling (3)',
      'Sensitive code to read (1)',
      'Other rows',
    ]);
    const cards = Array.from(document.querySelectorAll('section[aria-labelledby="rulings"] article'));
    expect(cards.map((card) => card.id)).toEqual(['M03', 'M01', 'M02']);
    const m02 = cards[2];
    expect(Array.from(m02?.querySelectorAll('.tag') ?? [], (tag) => tag.textContent)).toEqual(['medium']);
    expect(m02?.textContent).toContain('Needs your ruling: a challenger disagreed with the recommendation.');
    expect(cards[0]?.querySelector('.tag.severity-critical')?.textContent).toBe('critical');
    expect(document.querySelector('#C01')?.textContent).toContain('Relied on by M03, L1: The session lookup.');
  });

  it("states a sensitive file's findings and its lenses on separate lines, each lens by its label and batch", () => {
    const queue = readQueue(buildCompleteQueueRun());
    const reports = ['owasp-top-10-17', 'supplementary'];
    const readers = [
      { label: 'OWASP Top 10:2025', batch: 17 },
      { label: 'Supplementary', batch: null },
    ];
    const withReaders: QueueFile = {
      ...queue,
      rows: queue.rows.map((row) =>
        row.type === 'sensitive-code'
          ? { ...row, byFile: row.byFile?.map((entry) => ({ ...entry, reports, readers })) }
          : row,
      ),
    };

    const card = parsePage(renderQueueHtml(withReaders)).querySelector('#C01');

    const lines = Array.from(card?.querySelectorAll('p.secondary') ?? [], (line) => line.textContent);
    expect(lines).toEqual(['Findings in this file: M01', 'Read by: OWASP Top 10:2025, batch 17; Supplementary']);
    expect(card?.textContent).not.toContain('owasp-top-10-17');
    expect(card?.querySelector(':scope h4 > code')?.textContent).toBe('app/auth/session.ts');
  });

  it('marks the locations and the scored severities in run text, leaving backticked spans as they are', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const row = queue.rows.find((candidate) => candidate.type === 'finding');
    if (row?.type !== 'finding') throw new Error('The complete queue lacks a finding.');
    row.item.flaw = 'At app/db.ts:3-5 the lookup is high (L2×I3), and `low (L1×I1) at a.ts:1` is quoted.';

    const document = parsePage(renderQueueHtml(queue));

    const flaw = document.querySelector(`#${row.id} dd:nth-of-type(2)`);
    expect(Array.from(flaw?.querySelectorAll('code') ?? [], (code) => code.textContent)).toEqual([
      'app/db.ts:3-5',
      'L2×I3',
      'low (L1×I1) at a.ts:1',
    ]);
    expect(flaw?.querySelector('.severity-high')?.textContent).toBe('high');
    expect(flaw?.querySelector('code[title]')?.getAttribute('title')).toBe('likelihood 2 × impact 3');
  });

  it('sets paths and reply lines at the body text size, keeping the score chip and the file heading at theirs', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const row = queue.rows.find((candidate) => candidate.type === 'finding');
    if (row?.type !== 'finding') throw new Error('The complete queue lacks a finding.');
    row.item.flaw = 'At app/db.ts:3-5 the lookup is high (L2×I3), and `app/db.ts` is quoted.';

    const document = parsePage(renderQueueHtml(queue));
    const window = document.defaultView;
    const fontSizeOf = (selector: string): string | undefined => {
      const element = document.querySelector(selector);
      return element === null ? undefined : window?.getComputedStyle(element).fontSize;
    };

    const flaw = `#${row.id} dd:nth-of-type(2)`;
    expect({
      backticked: fontSizeOf(`${flaw} code:not([class])`),
      heading: fontSizeOf('h4 > code'),
      location: fontSizeOf(`${flaw} code.location`),
      sampleReply: fontSizeOf('pre > code'),
      score: fontSizeOf(`${flaw} code.score`),
    }).toEqual({ backticked: '14px', heading: '15px', location: '14px', sampleReply: '14px', score: '13px' });
  });

  it('leaves an unpaired backtick literal and marks the text after it', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const row = queue.rows.find((candidate) => candidate.type === 'finding');
    if (row?.type !== 'finding') throw new Error('The complete queue lacks a finding.');
    row.item.flaw = 'The shell treats a ` as a substitution, so the handler at app/db.ts:3 runs it.';

    const document = parsePage(renderQueueHtml(queue));

    const flaw = document.querySelector(`#${row.id} dd:nth-of-type(2)`);
    expect(flaw?.textContent).toBe(row.item.flaw);
    expect(Array.from(flaw?.querySelectorAll('code') ?? [], (code) => code.textContent)).toEqual(['app/db.ts:3']);
  });

  it('states each class with its count and linked exceptions above a disclosure of its rows', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const blocks = Array.from(document.querySelectorAll('section[aria-labelledby="others"] > .class-block'));
    expect(blocks.map((block) => block.id)).toEqual([
      'other-findings',
      'dismissed-leads',
      'untraced-flows',
      'unread-files',
    ]);
    expect(blocks.map((block) => block.querySelector(':scope > p')?.textContent)).toEqual([
      'Other findings: none',
      'Dismissed leads: 1 row. 1 without a recommendation, which the reply must name. Not confirmed: semgrep-01 (none).',
      'Untraced flows: 1 row. 1 without a recommendation, which the reply must name. Not confirmed: U01 (none).',
      'Unread files: 1 row. 1 without a recommendation, which the reply must name. Not confirmed: G01 (none).',
    ]);
    const exceptions = blocks.map((block) => block.querySelector(':scope > p a')?.getAttribute('href') ?? null);
    expect(exceptions).toEqual([null, '#semgrep-01', '#U01', '#G01']);
    const summaries = Array.from(
      document.querySelectorAll('details.group > summary'),
      (summary) => summary.textContent,
    );
    expect(summaries).toEqual([
      'Rows of dismissed leads (1)',
      'Rows of untraced flows (1)',
      'Rows of unread files (1)',
    ]);
    expect(blocks[0]?.querySelector('details')).toBeNull();
    expect(document.querySelectorAll('summary a')).toHaveLength(0);
  });
});

describe('an added finding on the page', () => {
  it("states the reviewer who raised it and the reason, escaping the queue's values", () => {
    const queue = readQueue(buildAddedRun({ refuted: true }));
    const origin = `raised by ${ADDING_REVIEWER} at stage 5, round 1: Found while reading the sensitive export code.`;

    const card = parsePage(renderQueueHtml(queue)).querySelector('#M04');

    expect(card?.textContent).toContain(`Origin${origin}`);
    expect(renderQueue(queue)).toContain(`- Origin: ${origin}`);
    expect(parsePage(renderQueueHtml(probeStrings(queue))).querySelectorAll('[data-probe]')).toHaveLength(0);
  });
});

describe("the reviewer's limits on the page", () => {
  it('lists each limit with its origin and question, links its row, and escapes its values', () => {
    const runDir = buildCompleteQueueRun();
    expect(runAdd(runDir, { reviewer: ADDING_REVIEWER, limits: [ADDED_LIMIT] })).toMatchObject({ ok: true });
    expect(runQueue(runDir)).toMatchObject({ ok: true });
    const queue = readQueue(runDir);
    const text = `L01: ${ADDED_LIMIT.subject}. ${ADDED_LIMIT.reason} Raised by ${ADDING_REVIEWER} while reading C01. Question for the client: ${ADDED_LIMIT.question}`;

    const document = parsePage(renderQueueHtml(queue));

    const section = document.querySelector('section[aria-labelledby="limits"]');
    expect(section?.querySelector(':scope h2')?.textContent).toBe('Limits and questions raised in review (1)');
    expect(section?.querySelector(':scope li')?.textContent).toBe(text);
    expect(section?.querySelector(':scope li a')?.getAttribute('href')).toBe('#C01');
    expectEveryLinkToResolve(document);
    expect(renderQueue(queue)).toContain(`## Limits and questions raised in review\n\n`);
    expect(renderQueue(queue)).toContain(`- ${text}`);
    expect(parsePage(renderQueueHtml(probeStrings(queue))).querySelectorAll('[data-probe]')).toHaveLength(0);
  });

  it('leaves the section out of a queue without limits', () => {
    const queue = readQueue(buildCompleteQueueRun());

    expect(parsePage(renderQueueHtml(queue)).querySelector('section[aria-labelledby="limits"]')).toBeNull();
    expect(renderQueue(queue)).not.toContain('Limits and questions');
  });
});

describe('card grids on the page', () => {
  it('lays each run of cards in one grid, in the order of its section', () => {
    const complete = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));
    const recommended = parsePage(renderQueueHtml(readQueue(buildRecommendedRun())));
    const retest = parsePage(renderQueueHtml(requeue(buildQueuedRetest())));

    expect(listGridCardIds(complete, 'section[aria-labelledby="rulings"]')).toEqual(['M03', 'M01', 'M02']);
    expect(listGridCardIds(complete, 'section[aria-labelledby="sensitive"]')).toEqual(['C01']);
    expect(listGridCardIds(recommended, '#other-findings .details-body')).toEqual(['M02']);
    expect(listGridCardIds(retest, 'section[aria-labelledby="follow-ups"]')).toEqual(['M01', 'M02', 'M03']);
    expectEveryLinkToResolve(complete);
  });
});

describe('row references on the page', () => {
  it('links each row ID that a field cites, and each link reaches an anchor on the page', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const card = document.querySelector('#C01');
    const cited = Array.from(card?.querySelectorAll('a') ?? [], (link) => link.getAttribute('href'));
    expect(cited).toEqual(['#M01', '#M03']);
    expectEveryLinkToResolve(document);
  });

  it('links a row ID in run text only as a whole token, outside code spans and locations', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const row = queue.rows.find((candidate) => candidate.type === 'finding');
    if (row?.type !== 'finding') throw new Error('The complete queue lacks a finding.');
    row.item.flaw = 'Like M02, not `M03`, src/M02.ts:3, M020, or M99, as M03.';

    const document = parsePage(renderQueueHtml(queue));

    const flaw = document.querySelector(`#${row.id} dd:nth-of-type(2)`);
    expect(flaw?.textContent).toBe(row.item.flaw.replaceAll('`', ''));
    expect(Array.from(flaw?.querySelectorAll('a') ?? [], (link) => link.getAttribute('href'))).toEqual([
      '#M02',
      '#M03',
    ]);
  });

  it('links the rows that a retest page cites, each link reaching an anchor', () => {
    const document = parsePage(
      renderQueueHtml(
        requeue(
          buildQueuedRetest({ recommendations: [{ row: 'M08', disposition: 'rejected', reason: 'Bound now.' }] }),
        ),
      ),
    );

    expectEveryLinkToResolve(document);
  });
});

describe('other findings on the page', () => {
  it('expands each into a card with the fields of a ruling card, anchored by its row ID', () => {
    const queue = readQueue(buildRecommendedRun());
    const challenge = { verdict: 'agree' as const, argument: 'The query is bound.', evidence: ['app/db.ts:3'] };
    const rows = queue.rows.map((row) => (row.id === 'M02' && row.type === 'finding' ? { ...row, challenge } : row));

    const document = parsePage(renderQueueHtml({ ...queue, rows }));

    const card = document.querySelector('#M02');
    expect(card?.matches('details article.card')).toBe(true);
    expect(Array.from(card?.querySelectorAll('dt') ?? [], (term) => term.textContent)).toEqual([
      'Location',
      'Flaw',
      'Lens severity',
      'Confidence',
      'Refuter',
      'Recommendation',
      'Challenge',
    ]);
    const fields = Object.fromEntries(
      Array.from(card?.querySelectorAll('dt') ?? [], (term) => [term.textContent, term.nextElementSibling.textContent]),
    );
    expect(fields).toMatchObject({
      Flaw: 'The handler returns any account without checking its owner.',
      Confidence: 'high',
      Refuter: 'disputed at low L1×I2: The query is parameterized | escaped. (from memory)',
      Challenge: 'agrees: The query is bound. (app/db.ts:3)',
    });
    const tags = card?.querySelector('.tags');
    expect(Array.from(tags?.querySelectorAll('.tag') ?? [], (tag) => tag.textContent)).toEqual(['medium']);
    expect(card?.textContent).not.toContain('Needs your ruling');
  });
});

describe('the pointer to the other findings', () => {
  it('links the other findings from the findings that need a ruling', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildRecommendedRun())));

    const guide = document.querySelector('section[aria-labelledby="rulings"] .guide');
    expect(guide?.textContent).toMatch(/ The 1 finding that does not need a ruling is under Other findings\.$/);
    expect(guide?.querySelector('a')?.getAttribute('href')).toBe('#other-findings');
    expect(document.querySelector('#other-findings')?.querySelector('#M02')).not.toBeNull();
  });

  it('is absent while every finding needs a ruling', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const guide = document.querySelector('section[aria-labelledby="rulings"] .guide');
    expect(guide?.textContent).not.toContain('do not need a ruling');
    expect(guide?.querySelector('a')).toBeNull();
  });
});

describe('unread files on the page', () => {
  it('names each file of a group as code in a start-aligned cell', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const row = document.querySelector('tr#G01');
    const cell = row?.querySelector('td[data-label="Files"]');
    expect(Array.from(cell?.querySelectorAll('code') ?? [], (code) => code.textContent)).toEqual(['scripts/build.ts']);
    expect(cell?.className).toBe('');
  });
});

describe('class tables on the page', () => {
  it('names each table and its scroll region by a caption that repeats the class title', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const tables = Array.from(document.querySelectorAll('table'));
    expect(tables.map((table) => table.querySelector('caption')?.textContent)).toEqual([
      'Dismissed leads',
      'Untraced flows',
      'Unread files',
    ]);
    for (const table of tables) {
      const captionId = table.querySelector('caption')?.id;
      const region = table.parentElement;
      expect(table.getAttribute('aria-labelledby')).toBe(captionId);
      expect(region?.getAttribute('role')).toBe('region');
      expect(region?.getAttribute('aria-labelledby')).toBe(captionId);
      expect(region?.getAttribute('tabindex')).toBe('0');
    }
    expect(new Set(tables.map((table) => table.querySelector('caption')?.id)).size).toBe(tables.length);
  });

  it("makes each row's ID its header and labels each other cell with its column heading", () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const row = document.querySelector('tr#U01');
    const headings = Array.from(
      row?.closest('table')?.querySelectorAll(':scope > thead th') ?? [],
      (heading) => heading.textContent,
    );
    const header = row?.firstElementChild;
    expect(header?.tagName).toBe('TH');
    expect(header?.getAttribute('scope')).toBe('row');
    expect(header?.getAttribute('role')).toBe('rowheader');
    expect(header?.textContent).toBe('U01');
    expect(Array.from(row?.querySelectorAll('td') ?? [], (cell) => cell.getAttribute('data-label'))).toEqual(
      headings.slice(1),
    );
  });

  it("holds each cell's content in one block that caps its line length", () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const cells = Array.from(document.querySelectorAll('td'));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(Array.from(cell.children, (child) => child.className)).toEqual(['cell']);
    }
    expect(document.querySelector('tr#G01 td[data-label="Files"] .cell code')?.textContent).toBe('scripts/build.ts');
  });

  it('marks a location in a table cell as a location, which the page keeps on one line', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const location = document.querySelector('tr#semgrep-01 td[data-label="Location"] code');
    expect(location?.className).toBe('location');
    expect(location?.textContent).toMatch(/:\d+/);
  });

  it('gives every part of a table its table role explicitly', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const table = document.querySelector('table');
    if (table === null) throw new Error('The complete queue lacks a table.');
    const roles: Record<string, string> = {
      TABLE: 'table',
      THEAD: 'rowgroup',
      TBODY: 'rowgroup',
      TR: 'row',
      TD: 'cell',
    };
    const parts = [table, ...Array.from(table.querySelectorAll(':scope > thead, :scope > tbody, tr, td'))];
    for (const element of parts) {
      expect(element.getAttribute('role')).toBe(roles[element.tagName]);
    }
    const headings = Array.from(table.querySelectorAll(':scope > thead th'));
    for (const heading of headings) {
      expect(heading.getAttribute('role')).toBe('columnheader');
    }
  });
});

describe('renderQueueHtml in a retest', () => {
  it('escapes every value of the follow-up rows and the gaps', () => {
    const runDir = buildQueuedRetest();
    appendRecords(runDir, [buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null })], NOW);

    const document = parsePage(renderQueueHtml(probeStrings(requeue(runDir))));

    expect(document.querySelectorAll('[data-probe]')).toHaveLength(0);
  });

  it('places the follow-ups after the rulings, the row that needs an outcome first and tagged', () => {
    const document = parsePage(
      renderQueueHtml(
        requeue(
          buildQueuedRetest({ recommendations: [{ row: 'M08', disposition: 'rejected', reason: 'Bound now.' }] }),
        ),
      ),
    );

    const headings = Array.from(document.querySelectorAll('h2'), (heading) => heading.textContent);
    expect(headings).toEqual([
      'How to read this page',
      'Findings that need a ruling (3)',
      'Follow-ups on earlier findings (3)',
      'Sensitive code to read (0)',
      'Other rows',
    ]);
    const cards = Array.from(document.querySelectorAll('section[aria-labelledby="follow-ups"] article'));
    expect(cards.map((card) => card.id)).toEqual(['M02', 'M01', 'M03']);
    expect(Array.from(cards[0]?.querySelectorAll('.tag') ?? [], (tag) => tag.textContent)).toEqual([
      'Needs an outcome',
    ]);
    expect(cards[0]?.querySelector('.tag.warning')).not.toBeNull();
    expect(cards[1]?.querySelectorAll('.tag')).toHaveLength(0);
    expect(Array.from(cards[2]?.querySelectorAll('.tag') ?? [], (tag) => tag.textContent)).toEqual([
      'Prefilled: not-retested',
    ]);
    expect(cards[0]?.querySelector(':scope dd a')?.getAttribute('href')).toBe('#M08');
  });

  it('lists the gaps above the rulings once the run has drafts, each linking a row on the page', () => {
    const runDir = buildQueuedRetest();
    expect(parsePage(renderQueueHtml(requeue(runDir))).querySelector('#gaps')).toBeNull();
    appendRecords(runDir, [buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null })], NOW);

    const document = parsePage(renderQueueHtml(requeue(runDir)));

    expect(document.querySelector('h2')?.textContent).toBe('Before the seal (4)');
    const targets = Array.from(document.querySelectorAll('ul.gap-list a'), (link) => link.getAttribute('href'));
    expect(targets).toEqual(['#M06', '#M07', '#M08', '#M02']);
    for (const target of targets) expect(document.querySelector(target ?? '')).not.toBeNull();
  });
});

describe('renderQueueHtml explanations', () => {
  it('makes each category label the toggle of a panel with its Look-for text, CWE links, and source', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const toggle = document.querySelector('#M03 details.category');
    expect(toggle?.querySelector(':scope > summary > h3')?.textContent).toBe(
      'M03: OWASP Top 10:2025 A01: Broken Access Control',
    );
    const panel = toggle?.querySelector('.category-panel');
    expect(panel?.textContent).toMatch(/^An action or a record that a user reaches/);
    expect(panel?.textContent).not.toContain('Broken Access Control');
    const links = Array.from(panel?.querySelectorAll('a') ?? [], (link) => link.getAttribute('href'));
    expect(links).toContain('https://cwe.mitre.org/data/definitions/22.html');
    expect(links).toContain('https://top10.owasp.org/2025/');
    expect(document.querySelector('#M01 .category-panel')?.textContent).toContain(
      'Drawn from: ASVS 5.0.0, V9 Self-contained Tokens.',
    );
  });

  it('marks a rejected or changed recommendation and leaves a confirmed one unmarked', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const marks = (id: string) => Array.from(document.querySelectorAll(`#${id} .mark`), (mark) => mark.textContent);
    expect(marks('M01')).toEqual([]);
    expect(marks('M02')).toEqual(['rejected']);
    expect(marks('M03')).toEqual(['changed']);
  });

  it('defines its terms, lists the reply rules, and shows a sample reply with a line per kind of row', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const terms = Array.from(document.querySelectorAll('dl.legend dt'), (term) => term.textContent);
    expect(terms).toEqual(
      expect.arrayContaining(['Lens', 'Refuter', 'Challenger', '(from memory)', 'Score', 'Decision', 'Relied on by']),
    );
    expect(document.querySelector('dl.legend')?.textContent).toContain('6 is high');
    expect(document.querySelectorAll('ul.rules li').length).toBeGreaterThan(3);
    expect(document.querySelector('pre code')?.textContent.split('\n')).toEqual([
      'M01 changed to L1×I3 if {condition}: {reason}',
      'semgrep-01 rejected: {reason}',
      'U01 confirmed: {reason}',
      'read C01',
      'G01 confirmed: {reason}',
    ]);
  });

  it("gives another finding's label its category panel and marks its rejected recommendation", () => {
    const document = parsePage(renderQueueHtml(readQueue(buildRecommendedRun())));

    const card = document.querySelector('#other-findings #M02');
    expect(card?.querySelector(':scope details.category > summary')?.textContent).toBe(
      'M02: OWASP Top 10:2025 A05: Injection',
    );
    expect(Array.from(card?.querySelectorAll('.mark') ?? [], (mark) => mark.textContent)).toEqual(['rejected']);
  });

  it('renders a queue written before categories and scope, its labels as text', () => {
    const {
      categories: _categories,
      repository: _repository,
      scope: _scope,
      ...queue
    } = readQueue(buildCompleteQueueRun());

    const document = parsePage(renderQueueHtml(queue));

    expect(document.querySelectorAll('details.category')).toHaveLength(0);
    expect(document.querySelector('#M03 h3')?.textContent).toBe('M03: OWASP Top 10:2025 A01');
  });
});

// region | Helpers

/** Asserts that the page has links and that each one names the ID of an element on the page. */
function expectEveryLinkToResolve(document: Document): void {
  const targets = Array.from(document.querySelectorAll('a[href^="#"]'), (link) => link.getAttribute('href') ?? '');
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) expect(document.getElementById(target.slice(1)), target).not.toBeNull();
}

/** Lists the IDs of the cards in the one card grid inside a container, asserting that the grid is the only one. */
function listGridCardIds(document: Document, container: string): string[] {
  const grids = document.querySelectorAll(`${container} .card-grid`);
  expect(grids).toHaveLength(1);
  return Array.from(grids[0]?.querySelectorAll(':scope > article.card') ?? [], (card) => card.id);
}

/** Parses a page into a happy-dom document. */
function parsePage(html: string): Document {
  const window = new Window();
  window.document.write(html);
  return window.document;
}

/** Replaces every string of the queue that is not an enum value with the probe payload, keeping its shape. */
function probeStrings(queue: QueueFile): QueueFile {
  const json = JSON.stringify(queue, (_key, value: unknown) =>
    typeof value === 'string' && !ENUM_VALUES.has(value) ? PAYLOAD : value,
  );
  // `JSON.parse` returns `any`; the typed local narrows it to the queue's shape without the schema's string checks,
  // which the payload fails by design.
  const probed: QueueFile = JSON.parse(json);
  return probed;
}

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): QueueFile {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers
