# Spike conventions

Spike work is an investigation, not a build: Its artifacts answer questions and enable a decision rather than deliver observable software behavior. This file defines the spike-shaped ticket and plan templates that the ticket- and plan-authoring skills use in place of their feature templates when the work is a spike, and the [closing post](#closing-post) that ends every spike.

The ticket is the record of a spike, and the findings artifact is its log: The artifact holds the full findings and the evidence, and the ticket holds what the spike concluded. See [Purpose](artifact-conventions.md#purpose) for the artifact directory's role.

Spike mode is entered explicitly (the invocation signals it) and is not auto-detected from ticket type, label, or title. {skill?:start-ticket} signals it for a ticket or a plan written in the shape of a template below, per [entry points](entry-points.md). Everything outside the two templates below (source resolution, staleness, Q&A, saving) is unchanged from the feature flow.

The concision and content-placement doctrines for feature tickets and plans apply unchanged; only what differs for a spike is stated here.

## Spike ticket template

```markdown
# Spike: {question}

## Question

{What is unknown, and why the answer matters: the uncertainty driving the spike.}

## Context

{Background, prior art, what prompted the question.}

## Scope

{What will and won't be investigated: "explore X, not Y".}

## Timebox

{Effort ceiling, e.g. "1 day".}

## Acceptance criteria

### Questions to answer

- [ ] {A question that the investigation must resolve.}

### Decisions to enable

- [ ] {A decision that the findings must make possible.}

Deliverable: a findings & recommendation artifact, and the closing post on this ticket, followed by the ticket's close.
```

`Context` and `Scope` are opt-in: Include either only when it adds signal on which the reader must act.

Differences from the feature ticket: `Question` replaces `Problem`; `Timebox` is a first-class section; acceptance criteria are questions-to-answer and decisions-to-enable rather than observable-behavior checkboxes; the spike ticket does not have a test or documentation criterion; the deliverable is a findings artifact, saved as a `spike-findings` artifact via the standard `save-artifact` conventions, and the [closing post](#closing-post) on the ticket.

## Spike plan template

```markdown
# Spike plan: {Title}

## Context

{What the spike investigates and how this plan connects to the ticket.}

## Approach

{The investigation strategy in 2-3 sentences.}

## Decisions taken

- {🔲 while it awaits the checkpoint} {A decision that the agent took without asking, with its one-line reason.}

## Timebox

{Effort ceiling, mirroring the ticket.}

## Investigation steps

### Step 1: {Line of inquiry}

**Probes:** {Which question this step answers.}
**How:** {Approach: code read, throwaway prototype, benchmark, experiment.}
**Answered when:** {What resolving this step looks like.}

## Open questions & risks

{Unknowns that may redirect the investigation.}

## Deliverable

{The findings & recommendation artifact (the answers reached, a recommendation, and residual unknowns), and the closing post on the ticket, followed by the ticket's close, offered at the closing checkpoint and made on consent, per `spike-conventions.md` § Closing post.}
```

Differences from the feature plan: Investigation steps, each framed by the question that it probes, replace tasks with create/modify/test file lists; `Timebox` is first-class; `Deliverable` replaces `Verification`, since a spike produces findings rather than verifiable behavior, and it names the [closing post](#closing-post); a step does not have a test or documentation criterion.

The `investigate-spike` skill carries out a spike plan.

## Closing post

The agent that ends a spike posts its conclusion on the ticket as a comment, then closes the ticket as completed. The post contains:

- The answer to each of the ticket's questions to answer.
- The recommendation on each of the ticket's decisions to enable.
- The counts and the proposed groupings, when the spike produced them.
- Links to the published page, when the spike published one, and to the findings artifact, with the artifact's path written `~/`-relative, so that the post does not publish a home-directory path.

The skill that ends the spike offers the post. When the findings leave an item without a disposition and the ticket is on a [triage platform](#triage-platforms), the triage round that disposes of them on the same ticket ends the spike: `triage-spike-findings` offers the post, and the skill that produced the findings names the triage as its next step without offering the post, which could not yet answer the decisions to enable. When the findings leave nothing to triage, the skill that produced them offers it. A follow-up triage ticket for a later batch does not take a closing post, because its dispositions comment is its record: `triage-spike-findings` closes it as completed, without a post, once that comment is posted, under the confirmation that covers the round's writes. The post on the original ticket names the follow-ups.

Offer the post and the close as one item in the closing action-items block of that skill, show the post's body, and name both actions in the ask: "Post this conclusion on #420 and close it as completed?". Make both writes only on consent: They are remote writes, and the developer is the one who can tell whether a finding is fit for the ticket's tracker and whether the spike is done. Consent to the offer is the developer's call on closing the ticket. When the developer declines, post nothing and leave the ticket open. When the session does not have a ticket, do not offer it.

Before writing, read the ticket's comments and its state, and decide each write on its own, so that a rerun neither posts the conclusion twice nor fails on a closed ticket:

- Post the conclusion unless a comment already opens with the post's first line. Pass the body through a file, per [gh body file](ticket-platform-github.md#gh-body-file).
- Close a GitHub ticket with `gh issue close {number} --reason completed` only while its state is `OPEN`.
- Make both writes on a Jira ticket with `node {harness_home_dir}/scripts/manage-jira-ticket.mjs close --key {key} --post {body file}`, which makes both checks and transitions the ticket only while its status category is not `done`. The repository's `integrations.jira.done_status` preference names the status to which it transitions. When `acli` is unavailable or signed in to another site, make the same two checks through the Jira client that {skill?:update-jira-ticket} names.

## Assessment tickets

A ticket that schedules one run of an assessment skill, one of route 8's set in [entry points](entry-points.md#routes) other than `triage-spike-findings`, opens its body with the line ``Run `{skill}` on {unit}.``, naming the skill and the unit that it assesses, so that `start-ticket` routes the ticket to that skill. Each assessment skill's inputs state what its unit names.

The lines after it may give scope notes, one per line, each in the form `{Name}: {value}`:

```markdown
Run `assess-code-health` on `packages/guidance`.

Window: 90 days
Exclusions: generated helper bundles
```

A note's name is one of the skill's inputs or a field of the brief that the skill proposes at its checkpoint, and each assessment skill's inputs name the notes that it reads. A note presets that value: The skill still halts at its checkpoint, shows each preset value as taken from the ticket, and proposes or asks only for the values that the ticket lacks. The skill lists a note whose name matches neither at the same checkpoint, as unread.

## Findings batches

A batch is the set of items that one triage round inventories: the proposals, findings, and ideas of a findings artifact, with a grouping counted as one item. A batch holds at most 10 items, so that the developer can review it in one sitting.

Each batch has a ticket of its own, which covers the assessment that produced the batch and the triage round that disposes of it, so the ticket's [closing post](#closing-post) follows the triage round. An assessment that spans more than one unit is an umbrella with one child per unit, each child covering that unit's assessment and triage round and blocked by the child before it, so that each round runs after the earlier rounds have posted their dispositions and can read them. A findings artifact that holds more than 10 items is triaged in several batches, each on its own ticket, as `triage-spike-findings` states.

Each batch's ticket, including each child of a multi-unit umbrella, takes the form that [assessment tickets](#assessment-tickets) states.

## Triage platforms

`triage-spike-findings` supports GitHub and Jira. The platform is where the tickets live, resolved as {skill?:create-ticket} step 3 resolves it, not the code host that the session-context manifest's `scm` names: A Bitbucket repository can keep its tickets in Jira.

On a ticket on any other platform, the skill that produced the findings does not name the triage as its next step: It names the items that the findings leave for disposal by hand, and offers the [closing post](#closing-post) as it does when the findings leave nothing to triage. `triage-spike-findings` stops at its preflight on such a ticket.

## Aligning a spike

When `align-ticket-with-implementation` reconciles a spike, the branch's "implementation" is the findings: Reconcile whether the investigation answered its questions and reached a recommendation, not whether the branch met acceptance criteria. Align the ticket's questions and decisions to what the investigation actually concluded.
