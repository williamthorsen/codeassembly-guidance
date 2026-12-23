import { describe, expect, it } from 'vitest';

import { readContentFile } from '../test-utils/read-content-file.ts';

// `merge-pr` settles every type defect and every disagreement with the work-type test before the merge is offered.
// A step that asks which type to take overrides the `option-format` gate inlined into the same body, so the guard
// has to be on the step's wording.

/**
 * Phrases that a restored type question contains. Lowercased, so that a sentence's opening capital still matches.
 */
const TYPE_ASK_PHRASES: ReadonlyArray<string> = [
  'ask for the type',
  "ask step 6's type question",
  'ask one question per entry defect',
  'raise that as a question here',
];

const EXPANDED = readContentFile('skills/merge-pr/SKILL.md');

describe('merge-pr contract', () => {
  it('decides each type rather than asking the developer', async () => {
    const text = (await EXPANDED).toLowerCase();
    const found = TYPE_ASK_PHRASES.filter((phrase) => text.includes(phrase));

    const message =
      'A type is a determination by the work-type test, which this session applies with the diff in hand. An ask ' +
      `hands the developer a close call with less of the evidence. These phrases are back:\n  ${found.join('\n  ')}`;
    expect(text).toContain('never by asking which to choose');
    expect(found, message).toEqual([]);
  });

  it('asks once to authorize the entry amendments that rewrite the PR body', async () => {
    const text = (await EXPANDED).toLowerCase();

    expect(text).toContain('ask once to authorize all of them');
  });

  it("keeps a type that the developer named over the test's type", async () => {
    const text = (await EXPANDED).toLowerCase();

    expect(text).toContain('a type that the developer named, through `--type` or in an answer at the gate, stands');
  });

  it('merges without asking only when every guardrail of merge.approval: auto holds', async () => {
    const text = await EXPANDED;

    expect(text).toContain('| `--confirm`');
    expect(text).toContain('`merge_approval` is `auto`, and `--confirm` was not passed.');
    expect(text).toContain('`scm` is `"github"`.');
    expect(text).toContain("The report's `notices` is empty.");
    expect(text).toContain('step 5 did not dispatch the drafter');
    expect(text).toContain('`effective_record.breaking` is false.');
    expect(text).toContain('`mergeStateStatus` is `CLEAN` or `HAS_HOOKS`.');
  });

  it('names every side effect in the authorization line that replaces the ask', async () => {
    const text = await EXPANDED;

    expect(text).toContain(
      '`remote` → `Merging PR #{pr_number} and deleting the remote branch {headRefName} without confirmation, as merge.approval: auto authorizes.`',
    );
    expect(text).toContain(
      '`both` → `Merging PR #{pr_number} and deleting the local and remote branch {headRefName} without confirmation, as merge.approval: auto authorizes.`',
    );
  });

  it('shows the gate when the re-read after an unasked merge decision finds a change', async () => {
    const text = await EXPANDED;

    expect(text).toContain('When step 6 merged without asking, the approved values are the ones that it rendered');
  });

  it('invokes nothing after the merge but the offer to close the parent', async () => {
    const text = (await EXPANDED).toLowerCase();

    expect(text).toContain("invoke nothing but step 14's offer to close the parent");
    expect(text).not.toContain('ripple');
  });

  it('ends the reply with the outcome summary, verbatim and without a restating sentence', async () => {
    const text = await EXPANDED;

    expect(text).toContain(
      'Print the summary verbatim, with the lines of steps 11 and 12, when there are any, directly below it in that order',
    );
    expect(text).toContain(
      "together they are the last element of the reply, or sit directly above step 14's action-items block",
    );
    expect(text).toContain('Do not write any sentence of your own before it that restates the outcome');
  });

  it('ends every stop after the merge is approved with the refusal summary', async () => {
    const text = await EXPANDED;

    expect(text).toContain('Every stop after the merge is approved');
    expect(text).toContain('## ❌ Not merged\n\nPR: {url}\nReason: {reason}');
    expect(text).not.toContain('Did not merge PR');
  });

  it('offers to close the parent after reporting the outcome and before the closing notes', async () => {
    const text = await EXPANDED;
    const transitionIndex = text.indexOf('### 11. Transition the Jira ticket');
    const recordIndex = text.indexOf('### 12. Record the change in the usability report');
    const reportIndex = text.indexOf('### 13. Report the outcome');
    const parentIndex = text.indexOf('### 14. Offer to close the parent');
    const importantIndex = text.indexOf('## Important');

    expect(transitionIndex).toBeGreaterThan(-1);
    expect(recordIndex).toBeGreaterThan(transitionIndex);
    expect(reportIndex).toBeGreaterThan(recordIndex);
    expect(parentIndex).toBeGreaterThan(reportIndex);
    expect(importantIndex).toBeGreaterThan(parentIndex);
    expect(text.slice(parentIndex, importantIndex)).not.toMatch(/^### 15\./m);
  });

  it('transitions a Jira ticket only after a reported merge, and leaves any other reference alone', async () => {
    const text = await EXPANDED;

    expect(text).toContain('This step runs only when step 10 continued');
    expect(text).toContain('one that matches `^[A-Z][A-Z0-9_]+-[1-9][0-9]*$`');
    expect(text).toContain('does not resolve to Linear, the merge also transitions that ticket at step 11');
    expect(text).toContain(
      'Skip this step silently when `effective_record.ticket_ref` from the last run of step 3 is null or is not a Jira key',
    );
    expect(text).toContain('/scripts/manage-jira-ticket.mjs close --key {key}\n```');
    expect(text).toContain('Render the `Ticket:` line only for a Jira key');
  });

  it('names the transition in the proposal, the ask, and the authorization line', async () => {
    const text = await EXPANDED;

    expect(text).toContain('/scripts/manage-jira-ticket.mjs done-status');
    expect(text).toContain('  Ticket:   transition {key} to {doneStatus}');
    expect(text).toContain(
      'Merge PR #{pr_number}, delete the remote branch {headRefName}, and transition {key} to {doneStatus}? 👍🏼👎🏼',
    );
    expect(text).toContain('and transitioning {key} to {doneStatus} without confirmation');
    expect(text).toContain('The transition is not a reason to ask.');
  });

  it('reports a failed transition below the merge summary without stopping the run', async () => {
    const text = await EXPANDED;

    expect(text).toContain('`Jira {key}: ❌ Not transitioned: {reason}`');
    expect(text).toContain('A failed transition does not stop the run');
    expect(text).toContain("The summary's heading states the merge whatever those lines report.");
    expect(text).toContain('Never retry the transition');
  });

  it('records the merge in each usability report that the merged ticket names, without stopping the run', async () => {
    const text = await EXPANDED;
    const step = text.slice(
      text.indexOf('### 12. Record the change in the usability report'),
      text.indexOf('### 13. Report the outcome'),
    );

    expect(step).toContain('Like step 11, this step runs only when step 10 continued.');
    expect(step).toContain('Take the ticket from `effective_record.ticket_ref`');
    expect(step).toContain(
      'Skip the rest of the step silently when the body does not contain a `Usability report:` line.',
    );
    expect(step).toContain('at stage `developed`');
    expect(step).toContain('`pullRequest`: `#{pr_number}` on GitHub');
    expect(step).toContain('git diff --name-only {remote}/{baseRefName}...{headRefOid}');
    expect(step).toContain(
      '/skills/assess-usability/assess-usability.mjs record {report file} --records {ticket_dir}/development-report-records.json',
    );
    expect(step).toContain('never publish the client report');
    expect(step).toContain('A failure does not stop the run');
  });

  it('reads the parent of the ticket that the merge commit closes rather than the session ticket', async () => {
    const text = await EXPANDED;

    expect(text).toContain(
      'when `effective_record.ticket_ref` from step 3 is null or is not a GitHub `#{N}` reference',
    );
    expect(text).toContain('Take the ticket from that field rather than from session context');
    expect(text).toContain('groom-backlog.mjs parent-status --ticket {N}');
  });

  it('closes the parent only on a clear yes', async () => {
    const text = await EXPANDED;

    expect(text).toContain('close nothing without a clear yes');
    expect(text).toContain('gh issue close {parent_url} --reason completed');
  });

  it('names the parent by its ref and acts on it by its URL, because it can be in another repository', async () => {
    const text = await EXPANDED;

    expect(text).toContain("name it by the result's `parent.ref` and act on it by `parent.url`, never by its number");
  });

  it('offers to file the missing child, not to close, when the parent has unmet criteria', async () => {
    const text = await EXPANDED;

    expect(text).toContain(
      '`offer` is true and `parent.uncheckedCriteria` is not empty**: Do not offer to close the parent',
    );
    expect(text).toContain('invoke {skill:create-ticket} with `--parent {parent_url}`');
  });
});

describe.each(['merge-bb-pr', 'merge-gh-pr'])('%s completion', (skill) => {
  const expanded = readContentFile(`skills/${skill}/SKILL.md`);

  it('ends the reply with the outcome summary rather than key-value lines', async () => {
    const text = await expanded;

    expect(text).toContain('as the last element of the reply');
    expect(text.toLowerCase()).toContain('do not write any sentence before');
    expect(text).toContain('## ❌ Not merged\n\nPR: ');
    expect(text).toContain('## 🔀 Merged into ');
    expect(text).not.toContain('Did not merge PR');
    expect(text).not.toContain('Merged PR #');
    expect(text).not.toContain('Branch deletion:');
    expect(text).not.toMatch(/^Merged: /m);
  });

  it('resolves the strategy and the deletion strategy from session context below the CLI override', async () => {
    const text = await EXPANDED;
    expect(text).toContain('return cliOverride ?? merge_strategy');
    expect(text).toContain('return cliOverride ?? merge_deletion_strategy');
    expect(text).not.toContain('not yet honored');
  });
});
