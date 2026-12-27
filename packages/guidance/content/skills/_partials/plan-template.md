**Detail threshold:** Include enough detail that a competent engineer, reading only the plan and ticket, would make the same architectural decisions you would. Omit details that they'd arrive at independently. Compose at this altitude from the outset ([concision principle](../_data/concision.md)); a plan drafted tight beats a fuller one pared down.

```markdown
# Implementation plan: {Title}

## Context

{Brief context linking this plan to the ticket}

## Approach

{High-level strategy, 2-3 sentences}

## Decisions taken

- {🔲 while it awaits the checkpoint} {A decision that the agent took without asking, with its one-line reason}

## Tasks

### Task 1: {Name}

**Files:**

- Create: `path/to/new-file.ts`
- Modify: `path/to/existing.ts`
- Test: `path/to/test.ts`

**What:** {What this task accomplishes and why}

**Key decisions:**

- {Design choice that the coder needs to know}

**Acceptance criteria:**

- {How to know this task is done}

### Task 2: {Name}

...

## Risks

{Known risks, unknowns, or areas where the coder may need to adapt}

## Verification

{The checks that the agent runs to verify the whole plan is complete: quality gates, integration checks}
```

`## Dependencies` (external dependencies or blockers) is the one optional section: Insert it between `## Risks` and `## Verification` only when the plan has external blockers, and omit it otherwise. For each blocker, it names the tasks that depend on it, or states that every task does, because the next-steps menu reads the tasks that do not depend on an open blocker from this section alone.

**Per-task test criterion:** When a task creates or modifies testable behavior, its acceptance criteria must include a test criterion that asks for coverage at the cheapest tier that observes the behavior, per the placement rules in the `testing-conventions` skill (e.g., "New/modified behavior is covered by tests at the cheapest tier that observes it"). Omit it when the change falls entirely within the carve-outs defined in the `testing-conventions` skill, or when the only tests that it would require are ones that fail that skill's bar for earning a place.

**Per-task verification guidance:** When the work's output is unsettled per [project stage](../_data/project-stage.md), each task that produces the output verifies it through a reading round rather than a golden reference, an answer key, or an eval gate: The agent runs the output on real inputs, starting from the user's own example of the output when one exists, and presents it, and the developer's judgment of it is the task's `**Residue:**`, because only the developer can approve a target. Plan a golden reference or an eval only as a task that follows the developer's approval of an output, and freeze it from that output.

**Per-task documentation criterion:** When a task adds, removes, or renames user-facing surface (CLI flags, commands, API endpoints, configuration keys, environment variables), its acceptance criteria must include updating documentation, help text, and usage examples, including removal of references to anything that no longer exists.

**Per-task README guidance:** When a task writes or revises a README, consult {rulebook:readme-conventions} while planning the task. Its key decisions name the rulebook, the table row that fits the README, and what that row says the README leads with, keeps, and omits, so that the constraints are available to an implementer that cannot load the rulebook.

**Per-task documentation placement:** When a task writes or revises guidance or documentation, its key decisions name the source that defines each fact that the task documents, and the task writes a pointer to that source rather than a copy, per the "Documentation placement" section of the shared agent instructions.

**Per-task interface guidance:** When a task defines colour tokens, styles or writes interface text, or builds a page, a prototype, or a UI component, consult {rulebook:accessibility-conventions}, {rulebook:visual-design-conventions}, and {rulebook:ui-copy-conventions} while planning the task. Its key decisions state the contrast and size floors and the contrast check, the interaction states that each interactive element shows, the model, the placement, and the state attribute of each control that reveals a region or toggles a setting, the order of each affordance and the content that it affects, the explanation of each action whose consequence is not evident from its label and the form that it takes, the cue that marks each state for which a reader scans a list, the values that each field offers and when it reports an invalid one, the elapsed time of each long action, the affordance and the notice of each mode outside the product, the rank of each action and the group of controls that contains it, the spacing, proximity, alignment, hierarchy, mark, severity, role, and identity rules, and the vocabulary, the copy rules, and the copy budget, so that the constraints are available to an implementer that cannot load the rulebooks. When the plan changes a visible component, its `## Verification` includes the browser check of each new or changed interactive element that the accessibility rulebook states, the browser check of each new or changed view that the visual-design rulebook states, and the copy check that the UI-copy rulebook states, and asks for the record that each browser check ends in.

