import { readFileSync } from 'node:fs';
import path from 'node:path';

import { type Document, Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';

import { renderQueueHtml } from '../queue-html.ts';
import { type QueueFile, QueueFileSchema } from '../schemas.ts';
import { addEarlierRow } from '../test-utils/add-earlier-row.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';

/** A value that breaks out of its element or attribute unless the page escapes it. */
const PAYLOAD = `<b data-probe="1">&"'</b>`;

/** The enum values of the queue, which the renderer branches on and the probe therefore leaves as they are. */
const ENUM_VALUES: ReadonlySet<string> = new Set([
  'agree',
  'challenged',
  'changed',
  'confirmed',
  'coverage',
  'critical',
  'disagree',
  'dismissed-lead',
  'disputed',
  'earlier-finding',
  'finding',
  'full',
  'high',
  'low',
  'medium',
  'no-recommendation',
  'rehearsal',
  'rejected',
  'review',
  'risk-based',
  'sensitive-code',
  'severity',
  'untraced-flow',
  'upheld',
]);

describe('renderQueueHtml', () => {
  it('escapes every value taken from the queue', () => {
    const probed = probeStrings(addEarlierRow(readQueue(buildCompleteQueueRun())));

    const document = parsePage(renderQueueHtml(probed));

    expect(document.querySelectorAll('[data-probe]')).toHaveLength(0);
    const text = document.body.textContent;
    expect(text.split(PAYLOAD).length - 1).toBeGreaterThan(20);
  });

  it('leads with the findings that need a ruling, then the sensitive code, then the collapsed classes', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const headings = Array.from(document.querySelectorAll('h2'), (heading) => heading.textContent);
    expect(headings).toEqual(['Findings that need a ruling (3)', 'Sensitive code to read (1)', 'Other rows']);
    const cards = Array.from(document.querySelectorAll('section[aria-labelledby="rulings"] article'));
    expect(cards.map((card) => card.id)).toEqual(['M01', 'M02', 'M03']);
    const m02Tags =
      cards[1] === undefined ? [] : Array.from(cards[1].querySelectorAll('.tag'), (tag) => tag.textContent);
    expect(m02Tags).toEqual(['medium', 'challenged']);
    expect(cards[2]?.querySelector('.tag.severity-critical')?.textContent).toBe('critical');
    expect(document.querySelector('#C01')?.textContent).toContain('Relied on by M03, L1: The session lookup.');
  });

  it("puts a retest's earlier findings after the rulings, each with its earlier severity and what to reply", () => {
    const document = parsePage(renderQueueHtml(addEarlierRow(readQueue(buildCompleteQueueRun()))));

    const headings = Array.from(document.querySelectorAll('h2'), (heading) => heading.textContent);
    expect(headings).toEqual([
      'Findings that need a ruling (3)',
      'Earlier findings to recheck (1)',
      'Sensitive code to read (1)',
      'Other rows',
    ]);
    const card = document.querySelector('section[aria-labelledby="earlier"] article#M09');
    expect(card?.querySelector('h3')?.textContent).toBe('M09: OWASP Top 10:2025 A01: Broken Access Control');
    expect(card?.querySelector('.tag.severity-high')?.textContent).toBe('high');
    expect(card?.textContent).toContain('File in this export');
    expect(document.querySelector('header')?.textContent).toContain('Each earlier finding to recheck takes its own');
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

  it('collapses each non-empty class into a summary that names its count and its exceptions', () => {
    const document = parsePage(renderQueueHtml(readQueue(buildCompleteQueueRun())));

    const summaries = Array.from(document.querySelectorAll('details > summary'), (summary) => summary.textContent);
    expect(summaries).toEqual([
      'Dismissed leads: 1: 1 without a recommendation. Exceptions: semgrep-01 (none)',
      'Untraced flows: 1: 1 without a recommendation. Exceptions: U01 (none)',
      'Unread files: 1: 1 without a recommendation. Exceptions: G01 (none)',
    ]);
    expect(document.querySelector('section[aria-labelledby="others"] .card')?.textContent).toContain(
      'Other findings: none',
    );
  });
});

// region | Helpers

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
