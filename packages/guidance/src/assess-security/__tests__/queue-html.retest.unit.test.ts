import { describe, expect, it } from 'vitest';

import { renderQueueHtml } from '../queue-html.ts';
import { appendRecords } from '../records.ts';
import { buildQueuedRetest, requeue } from '../test-utils/build-match-retest.ts';
import { buildFollowUp } from '../test-utils/build-records.ts';
import { parsePage, probeStrings } from '../test-utils/queue-page.ts';

const NOW = new Date('2026-12-19T12:00:00.000Z');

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
