import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { writeQueue } from '../queue.ts';
import { readReview } from '../review.ts';
import { writeJsonFile } from '../run-files.ts';
import { buildThemeFinding, buildThemes, makeRefutedThemedRun, writeThemes } from '../test-utils/themes-fixture.ts';
import { makeTwoSourceRun, SUPPORTING_AGGREGATE } from '../test-utils/two-source-run.ts';

const SECOND_EXCERPT = { finding: 'PN-F01', source: 'intercom', theme: 'T01', conversation: 'C0002' };
const CONFIRMED = [{ finding: 'PN-F01', disposition: 'confirmed', reason: 'Plausible.' }];
const DISPOSED = [{ ...CONFIRMED[0], asRecommended: true }];

describe('writeQueue with theme evidence', () => {
  it("states a theme's count against the customer conversations, not the sample", () => {
    const runDir = makeRefutedThemedRun();

    writeQueue(runDir);

    const queue = readQueue(runDir);
    expect(queue).toContain('- **Theme**: Invoice errors (intercom T01): 12 of 48 customer conversations (25%)');
    expect(queue).not.toContain('of 60');
  });

  it('lists each quoted excerpt by its conversation, and asks for the review for names', () => {
    const runDir = makeRefutedThemedRun();

    expect(writeQueue(runDir).excerpts).toBe(2);

    const queue = readQueue(runDir);
    expect(queue).toContain("Read every excerpt below for a person's name");
    expect(queue).toContain('  - intercom T01 C0002: "the invoice total is wrong again"');
  });

  it('lists an excerpt of several paragraphs on one line, inside its list item', () => {
    const runDir = makeRefutedThemedRun('the invoice total\n\n- is wrong again');

    writeQueue(runDir);

    expect(readQueue(runDir)).toContain('  - intercom T01 C0002: "the invoice total - is wrong again"\n');
  });

  it('marks an excerpt that the run recommends removing', () => {
    const runDir = makeRefutedThemedRun();
    writeJsonFile(path.join(runDir, 'recommendations.json'), {
      recommendations: CONFIRMED,
      removeExcerpts: [SECOND_EXCERPT],
    });

    writeQueue(runDir);

    expect(readQueue(runDir)).toContain('"the invoice total is wrong again" (recommended for removal)');
  });

  it('refuses a recommended removal of an excerpt that the finding does not quote', () => {
    const runDir = makeRefutedThemedRun();
    writeJsonFile(path.join(runDir, 'recommendations.json'), {
      recommendations: CONFIRMED,
      removeExcerpts: [{ ...SECOND_EXCERPT, conversation: 'C0003' }],
    });

    expect(() => writeQueue(runDir)).toThrow(expect.objectContaining({ code: 'unknown-excerpt' }));
  });

  it('refuses a theme that a later tally removed from the theme file', () => {
    const runDir = makeRefutedThemedRun();
    writeThemes(runDir, buildThemes({ themes: [] }));

    expect(() => writeQueue(runDir)).toThrow(expect.objectContaining({ code: 'unknown-theme' }));
  });
});

describe(readReview, () => {
  it('reports the excerpts as unreviewed until the dispositions record the review', () => {
    const runDir = makeRefutedThemedRun();

    expect(readReview(runDir)[0]?.excerptsReviewed).toBe(false);
  });

  it('marks the excerpts that the recorded review removed', () => {
    const runDir = makeRefutedThemedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Robin',
      excerptReview: { removed: [SECOND_EXCERPT] },
      dispositions: DISPOSED,
    });

    const [entry] = readReview(runDir);

    expect(entry?.excerptsReviewed).toBe(true);
    expect(entry?.excerpts.map((excerpt) => [excerpt.conversation, excerpt.removed])).toEqual([
      ['C0001', false],
      ['C0002', true],
    ]);
  });

  it('refuses a recorded removal of an excerpt that the finding does not quote', () => {
    const runDir = makeRefutedThemedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Robin',
      excerptReview: { removed: [{ ...SECOND_EXCERPT, theme: 'T03' }] },
      dispositions: DISPOSED,
    });

    expect(() => readReview(runDir)).toThrow(expect.objectContaining({ code: 'unknown-excerpt' }));
  });
});

describe('writeQueue with second-source results', () => {
  it("states each finding's result, and the comparison of a result that was tested", () => {
    const runDir = makeTwoSourceRun({ 'PN-F01': SUPPORTING_AGGREGATE }, [
      buildThemeFinding(),
      buildThemeFinding({ id: 'PN-F02' }),
    ]);

    writeQueue(runDir);

    const queue = readQueue(runDir);
    expect(queue).toContain(
      '- **Second source**: supports, by feature-area billing: app-dump FA-1-01 (invoices-corrected).',
    );
    expect(queue).toContain('- **Second source**: cannot-test.');
  });
});

// region | Helpers

/** Reads the run's review queue. */
function readQueue(runDir: string): string {
  return readFileSync(path.join(runDir, 'queue.md'), 'utf8');
}

// endregion | Helpers