**Data-change guidance:** When the work changes the shape of persisted data or writes to shared state, consult {rulebook:shared-data-conventions} while planning. Scope the plan to one step of the expand, migrate, contract sequence, and name that step in the key decisions of each task that touches the data. A task or verification check does not run a migration or another write against shared state before merge. When a verdict from an agent decides such a write, the acceptance criteria of the task that implements the verdict name the evidence and the script that checks it before the write. When the work adds or changes a skill that writes to shared state, `## Verification` runs the skill against the real data up to its approval checkpoint or as a dry run, and reviews each verdict that the run would act on.

**Per-task findings-batch guidance:** When a task runs an assessment or a triage of findings, scope it to one batch, as [findings batches](../_data/spike-conventions.md#findings-batches) states.

**Per-task invoked-skill guidance:** When a task invokes a skill, read that skill while planning the task and record in the task's key decisions what the skill declares under three headings: its ordering relative to other skills, its default target when the task does not pass an argument, and the preconditions that it states. Read every skill that the plan's tasks name, and record a skill declaring none of the three as declaring none, so that a reader can tell a completed check from an absent one. A skill that cannot be read is recorded as unread, never as declaring none. When an ordering constraint names a skill that the plan's tasks do not invoke, add the task rather than record the constraint alone.

**Who performs a step.** Every task and every `## Verification` check names the agent as its actor. A part that only the developer can perform is written as a `**Residue:**` line under the task, after **What:** and in the same position as **Key decisions:**, in the form "**Residue:** {what the developer alone can do}: {why the agent cannot}", and the task's other parts stay the agent's. A residue that a person must perform on each machine is one script per machine, run once, which checks its own result and prints only the facts that the agent needs; the agent writes and commits the script. A record of the work, such as a log entry or a ticket comment, is never residue, and the residue is never shipped as documentation for a person to follow. Check a resource's availability before naming it as a risk; when a step needs something that only the developer can supply, such as a credential or a running service, the step states the ask for that resource, never a degraded fallback and never the step as the developer's. A step in a web page, a web form, or a web console is the agent's, through a CLI, an API, or a browser that the agent drives, and its residue is at most a sign-in, a second-factor answer, or a consent click. A manual check is cut when an automated test or a check in `## Verification` asserts the same observable outcome, and stays, as the agent's, when it would show something that the tests do not assert. A task or check that calls a live agent or model, such as an eval run, states its run count, counting each call as a run, because such a call is spend: Approving the plan approves those runs and no others. A check proposed against a deployed branch accounts for a `live` worktree, which runs the merged tree rather than the branch.

Before (a verification task handed to the developer):

> **What:** After the branch is pushed and Vercel builds the preview, the owner exercises `/lab/book-row` by keyboard and on a touch device against the checklist in Task 9. Defects found there are fixed on the branch. Once the owner confirms, delete the lab route in its own commit.
>
> **Acceptance criteria:** The owner has confirmed the controls on the preview.

After (the agent runs the check, and the residue is the one part that emulation cannot show):

> **What:** Drive `/lab/book-row` through the debug browser with keyboard input and touch emulation against the checklist in Task 9, fix what the check finds on the branch, then delete the lab route in its own commit.
>
> **Residue:** How the rating control feels on a physical phone: emulation does not report touch feel.
>
> **Acceptance criteria:** Every item of the checklist passes in the debug browser, and the lab route is gone.

#### What belongs in the plan

- Task decomposition with ordering and dependencies
- File-level decisions (create, modify, test)
- Key decisions that state design choices
- The decisions ledger: every call that the agent took in place of an ask, its reason, and whether it is provisional
- Acceptance criteria per task
- Risks and unknowns

Code belongs in the plan only when it records a decision that isn't obvious from prose: for example, an interface that constrains how components interact, or an algorithm whose shape isn't implied by the description.

#### What does NOT belong in the plan

- Commit messages
- Shell commands (test runners, build commands)
- TDD step-by-step ceremony
- Implementation code for straightforward logic
