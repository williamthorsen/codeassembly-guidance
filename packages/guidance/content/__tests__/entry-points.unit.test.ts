import { describe, expect, it } from 'vitest';

import { extractSection } from '../../src/lib/markdown-sections.ts';
import { countOccurrences } from '../test-utils/count-occurrences.ts';
import { readContentFile } from '../test-utils/read-content-file.ts';

// The entry-point rule is stated once, in a data file that `start-ticket` applies when a session starts. The plan
// skills' split reports name `start-ticket` instead of choosing a skill, so a copy of the route list that reappears
// in one of them drifts from the data file without anything reporting it.

const ENTRY_POINTS = 'skills/_data/entry-points.md';
const WORKFLOW_PREFERENCES = 'guidance/rulebooks/williamthorsen-workflow-preferences.md';

/** Each route's skill, with the phrase that states the condition that selects it. */
const ROUTES: ReadonlyArray<{ readonly skill: string; readonly condition: string }> = [
  { skill: 'design-and-plan', condition: 'A `refinement-log` artifact' },
  { skill: 'implement-plan', condition: 'Any other plan' },
  { skill: 'investigate-spike', condition: 'The newest plan is a spike plan' },
  { skill: 'plan', condition: 'The ticket is ready' },
  { skill: 'prepare-prototype-brief', condition: 'decide the ideas (step 7)' },
  { skill: 'refine-plan', condition: 'inside its `## Decisions taken` section whose text starts with 🔲' },
  { skill: 'refine-prototype', condition: 'does not contain an `open` row' },
  { skill: 'respond-to-review', condition: '`newestKind` is `review` and `findings` is above 0' },
  { skill: 'review-branch', condition: '`diff_base` is set, the commit count is above 0, and `hasReview` is false' },
  { skill: 'triage-spike-findings', condition: 'proposes work' },
  {
    skill: 'triage-spike-findings',
    condition: 'assessment findings artifact has a finding, proposal, idea, or improvement',
  },
  {
    skill: 'triage-spike-findings',
    condition: 'A directive to `triage-spike-findings`, as a follow-up batch states it',
  },
  { skill: 'triage-spike-findings', condition: '`triage/dispositions.json` without a `dispositions` artifact' },
];

/** The skills whose split report includes the launch prompts of a plan-time split. */
const PLAN_SPLIT_CONSUMERS: ReadonlyArray<string> = ['design-and-plan', 'plan', 'refine-plan', 'save-plan'];

/** The skills whose report lists tickets that the run created, for sessions that start later. */
const BATCH_REPORTERS: ReadonlyArray<string> = ['triage-feedback', 'triage-spike-findings', 'wrap-up'];

/** The line that a batch report prints once, before the rendered name of the skill. */
const LAUNCH_LINE = 'Start each ticket in its own worktree: ';

/** The opening of the route list that the split report stated before the rule moved to the data file. */
const RETIRED_ROUTE_LIST = "Choose each ticket's entry point";

