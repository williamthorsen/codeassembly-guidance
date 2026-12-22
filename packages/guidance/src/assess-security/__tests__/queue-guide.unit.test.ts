import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildHeader,
  buildSampleReply,
  FOLLOW_UP_REPLY_GUIDE,
  formatRulingReasons,
  LEGEND,
  listReplyRules,
  REPLY_RULES,
} from '../queue-guide.ts';
import { type QueueFile, QueueFileSchema } from '../queue-schemas.ts';
import { buildQueueView } from '../queue-view.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildQueuedRetest, requeue } from '../test-utils/build-match-retest.ts';

describe(buildHeader, () => {
  it('names what was reviewed, the repository, the commit, the brief version, and the count of each kind of row', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(buildHeader(view)).toMatch(
      /^Rehearsal, whose report is not a deliverable, of `\.` in `repo` at commit `a{40}`\. Security-review brief version \d+\. 7 rows: 3 findings, 1 dismissed lead, 1 untraced flow, 1 sensitive-code row, 1 unread-file group\.$/,
    );
  });

  it('leaves out the scope and the repository of an earlier queue that lacks them', () => {
    const { scope: _scope, repository: _repository, ...queue } = readQueue(buildCompleteQueueRun());

    expect(buildHeader(buildQueueView({ ...queue, purpose: 'review' }))).toMatch(/^Review at commit `a{40}`\./);
  });
});

describe(buildSampleReply, () => {
  it('gives one line for the first row of each kind, a finding with a condition', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(buildSampleReply(view)).toEqual([
      'M01 changed to L1×I3 if {condition}: {reason}',
      'semgrep-01 rejected: {reason}',
      'U01 confirmed: {reason}',
      'read C01',
      'G01 confirmed: {reason}',
    ]);
  });
});

describe('REPLY_RULES and LEGEND', () => {
  it('show placeholders in braces, never a template interpolation', () => {
    const text = [...REPLY_RULES, ...LEGEND.flat()].join('\n');

    expect(text).not.toContain('${');
    expect(text).toContain('`{ID} confirmed: {reason}`');
  });
});

describe(formatRulingReasons, () => {
  it('states every reason in one sentence, the severity by name', () => {
    const [ruling] = buildQueueView(readQueue(buildCompleteQueueRun())).rulings;
    if (ruling === undefined) throw new Error('the fixture has no ruling');

    expect(formatRulingReasons(ruling.row, ['severity', 'no-recommendation', 'challenged'])).toBe(
      'Needs your ruling: rated critical; the run did not recommend a disposition; a challenger disagreed with the recommendation.',
    );
  });
});

describe('the guide in a retest', () => {
  it('counts the follow-ups after the findings, samples one, and adds its reply rule', () => {
    const view = buildQueueView(requeue(buildQueuedRetest()));
    const followUp = view.firstRows.find(({ type }) => type === 'follow-up');

    expect(buildHeader(view)).toMatch(/: \d+ findings, 3 follow-ups on earlier findings[,.]/);
    expect(buildSampleReply(view)[1]).toBe([followUp?.id, 'fixed: {reason}'].join(' '));
    expect(listReplyRules(view)).toEqual([...REPLY_RULES, FOLLOW_UP_REPLY_GUIDE]);
  });

  it('leaves the follow-up reply rule out of a queue without follow-up rows', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(listReplyRules(view)).toEqual(REPLY_RULES);
  });
});

// region | Helpers

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): QueueFile {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers
