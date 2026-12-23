/** The declaration of each of the helper's commands, from which the helper renders help and checks flags. */
import { FILE_KINDS } from './file-kinds.ts';
import type { FlagName } from './flags.ts';
import { AGENT_EVENT_TYPES } from './journal-schemas.ts';

/** A flag that a command takes, with a description that replaces the flag's default one when the command needs it. */
export interface CommandFlag {
  name: FlagName;
  required?: boolean;
  description?: string;
}

/** A command's one-line purpose, the flags that it takes, and an invocation that shows it in use. */
export interface CommandSpec {
  purpose: string;
  flags: readonly CommandFlag[];
  example: string;
}

const RUN_DIR: CommandFlag = { name: 'run-dir', required: true };

/** The `--chrome` of a command that looks for the browser that prints the deliverable's PDF. */
const CHROME: CommandFlag = {
  name: 'chrome',
  description: 'The Chrome-family browser that prints the PDF, in place of CHROME_PATH and the one found',
};

/** The `--brief` of a command that reads the brief recorded by `init-run` when the flag is absent. */
const RUN_BRIEF: CommandFlag = {
  name: 'brief',
  description: 'The security-review brief, in place of the recorded one',
};

const KINDS = Object.keys(FILE_KINDS).join(', ');

/** Every command of the helper, by name. */
export const COMMAND_SPECS = {
  add: {
    purpose:
      "Add the reviewer's own findings and limits of the review to the queue at stage 5, and write the round's refuter input when it has findings",
    flags: [
      RUN_DIR,
      {
        name: 'file',
        required: true,
        description: "The reviewer's additions file: `findings`, `limits` (brief 26 or later), or both",
      },
      RUN_BRIEF,
    ],
    example: 'assess-security.mjs add --run-dir run --file additions.json',
  },
  baseline: {
    purpose: 'Run the scanners over the exported tree and save their results',
    flags: [
      RUN_DIR,
      { name: 'cache-dir' },
      { name: 'semgrep-config' },
      { name: 'allow-fetch' },
      { name: 'tool', description: "A scanner's executable, as <name>=<path>, once per scanner" },
    ],
    example: 'assess-security.mjs baseline --run-dir run --semgrep-config ~/.semgrep/owasp',
  },
  'challenge-input': {
    purpose: "Split the queue's finding rows that no recorded batch contains into the challengers' batches",
    flags: [RUN_DIR],
    example: 'assess-security.mjs challenge-input --run-dir run',
  },
  'check-deliverable': {
    purpose:
      "Check the deliverable's rendered facts and the report notes' client-facing prose against the run, and write the deliverable's text",
    flags: [RUN_DIR, RUN_BRIEF],
    example: 'assess-security.mjs check-deliverable --run-dir run',
  },
  clock: {
    purpose: 'Record the start or the end of a stage of the brief',
    flags: [RUN_DIR, { name: 'stage', required: true }, { name: 'event', required: true }],
    example: 'assess-security.mjs clock --run-dir run --stage 1 --event start',
  },
  convert: {
    purpose: 'Convert a finished review that predates the records into a run that a retest names as its predecessor',
    flags: [
      { name: 'run-dir', required: true, description: 'The run directory of the finished review' },
      { name: 'out', required: true, description: 'The run directory to write, which contains only records.jsonl' },
      { name: 'brief', required: true },
      { name: 'consolidations' },
      { name: 'finding-texts' },
    ],
    example: 'assess-security.mjs convert --run-dir old-run --out run/earlier-run --brief brief.md',
  },
  coverage: {
    purpose: 'Compute which exported files every lens report left unread',
    flags: [RUN_DIR],
    example: 'assess-security.mjs coverage --run-dir run',
  },
  'dispose-lead': {
    purpose: 'Dismiss a saved scanner result',
    flags: [RUN_DIR, { name: 'id', required: true }, { name: 'reason', required: true }],
    example: "assess-security.mjs dispose-lead --run-dir run --id semgrep-03 --reason 'test fixture'",
  },
  export: {
    purpose: 'Export the scoped tree at a commit, outside the run directory',
    flags: [
      RUN_DIR,
      { name: 'root' },
      { name: 'commit', required: true },
      { name: 'out', required: true, description: 'An empty or absent directory outside the run directory' },
      { name: 'scope', required: true },
      { name: 'exclude' },
      { name: 'purpose', required: true },
      { name: 'reveal-flagged' },
      { name: 'predecessor' },
    ],
    example:
      'assess-security.mjs export --run-dir run --root . --commit HEAD --out /tmp/tree --scope src --purpose review',
  },
  'init-run': {
    purpose: "Create a run directory and, for a run in a knowledge base, the ticket's pointer to it",
    flags: [
      RUN_DIR,
      { name: 'brief', required: true },
      { name: 'ticket-dir', description: 'The ticket directory that gets the run pointer; needs --kb and --kb-path' },
      { name: 'kb' },
      { name: 'kb-path' },
    ],
    example: 'assess-security.mjs init-run --run-dir run --brief brief.md',
  },
  journal: {
    purpose: "Append one of the agent's own actions to the journal",
    flags: [
      RUN_DIR,
      { name: 'type', required: true, description: `The type of entry: ${AGENT_EVENT_TYPES.join(', ')}` },
      { name: 'note', required: true },
      { name: 'subject' },
    ],
    example: "assess-security.mjs journal --run-dir run --type ruling --subject M01 --note 'Kept apart: two fixes'",
  },
  'locate-run': {
    purpose: "Report a ticket directory's newest run, or a named run, and whether it can resume",
    flags: [
      { name: 'ticket-dir', description: 'The ticket directory whose newest run to report; exclusive with --run-dir' },
      { name: 'run-dir', description: 'The run directory to report; exclusive with --ticket-dir' },
      { name: 'probe-write' },
    ],
    example: 'assess-security.mjs locate-run --ticket-dir tickets/42',
  },
  match: {
    purpose: "Record the match agent's links and carried findings in a retest",
    flags: [RUN_DIR, { name: 'file', required: true, description: "The match agent's file" }, RUN_BRIEF],
    example: 'assess-security.mjs match --run-dir run --file run/match.json',
  },
  'match-input': {
    purpose: "Write the match agent's input in a retest",
    flags: [RUN_DIR],
    example: 'assess-security.mjs match-input --run-dir run',
  },
  merge: {
    purpose: 'Compute coverage, then merge the lens findings into items',
    flags: [RUN_DIR, RUN_BRIEF, { name: 'join' }, { name: 'keep-apart' }, { name: 'skip-trace' }],
    example: 'assess-security.mjs merge --run-dir run',
  },
  'pii-scan': {
    purpose: 'Scan the exported text files for personal data',
    flags: [RUN_DIR, { name: 'class' }],
    example: 'assess-security.mjs pii-scan --run-dir run',
  },
  preflight: {
    purpose: 'Report what a review needs and what the machine lacks, without writing anything',
    flags: [{ name: 'root' }, { name: 'rules-dir' }, CHROME],
    example: 'assess-security.mjs preflight --root .',
  },
  queue: {
    purpose: 'Build the review queue and its pages for the reviewer',
    flags: [RUN_DIR, RUN_BRIEF, { name: 'sensitive' }, { name: 'unread-reason' }],
    example: 'assess-security.mjs queue --run-dir run --sensitive src/auth',
  },
  'reading-depth': {
    purpose: "Record the reviewer's reading depth",
    flags: [
      RUN_DIR,
      { name: 'depth', required: true },
      { name: 'reason', required: true },
      { name: 'reviewer', required: true },
    ],
    example:
      "assess-security.mjs reading-depth --run-dir run --depth full --reason 'small scope' --reviewer 'A. Reviewer'",
  },
  'reading-guide-input': {
    purpose: "Split the sensitive files into the reading-guide agents' batches",
    flags: [RUN_DIR],
    example: 'assess-security.mjs reading-guide-input --run-dir run',
  },
  record: {
    purpose: "Validate a record and append it to the run's records",
    flags: [RUN_DIR, { name: 'file', required: true, description: 'The record to append' }],
    example: 'assess-security.mjs record --run-dir run --file record.json',
  },
  'refuter-input': {
    purpose: "Write the refuter's input",
    flags: [RUN_DIR],
    example: 'assess-security.mjs refuter-input --run-dir run',
  },
  report: {
    purpose:
      'Render the report, its SARIF log, and the deliverable as HTML and PDF from the queue, the dispositions, and the report notes',
    flags: [
      RUN_DIR,
      { name: 'template', required: true },
      RUN_BRIEF,
      { name: 'out', description: 'Where to write the report' },
      CHROME,
    ],
    example: 'assess-security.mjs report --run-dir run --template template.md',
  },
  rule: {
    purpose: "Append the observation ruling that each finding row's disposition states",
    flags: [RUN_DIR],
    example: 'assess-security.mjs rule --run-dir run',
  },
  schema: {
    purpose: 'Print the JSON Schema of a file that an agent or the reviewer writes',
    flags: [{ name: 'kind', required: true, description: `The kind of file: ${KINDS}` }],
    example: 'assess-security.mjs schema --kind lens-report',
  },
  seal: {
    purpose: "Make the run's rulings and follow-ups final, and mint its findings",
    flags: [RUN_DIR],
    example: 'assess-security.mjs seal --run-dir run',
  },
  show: {
    purpose: 'Print lines of an exported file with its literals, secrets, and personal data masked',
    flags: [
      RUN_DIR,
      { name: 'file', required: true, description: 'The path of the file in the export' },
      { name: 'from' },
      { name: 'to' },
    ],
    example: 'assess-security.mjs show --run-dir run --file src/app.ts --from 40 --to 80',
  },
  'stage-semgrep-rules': {
    purpose: 'Stage the OWASP-tagged semgrep rules into the standing ruleset',
    flags: [{ name: 'rules-dir' }, { name: 'replace' }],
    example: 'assess-security.mjs stage-semgrep-rules --replace',
  },
  status: {
    purpose: "Report each finding's status across the run and its predecessors",
    flags: [RUN_DIR],
    example: 'assess-security.mjs status --run-dir run',
  },
  'trace-input': {
    purpose: 'Group the closable untraced flows of the lens reports for the trace-closure step',
    flags: [RUN_DIR],
    example: 'assess-security.mjs trace-input --run-dir run',
  },
  validate: {
    purpose: "Check a file against its kind's schema",
    flags: [
      { name: 'kind', required: true, description: `The kind of file: ${KINDS}` },
      { name: 'file', required: true, description: 'The file to check' },
      {
        name: 'batch',
        description:
          'The input that the file answers: the batch for challenge and reading-guide, the deliverable text for deliverable-review',
      },
    ],
    example: 'assess-security.mjs validate --kind refutation --file run/refutation.json',
  },
} as const satisfies Readonly<Record<string, CommandSpec>>;

/** The name of one of the helper's commands. */
export type CommandName = keyof typeof COMMAND_SPECS;

/** Reports whether `value` names one of the helper's commands. */
export function isCommandName(value: string): value is CommandName {
  return Object.hasOwn(COMMAND_SPECS, value);
}