describe('entry points', () => {
  it.each(ROUTES)('routes to $skill', async ({ skill, condition }) => {
    const content = await readContentFile(ENTRY_POINTS);
    const skillName = new RegExp(String.raw`(?<![\w-])${skill}(?![\w-])`);
    const routeLines = content.split('\n').filter((line) => line.includes(condition));
    expect(routeLines, `no route states "${condition}"`).not.toHaveLength(0);
    expect(routeLines.some((line) => skillName.test(line))).toBe(true);
  });

  it('stops on a closed ticket or a merged pull request', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain("The ticket is closed, or the branch's pull request is merged: Stop");
  });

  it('stops on a ticket whose work runs in a session in another repository', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain(
      "**Work in another repository.** The ticket's work runs in a session in another repository, per the work's " +
        'location input: Stop, and report the repository, the prompt that the ticket gives',
    );
    expect(content).toContain(
      'A ticket that names another repository only as context, a source, or a blocker does not match',
    );
    expect(content).toContain('whether the ticket is ready in route 12c');
    expect(content).toContain('Once the artifact exists, report it, with the step that the ticket states for after it');
  });

  it('does not read a skill that a session in another repository runs as a directive', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain(
      'neither is a skill that the ticket directs a session in another repository to run, per the work',
    );
  });

  it('stops on an open pull request, reporting what remains', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain("**Open pull request.** The branch's pull request is open: Stop, and report its state");
  });

  it('asks on implemented work that is not reviewed, and on reviewed work', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain('The commit count is above 0 and `hasReview` is false: Ask.');
    expect(content).toContain(
      'The commit count is above 0, `hasReview` is true, and the newest artifact is a response',
    );
    expect(content).toContain('Routes 5 and 6 always ask');
  });

  it('names the command that reports each fact on which a route after implementation matches', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain('git rev-list --count $(git merge-base HEAD {default_branch})..HEAD');
    expect(content).toContain('resolve-review-run.mjs state --ticket-dir {ticket_dir}');
    expect(content).toContain('--json url,state,isDraft,reviewDecision,statusCheckRollup,mergeable');
    expect(content).toContain('git merge-base --is-ancestor {diff_base} HEAD');
  });

  it('never merges, pushes, or opens a pull request', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain('No route merges, pushes, or opens a pull request.');
  });

  it('sends a feature plan newer than the spike or prototype artifacts to implement-plan', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const sentence =
      'The newest plan is a feature plan, one that contains `## Tasks`, whose filename prefix is greater than that of every artifact that this route names: ';
    expect(countOccurrences(content, sentence)).toBe(2);
  });

  it('routes an assessment ticket by its artifacts or by a directive to a directive skill', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const route = content.split('\n').find((line) => line.startsWith('8. **Assessment.**'));
    for (const kind of [
      'code-health-brief',
      'code-health-findings',
      'performance-findings',
      'usability-brief',
      'usability-findings',
    ]) {
      expect(route).toContain(`\`${kind}\``);
    }
    expect(route).toContain('a `security/` run directory');
    for (const skill of [
      'analyze-performance',
      'assess-code-health',
      'assess-customer-insights',
      'assess-security',
      'assess-usability',
      'triage-spike-findings',
    ]) {
      expect(route).toMatch(new RegExp(String.raw`(?<![\w-])${skill}(?![\w-])`));
    }
    expect(route).toContain('or the ticket body directs a directive skill as its work, per the directive input');
    expect(content).toContain(
      '   - Otherwise: the directed skill, or without a directive the skill that saved the brief',
    );
  });

  it('closes the directive set by the declaration that the deployed skills make', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const lines = content.split('\n');
    const input = lines.find((line) => line.startsWith('- **The directive skills**'));
    const route = lines.find((line) => line.startsWith('8. **Assessment.**'));
    const branchIndex = lines.findIndex((line) =>
      line.startsWith('   - A directive to a directive skill that this route does not name'),
    );
    const otherwiseIndex = lines.findIndex((line) => line.startsWith('   - Otherwise: the directed skill'));

    expect(input).toContain('/skills/start-ticket/list-directive-skills.mjs --harness-dir ');
    expect(input).toContain('the deployed skills whose frontmatter declares `publishes-branch: false`');
    expect(input).toContain('never pushes the branch, opens a pull request for it, or merges it');
    expect(route).toContain('The declaration closes the set of directive skills');
    expect(lines[branchIndex]).toContain("that skill with the directive's unit and the ticket ref");
    expect(branchIndex).toBeGreaterThan(-1);
    expect(branchIndex).toBeLessThan(otherwiseIndex);
    expect(content).toContain('directs a skill that is not a directive skill');
    expect(content).not.toContain('directive_skills');
  });

  it('routes a customer-insights run through locate-run', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const input = content.split('\n').find((line) => line.startsWith('- **The ticket directory**'));
    const branch = content.split('\n').find((line) => line.startsWith('   - A `customer-insights/` run directory'));

    expect(input).toContain('assess-customer-insights.mjs locate-run --ticket-dir {ticket_dir}');
    expect(branch).toMatch(/When `finished` is false, \S*assess-customer-insights with `runDir`/);
    expect(branch).toContain('When `finished` is true, stop, and report `{runDir}/report.md`');
  });

  it('routes a security review through locate-run, whether its run is local or behind a pointer', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const input = content.split('\n').find((line) => line.startsWith('- **The ticket directory**'));
    const branch = content.split('\n').find((line) => line.startsWith('   - A `security/` run directory'));

    expect(input).toContain('assess-security.mjs locate-run --ticket-dir {ticket_dir}');
    expect(branch).toContain('run pointer');
    expect(branch).toMatch(/When `exists` is true and `finished` is false, \S*assess-security with `runDir`/);
    expect(branch).toContain('When `finished` is true, stop, and report `{runDir}/report.md`');
    expect(branch).toContain('When `exists` is false, stop');
  });

  it('does not read a security review whose run is in an engagement KB as work in another repository', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const input = content.split('\n').find((line) => line.startsWith("- **The work's location**"));

    expect(input).toContain("a security review whose run is kept in an engagement's knowledge base");
  });

  it('reads the directive from the work and excludes the other ways in which a ticket names a skill', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const input = content.split('\n').find((line) => line.startsWith('- **The directive**'));
    expect(input).toContain("judged by reading the ticket's title and the opening statement of its work");
    expect(input).toContain(
      'as the subject of the change, in its context, as a follow-up or next step, as a verification step in its acceptance criteria, or inside code or a quotation is not a directive',
    );
    expect(content).toContain('- **More than one skill, or one outside the set.**');
    expect(content).toContain('- **Conflicting evidence.** The first match is route 8 (Assessment)');
  });

  it('opens the tickets that the library writes for an assessment or a triage batch with the directive line', async () => {
    const conventions = await readContentFile('skills/_data/spike-conventions.md');
    const assessmentTickets = extractSection({ text: conventions, heading: 'Assessment tickets' });
    expect(assessmentTickets).toContain('opens its body with the line ``Run `{skill}` on {unit}.``');
    const findingsBatches = extractSection({ text: conventions, heading: 'Findings batches' });
    expect(findingsBatches).toContain('(#assessment-tickets)');
    expect(findingsBatches).not.toContain('Run `{skill}` on {unit}.');
    const triage = await readContentFile('skills/triage-spike-findings/SKILL.md');
    expect(triage).toContain(
      'whose body opens with the line ``Run `triage-spike-findings` on batch {n} of {findings link}.``',
    );
    expect(triage).not.toContain('`triage-spike-findings` as its next step');
  });

  it.each([
    'analyze-performance',
    'assess-code-health',
    'assess-customer-insights',
    'assess-security',
    'assess-usability',
  ])('states the ticket form that schedules %s by linking to its definition', async (skill) => {
    const content = await readContentFile(`skills/${skill}/SKILL.md`);
    const ticketInput = content.split('\n').find((line) => line.startsWith('- **The ticket**'));
    expect(ticketInput).toContain('(../_data/spike-conventions.md#assessment-tickets)');
  });

  it('passes the spike signal on to the feature routes', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    expect(content).toContain('with `as a spike` after the ticket ref');
  });

  it('routes a ticket by the product-idea template to the prototype round, alongside the judged match', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const route = content.split('\n').find((line) => line.startsWith('10. **Prototype round.**'));
    expect(route).toMatch(
      /contains the `## Idea` section of the \[product-idea ticket template\]\(\S*product-idea-conventions\.md\)/,
    );
    expect(route).toContain('the ticket is written from the product-idea template');
    expect(route).toContain('the ticket calls for two or more competing prototypes of one idea, judged by reading it');
  });

  it('counts an `ideation` artifact as a prototype-round artifact', async () => {
    const content = await readContentFile(ENTRY_POINTS);
    const route = content.split('\n').find((line) => line.startsWith('10. **Prototype round.**'));
    expect(route).toContain('`idea-decisions`, `ideation`, or `refinement-log` artifact');
    expect(content).toContain('\n    - A `refinement-log` artifact:');
    const conflict = content.split('\n').find((line) => line.startsWith('- **Conflicting evidence.**'));
    expect(conflict).toContain('`idea-decisions`, `ideation`, or `refinement-log` artifact');
  });

  it.each([ENTRY_POINTS, 'skills/create-ticket/SKILL.md', 'skills/prepare-prototype-brief/SKILL.md'])(
    'points %s to the product-idea ticket template',
    async (path) => {
      const content = await readContentFile(path);
      expect(content).toContain('product-idea-conventions.md)');
    },
  );

  it('requires the `## Idea` section in the product-idea ticket template', async () => {
    const content = await readContentFile('skills/_data/product-idea-conventions.md');
    expect(content).toContain('\n## Idea\n');
    expect(content).toContain('`## Idea` is the only required section.');
  });

  it('applies the data file from start-ticket and asks for a ref that the branch does not encode', async () => {
    const content = await readContentFile('skills/start-ticket/SKILL.md');
    expect(content).toContain('entry-points.md');
    expect(content).toContain('say that the branch does not encode a ticket and ask for the ticket ref');
  });

  it('has start-ticket gather the route inputs and never merge, push, or open a pull request', async () => {
    const content = await readContentFile('skills/start-ticket/SKILL.md');
    expect(content).toContain('`pr_url`, `diff_base`, and `ticket_dir` from the manifest JSON');
    expect(content).toContain('Gather the inputs that [entry points](../_data/entry-points.md#inputs) lists');
    expect(content).toContain('`start-ticket` never merges, pushes, or opens a pull request');
  });

  it.each(PLAN_SPLIT_CONSUMERS)('%s sends every split piece to start-ticket', async (slug) => {
    const content = await readContentFile(`skills/${slug}/SKILL.md`);
    expect(content).toContain('start-ticket}`, invoked without arguments');
    expect(countOccurrences(content, RETIRED_ROUTE_LIST)).toBe(0);
  });

  it.each([...PLAN_SPLIT_CONSUMERS, 'implement-plan'])(
    '%s leaves the contents of a launch prompt to its own split report',
    async (slug) => {
      const content = await readContentFile(`skills/${slug}/SKILL.md`);
      expect(content).toContain('which the **Report** paragraph above names');
      expect(content).not.toContain('{entry_skill}');
    },
  );

  it.each(PLAN_SPLIT_CONSUMERS)('%s puts start-ticket alone in the launch prompt of a split', async (slug) => {
    const content = await readContentFile(`skills/${slug}/SKILL.md`);
    expect(content).toContain(
      'contains that invocation alone, without a plan path, a scope note, a blocker, or another skill',
    );
    expect(content).toContain("into the `## Dependencies` section of that piece's plan before its ticket is created");
  });

  it("stores each piece's diff base in a split made after implementation", async () => {
    const content = await readContentFile('skills/implement-plan/SKILL.md');
    expect(content).toContain('--branch {piece_branch} --set-diff-base {base}');
    expect(content).toContain("each later piece's is its predecessor's branch");
    expect(content).not.toContain("`--diff-base=<previous piece's branch>`");
  });

  it.each(BATCH_REPORTERS)('%s names start-ticket once in its report of created tickets', async (slug) => {
    const content = await readContentFile(`skills/${slug}/SKILL.md`);
    expect(countOccurrences(content, LAUNCH_LINE)).toBe(1);
    expect(content).toContain('Print it once per report, not once per ticket');
  });

  it('names start-ticket for the ticket that pull-from-backlog picks', async () => {
    const content = await readContentFile('skills/pull-from-backlog/SKILL.md');
    expect(content).toContain('Start #{N} in its own worktree: ');
    expect(content).toMatch(/Start #\{N\} in its own worktree: \S*start-ticket/);
  });

  it('asks instead of invoking on conflicting evidence or an unclear judgment', async () => {
    const dataFile = await readContentFile(ENTRY_POINTS);
    expect(dataFile).toContain('## When to ask instead');
    expect(dataFile).toContain('Or the first match is route 9 (Spike) or route 10 (Prototype round)');
    expect(dataFile).not.toContain('**A later plan.**');
    expect(dataFile).toContain('**An unclear judgment.**');
    expect(dataFile).toContain('A judgment that the reading settles is announced with its reason and invoked.');

    const skill = await readContentFile('skills/start-ticket/SKILL.md');
    expect(countOccurrences(skill, '#when-to-ask-instead')).toBe(2);
    expect(skill).toContain('name the candidate skills, and ask, rather than invoke');
  });

  it('names start-ticket in its description as the command for a fresh session', async () => {
    const content = await readContentFile('skills/start-ticket/SKILL.md');
    expect(content).toMatch(/^description: Start or resume the work in a ticket's worktree/m);
    expect(content).toContain('when stating how a fresh session starts or resumes a ticket');
  });

  it('limits the workflow rule on the launch command to a fresh session', async () => {
    const content = await readContentFile(WORKFLOW_PREFERENCES);
    expect(content).toContain(
      "When telling the developer how to start or resume a ticket's work in a fresh session, name `start-ticket`",
    );
    expect(content).toContain('a next-steps menu within a session names its own skills');
    expect(content).toContain('outside a skill that closes with its own next-steps menu');
  });

  it('has create-ticket offer to start the ticket of its own branch', async () => {
    const content = await readContentFile('skills/create-ticket/SKILL.md');
    expect(content).toContain('Nothing else, with one exception.');
    expect(content).toContain("Step 6 persisted the branch association, so the new ticket is the branch's own.");
    expect(content).toContain("When a step of another skill invoked it, that skill's report closes the turn.");
  });

  it('sends every piece of a split made after implementation to start-ticket alone', async () => {
    const content = await readContentFile('skills/implement-plan/SKILL.md');
    expect(content).toMatch(/Every piece enters at `\S*start-ticket\S*`, invoked without arguments/);
    expect(content).toContain('The fenced block of each launch prompt contains that invocation alone.');
    expect(content).not.toContain('then the scope notes that the session needs');
  });
});
