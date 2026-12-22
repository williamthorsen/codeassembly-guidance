/**
 * The text that explains the reviewer's view of the stage 5 queue: how to reply, what each term and mark means, the
 * header, and why a finding needs a ruling. `queue.md` and `queue.html` both show it.
 */
import { formatDepth, readTopSeverity } from './queue-format.ts';
import type { FindingRow, QueueRow, QueueRowType, RulingReason } from './queue-schemas.ts';
import type { ClassType, QueueView } from './queue-view.ts';

/** The placeholders that the sample reply shows in place of a reviewer's text. */
const CONDITION = '{condition}';
const REASON = '{reason}';

/** The noun of each kind of row, singular and plural. */
const ROW_NOUNS: Readonly<Record<QueueRowType, readonly [string, string]>> = {
  finding: ['finding', 'findings'],
  'follow-up': ['follow-up on an earlier finding', 'follow-ups on earlier findings'],
  'dismissed-lead': ['dismissed lead', 'dismissed leads'],
  'untraced-flow': ['untraced flow', 'untraced flows'],
  'sensitive-code': ['sensitive-code row', 'sensitive-code rows'],
  coverage: ['unread-file group', 'unread-file groups'],
};

/** The line under each collapsed class: what its rows are, and what each disposition records for one. */
export const CLASS_GUIDES: Readonly<Record<ClassType, string>> = {
  finding:
    'Findings that do not need a ruling. `confirmed` keeps one at its lens severity, the highest of them when it has more than one, `changed` sets the stated severity, `consolidated` joins it to the finding rows that report the same flaw, and `rejected` drops it.',
  'dismissed-lead':
    'Scanner results that the run dismissed. `confirmed` keeps one dismissed, and `rejected` reinstates it as a lead.',
  'untraced-flow':
    "Flows at which a lens's trace stopped. `confirmed` accepts one untraced, and `rejected` records that it needs a trace.",
  coverage:
    'Groups of files that the run did not read. `confirmed` accepts a group unread, and `rejected` records that it needs reading.',
};

/**
 * The terms and marks of the view, each with what it means, in reading order. The brief's refutation, challenge, and
 * severity sections define the terms, `severityOf` the mapping from a score to a severity, and the
 * `security-reading-guide` subagent the items of a reading guide.
 */
export const LEGEND: ReadonlyArray<readonly [string, string]> = [
  [
    'Lens',
    "A security standard, such as the OWASP Top 10, against whose categories an agent read the code. A finding's label names its lens and category; open the label for what the category covers.",
  ],
  [
    'Score',
    '`L{likelihood}×I{impact}`, each rated 1 (low), 2 (medium), or 3 (high). The product sets the severity: 9 is critical, 6 is high, 3 or 4 is medium, and 1 or 2 is low.',
  ],
  ['Lens severity', 'The score that the lens gave a finding. Only the lens severities decide its severity.'],
  [
    'Refuter',
    'An agent that did not produce the finding and argued against it from the code. Its verdict and score are advice.',
  ],
  [
    '(from memory)',
    "The refuter's argument rests on how a library behaves as the refuter recalls it, not as it reads in the code.",
  ],
  [
    'Challenger',
    'An agent that did not write the recommendation and argued against it from the finding, the refutation, and the code.',
  ],
  [
    'Needs your ruling',
    'A lens or the recommendation rates the finding high or critical, the run did not recommend a disposition, or a challenger disagreed with the recommendation.',
  ],
  [
    'Marked recommendation',
    'A recommendation of `rejected`, `changed`, or `consolidated` departs from what a lens or a scanner reported, so it is marked wherever it appears.',
  ],
  [
    'Decision',
    "In a file's reading guide, a range of lines at which the file makes a security decision, such as authenticating a caller or authorizing an action, with what it decides.",
  ],
  [
    'Relied on by',
    "In a file's reading guide, a check in the file on which the named findings in other files rely: whether their flaw is real or reachable depends on what the check does.",
  ],
];

/** How the reviewer replies, one rule per line, stated under the header. */
export const REPLY_RULES: readonly string[] = [
  'Name each row whose recommendation the reply overrides, one line per row, by row ID. Every row that the reply does not name takes its recommendation.',
  '`{ID} confirmed: {reason}` keeps a finding at its lens severity, or at the highest of its lens severities when it has more than one.',
  "`{ID} changed to L2×I3: {reason}` sets a finding's score. Add `if {condition}` before the colon when the score holds only under a condition.",
  '`{ID} consolidated into {ID}: {reason}` joins a finding to each finding row that reports the same flaw, rather than rejecting it.',
  '`{ID} rejected: {reason}` drops a finding. For any other row, each class below states what `confirmed` and `rejected` record.',
  'Sensitive code takes `read` lines, as its section describes.',
];

