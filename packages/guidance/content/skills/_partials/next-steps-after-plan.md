## Next-steps options

### Options

| #   | Emoji | Option            | Description                                                     |
| --- | ----- | ----------------- | --------------------------------------------------------------- |
| 1   | 🧠    | Refine plan       | Review the plan for completeness and correctness                |
| 2   | ✂️    | Split the ticket  | Cut the plan at a seam into tickets that each ship on their own |
| 3   | 🚀    | Implement         | Work the plan's tasks, then choose a review pass                |
| 4   | ⏸️    | Start the blocker | Open the blocker's work first; this ticket waits for it         |

Option 4 renders only when the ticket has an open blocker, per the blocker read under [Recommendation rules](#recommendation-rules), so options 1–3 keep their numbers in every menu.

### Output format

Present the three options, and the fourth when the ticket has an open blocker, as a numbered list per [option format](#option-format). Each option has a strength marker (■■■/■■□/■□□/□□□); the recommendation rules below determine which option takes the strongest marker. Pros and cons are omitted by default; add a `➕` or `➖` line only when the specific plan presents a tradeoff that survives the option-format tests bearing on which option fits (e.g., "the schema change ships and is verifiable before the reader that consumes it," "every task follows the sibling table's established pattern"). Generic option properties ("structured review pass," "longer wall time") are noise and must be omitted. Include all known paths (plan, ticket) in each option line; omit paths that are not available in the current context. Use `~/`-relative paths when possible and absolute paths otherwise. Every line subordinate to an option (invocation guidance as much as a pro or con) is a nested list item, never a whitespace-indented continuation.

**The ticket and plan are the complete handoff.** Every option assumes that a fresh session acts on the saved artifacts alone, whether or not one does, so nothing that only this session knows distinguishes one option from another. A pro or con never cites the conversation, session-held context, or what is "already in context", and neither does the invocation guidance of any option, the spike's 🔬 Investigate included. When a fact that an option needs exists only in the session, the artifact is incomplete: Add the fact to the ticket or the plan before rendering the menu, rather than citing the session.

**One `➕` line is mandatory rather than omitted.** When Refine plan is the selected option, it must include a `➕` line naming the specific unsettled decision that the pass would raise (rule 1). The line names an open decision, never a reassurance about work already done: "a refine pass is the cheap way to find out whether I missed something" is the shape that this requirement exists to forbid. When Split the ticket is the selected option, it must include a `➕` line naming the plan's size and the pieces (rule 2). Selecting either without its line is a defect: If the line cannot be written, the rule did not match and the cascade continues. When rule 3 matches and the plan's `## Dependencies` names tasks that do not depend on any open blocker, Implement must include a `➕` line naming those tasks and the task before which the work must stop.

**Spike plans.** A spike plan has `## Investigation steps` rather than `## Tasks` (see [spike conventions](../_data/spike-conventions.md)). It is carried out to produce findings rather than implemented to produce a diff. Render option 3 as 🔬 Investigate, invoking {skill?:investigate-spike} with plan: {plan_path}, ticket: {ticket_source}; that skill works the investigation steps and ends the run with the plan's `## Deliverable`: the offer of the [closing post](../_data/spike-conventions.md#closing-post) on the ticket or, when the findings propose work, the recommendation of the triage round that offers it. Option 1 renders unchanged. Option 2 renders at □□□ with the `➖` that a spike produces findings rather than pieces that ship. In the recommendation rules below, rule 2 never matches on a spike plan, so Investigate is the fallthrough whenever rules 1 and 3 do not match. Rule 3 governs Investigate as it governs Implement, with the plan's investigation steps in place of its tasks, because `investigate-spike` confirms an open blocker as `implement-plan` does.

Options that invoke a skill include context-clearing guidance:

- **Refine plan**: Prepend "Clear context, then..." because the plan artifact is self-contained; prior conversation wastes tokens and can introduce bias.
- **Split the ticket**: No "Clear context" prefix, and no pasted invocation line; the split runs in this session because the library doesn't have a skill for it, and it cuts the pieces from the saved plan. See [Splitting the ticket](#splitting-the-ticket).
- **Investigate**: No "Clear context" prefix, for the same reason as Implement: `investigate-spike` re-resolves the plan and ticket from the environment.
- **Implement**: No "Clear context" prefix. The ticket and plan are self-contained, so `implement-plan` works the same in this session or in a fresh one, and clearing gains nothing: Unlike a refine or review pass, implementation is not harmed by sharing the planner's view. The user can also paste the same line into a fresh session, or into the other harness with its own skill sigil, in which the skill re-resolves the plan and ticket from the environment.

Example (rendered for the default case, in which the recommendation rules below select Implement):

```
Next steps:
1. 🧠 ■□□ Refine plan:
   - Clear context, then {skill?:refine-plan} with plan: {plan_path}, ticket: {ticket_source}
2. ✂️ ■□□ Split the ticket:
   - Selection runs the split in this session
3. 🚀 ■■□ Implement:
   - {skill?:implement-plan} with plan: {plan_path}, ticket: {ticket_source}
```

Example (rendered for a ticket blocked by #12, whose plan's `## Dependencies` names tasks 1–2 as independent of it):

```
Next steps:
1. 🧠 ■□□ Refine plan:
   - Clear context, then {skill?:refine-plan} with plan: {plan_path}, ticket: {ticket_source}
2. ✂️ ■□□ Split the ticket:
   - Selection runs the split in this session
3. 🚀 ■□□ Implement:
   - {skill?:implement-plan} with plan: {plan_path}, ticket: {ticket_source}
   - ➕ tasks 1–2 do not depend on #12; stop before task 3
4. ⏸️ ■■□ Start the blocker:
   - #12 (Add the schema field)
   - {skill?:start-ticket}, invoked without arguments in #12's worktree
```

Skill names for each option:

- 🧠 **Refine plan** -> `refine-plan`
- ✂️ **Split the ticket** -> `{skill:create-ticket}`, once per piece, in this session
- 🚀 **Implement** -> `implement-plan`; on a spike plan the option is 🔬 **Investigate** -> `investigate-spike`
- ⏸️ **Start the blocker** -> `start-ticket`, invoked without arguments in the blocker's worktree, in that worktree's session. The option's lines name each open blocker by reference and title, then give one such invocation per blocker. They name the blocker, never a path or a branch, so they read the same for a blocker in another repository, on another tracker, or without a worktree yet, and they do not offer to create a branch or a worktree. The option does not take a "Clear context" prefix, because its work runs in another session.

### Recommendation rules

Before checking the rules, read the ticket's open blockers when a ticket governs the plan, per [Open blockers](../_data/ticket-source-resolution.md#open-blockers), even when the resolve step already read them: A split earlier in the session can have created one. Also count as open each blocker of this ticket that the same turn's split records outside the tracker, which is each `--edge` that the split passes to the [implementation-order list](#implementation-order-list), and each `--unrecorded-edge` into this ticket that the same turn's list passes, whether or not the developer records it as a native blocker; the split and the list's judgment know their edges before either the menu or the list renders. When the ticket has an open blocker, option 4 renders whichever rule is selected. When the read fails, the menu is preceded by the line that [Open blockers](../_data/ticket-source-resolution.md#open-blockers) states for a failed read. When a ticket does not govern the plan, or it resolved from a source that [Open blockers](../_data/ticket-source-resolution.md#open-blockers) does not check, the read does not run.

Select the recommended option by checking these rules in order and stopping at the first match.

1. **Refine plan**: Recommend only when you can name a load-bearing decision that the plan leaves unsettled and that a refine pass would raise.

   A decision is **unsettled** when the plan invented it and nothing has challenged it. It is **settled** when it was ratified interactively, taken from prior design work, verified against source, or copied from an established pattern already in the codebase. A `## Decisions taken` entry that survived an approval checkpoint is ratified: The developer read it and did not overrule it. The calling skill's recommendation context tells you which: A plan whose forks were challenged and ratified interactively has settled decisions, and a plan produced without a design phase is likelier to have unsettled ones.

   Rule 1 also fails when the plan's residual unknowns are **empirical**, answered by running code or writing the test. A refine pass re-reads the plan and structurally cannot answer those. Only **analytical** residue, resolvable by a closer reading, counts.

   "The plan might have a flaw I missed" does not satisfy the test. That is a reassurance about work already done, not an unsettled decision.

   The following make a plan _more likely_ to have an unsettled decision. They are evidence to weigh, and none of them matches rule 1 on its own:
   - Changes to dependency boundaries (which libraries are used, which APIs are consumed, or how they're configured)
   - Changes to the shape or semantics of behavioral contracts or data structures
   - Far-reaching downstream consequences
   - Changes to control flow, state management, or execution order
   - Introduction of new interfaces, modules, or subsystems
   - A prior `refine-plan` round significantly altered the plan or expanded the scope of the changes needed to implement it

   When rule 1 matches, the rendered option must name that decision on a `➕` line. Being unable to write the line means rule 1 did not match.

2. **Split the ticket**: Recommend only when the plan is too large for one implement-and-review pass, and it contains two or more pieces that can each be merged and verified on their own. Both halves are required: Too large without a seam is not a match, and a seam in a plan that one pass would cover is not one either. A plan that touches two or more repositories matches whatever its size: Each repository is a piece, per the ticketing preferences.

   A piece gets its own ticket when it can be merged and verified on its own, not when it looks large enough to deserve one. The `➕` line names the size and the pieces, each with the tasks that it takes: `➕ eleven tasks across three packages, and two pieces ship on their own: the schema change (tasks 1–4), then the reader that consumes it (tasks 5–11)`. For a plan that spans repositories, the pieces are the repositories: `➕ three tasks across two repositories: the helper in williamthorsen/codeassembly (task 1), then the skill that calls it here (tasks 2–3)`.

   Structural properties (new module boundaries, changed interfaces, several packages) make a plan _more likely_ to be too large. They are evidence to weigh, and none of them matches rule 2 on its own.

   When rule 2 matches, the rendered option must name the size and the pieces on a `➕` line. Being unable to write the line means rule 2 did not match.

3. **Start the blocker**: When the blocker read before these rules finds an open blocker, select Start the blocker, and Implement (or Investigate) does not take the strongest marker. The menu then agrees with an implementation-order list printed for the same tickets, which puts the blocker first.

   Read which tasks are independent of a blocker from the plan's `## Dependencies` alone, never by inference from the task list; a plan whose section does not name independent tasks, or that does not have one, has none. When it names some, Implement takes ■□□ and the mandatory `➕` line naming those tasks and the task before which the work must stop. Otherwise Implement takes □□□, with a `➖` naming the blocker.

   When the blocker read fails, rule 3 does not match and Implement takes at most ■■□. When the read does not run, rule 3 does not match and the menu is unchanged.

4. **Implement**: All other cases (default), whatever the number of modules or packages that the plan touches. `implement-plan`'s closing menu re-decides the review depth from the realized diff, and it offers a split when the diff proves too large for one review pass, so a plan sent here is not committed to a single pull request.

   When the work is trivial enough that a review pass would catch nothing meaningful ([complexity levels 1–2](../_data/complexity-classification.md): a typo fix, an unused-import removal, a single-file mechanical rename), add a `➕` line noting that the follow-up review can be skipped at `implement-plan`'s closing menu. Because that menu decides the review from the diff that the implementation actually produced, a plan-time triviality read is a hint to it rather than a commitment.

#### Marker strengths

The selected option's marker follows how cleanly its rule matched: ■■■ when the rule's test is met squarely and the alternatives are worse on the criteria that decided it, ■■□ when the fit is good but an alternative stays defensible, ■□□ when little separates the options. Under rule 3, Start the blocker takes ■■■ when the plan does not name tasks independent of the blocker, and ■■□ when it does, because Implement then stays defensible. Because rule 4 is the cascade's fallthrough rather than a positive match, its marker follows how squarely rules 1 through 3 failed: ■■■ when none came close, ■■□ when one stayed defensible. The unselected options take ■□□ by default, and □□□ when one has a clear drawback in the current context.

Each skill supplies its own recommendation context (e.g., whether the plan was developed interactively, whether a review just completed). That context applies to rule 1's settled/unsettled test.

#### Splitting the ticket

<!-- include: split-ticket-compose.md / -->

**Cut the plans.** Cut a plan per piece from the approved plan, so that each piece's session can start at Implement. Keep each piece's plan in context when its ticket is created, so that `{skill:create-ticket}` saves the plan beside the ticket artifact and posts it on the ticket. Write each constraint that a piece's session needs, such as "merge only after `live` contains #N", into the `## Dependencies` section of that piece's plan before its ticket is created; a piece without a plan takes the constraint in its ticket's `## Context`.

<!-- include: split-ticket-create.md / -->

**Save the first piece's plan.** With two pieces, save the first piece's plan in the originating ticket's directory per `{skill:save-artifact}`. Its timestamp is later than the approved plan's, so `implement-plan` resolves it rather than the unsplit plan.

**Report.** Report the ticket references and the plan paths. Every piece enters at `{skill?:start-ticket}`, invoked without arguments, which chooses the skill that opens the work from the piece's artifacts per [entry points](../_data/entry-points.md). A fact that the choice needs and that the artifacts do not state belongs in the piece's ticket or plan, not in its prompt. The fenced block of each launch prompt contains that invocation alone, without a plan path, a scope note, a blocker, or another skill.

<!-- include: split-launch-prompts.md / -->

See [`scope-and-deferral.md`](../_data/scope-and-deferral.md) for the related decision on whether a finding warrants its own ticket. That decision (do now / batch later / separate ticket) is about work that comes up alongside the plan; rule 2 is about the plan's own work, and its seam test comes from the ticketing preferences: A piece gets its own ticket when it can be merged and verified on its own.