/** How the reviewer answers an earlier finding, added to the reply guide in a queue that has follow-up rows. */
export const FOLLOW_UP_REPLY_GUIDE =
  'Answer an earlier finding by its ID, such as `M02 fixed: {reason}` or `M03 duplicate-of M01: {reason}`; a prefilled outcome stands unless the reply names another.';

/** The line under the follow-ups on earlier findings. */
export const FOLLOW_UP_GUIDE =
  'Each earlier finding takes one of its allowed outcomes. "As recommended" accepts each prefilled outcome, and a row that needs an outcome takes the one that the reply names.';

/** The line under the limits and the questions that the reviewer recorded. */
export const LIMITS_GUIDE =
  'Limits of the review that the reviewer recorded through `add`, each with the row whose reading raised it and any question for the client. The report lists each one under its limitations.';

/** The line under the gaps before the seal. */
export const GAP_GUIDE = 'The run is sealed once each entry below is answered.';

/** The tag of a follow-up row that needs the reviewer's outcome. */
export const NEEDS_OUTCOME_TAG = 'Needs an outcome';

/** Returns the reply rules that the view states: the follow-up rule too, in a queue that has follow-up rows. */
export function listReplyRules(view: QueueView): string[] {
  return view.followUps.length === 0 ? [...REPLY_RULES] : [...REPLY_RULES, FOLLOW_UP_REPLY_GUIDE];
}

/** The line under the findings that need a ruling. */
export const RULING_GUIDE =
  '`confirmed` keeps a finding at its headline lens severity, the highest of them, `changed` sets the stated severity, `consolidated` joins it to the finding rows that report the same flaw, and `rejected` drops it.';

/** The line under the sensitive code. */
export const SENSITIVE_GUIDE =
  'These files handle sign-in, sessions, permissions, cryptography, or secrets, so a conclusion that nothing serious was found rests on a person reading them. Read each file below, starting with its reading guide, then name each file or row read in the reply, one per line, such as `read C01` or `read app/auth/session.ts`. A reply of "as recommended" does not cover these files, and the report lists every file that the reply does not name as not yet reviewed by a person.';

/**
 * Builds the header sentence: what was reviewed and in which repository, at which commit, for which purpose and at
 * which reading depth, the brief's version, and the count of each kind of row. Paths and the commit are backticked as
 * code.
 */
export function buildHeader(view: QueueView): string {
  const kind = view.purpose === 'rehearsal' ? 'Rehearsal, whose report is not a deliverable,' : 'Review';
  const scope = view.scope === undefined ? '' : ` of ${view.scope.map((entry) => `\`${entry}\``).join(', ')}`;
  const repository = view.repository === undefined ? '' : ` in \`${view.repository}\``;
  const total = view.rowCounts.reduce((sum, { count }) => sum + count, 0);
  const counts = view.rowCounts.map(({ type, count }) => formatCount(type, count)).join(', ');
  const rows = total === 0 ? '0 rows.' : `${total} ${total === 1 ? 'row' : 'rows'}: ${counts}.`;
  return `${kind}${scope}${repository} at commit \`${view.commit}\`${formatDepth(view.readingDepth)}. Security-review brief version ${view.briefVersion}. ${rows}`;
}

/** Builds a sample reply: one line for the first row of each kind that the view contains. */
export function buildSampleReply(view: QueueView): string[] {
  return view.firstRows.map((row) => formatSampleLine(row));
}

/** Formats why a finding needs a ruling as one sentence, such as `Needs your ruling: rated high.`. */
export function formatRulingReasons(row: FindingRow, reasons: readonly RulingReason[]): string {
  const clauses = reasons.map((reason) => {
    switch (reason) {
      case 'severity':
        return `rated ${readTopSeverity(row)}`;
      case 'no-recommendation':
        return 'the run did not recommend a disposition';
      case 'challenged':
        return 'a challenger disagreed with the recommendation';
    }
  });
  return `Needs your ruling: ${clauses.join('; ')}.`;
}

// region | Helpers

/** Formats a count of one kind of row, as `3 dismissed leads`. */
function formatCount(type: QueueRowType, count: number): string {
  const [singular, plural] = ROW_NOUNS[type];
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Formats the sample reply's line for one row, in the form that its kind takes. */
function formatSampleLine(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return `${row.id} changed to L1×I3 if ${CONDITION}: ${REASON}`;
    case 'follow-up':
      return `${row.id} fixed: ${REASON}`;
    case 'dismissed-lead':
      return `${row.id} rejected: ${REASON}`;
    case 'untraced-flow':
    case 'coverage':
      return `${row.id} confirmed: ${REASON}`;
    case 'sensitive-code':
      return `read ${row.id}`;
  }
}

// endregion | Helpers
