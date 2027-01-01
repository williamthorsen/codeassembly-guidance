---
name: create-ticket
description: Create a ticket on the appropriate platform from conversation context
user-invocable: true
dependencies:
  skills:
    - create-gh-ticket
    - testing-conventions
---

# Create ticket

Create a ticket on the appropriate platform. The remote platform (e.g., GitHub) is the source of truth for the ticket number. Local artifacts are saved after the remote ticket exists, using the platform-assigned ID.

## Arguments

| Argument              | Effect                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--parent <ref>`      | Make the new ticket a child of the referenced ticket. One reference; a ticket has one parent. A platform's delegate states how a parent decides the child's issue type there. |
| `--blocked-by <refs>` | Mark the new ticket as blocked by the referenced tickets.                                                                                                                     |
| `--blocking <refs>`   | Mark the new ticket as blocking the referenced tickets.                                                                                                                       |
| `--label <labels>`    | Apply these labels with the ones that step 5 resolves. A delegate that does not apply labels reports them skipped.                                                            |
| `--repo <OWNER/REPO>` | File the ticket in this GitHub repository. See [Another repository](#another-repository).                                                                                     |
| `--umbrella`          | Create the ticket as an umbrella, whose children do its work. A platform's delegate states what it changes there, such as the issue type.                                     |

The three relationship arguments take ticket references in the project's own form (`#123`, `ABC-123`), comma-separated when more than one applies. Each is optional, and each overrides the inference in step 4 for its own relationship. `--label` takes label names, comma-separated, exactly as the repository spells them.

### Another repository

`--repo` files the ticket in another GitHub repository, and every step resolves against that repository rather than the session's: its configuration, its issues, and its artifact directory. Compare the value with `gh repo view --json nameWithOwner --jq .nameWithOwner`, ignoring case; when the two name the same repository, drop `--repo` and run as though it were absent. When the command fails, as it does in a session whose repository is not on GitHub, the two are different repositories.

Otherwise, resolve the target before step 1:

```bash
node {harness_home_dir}/skills/create-ticket/resolve-ticket-target.mjs --repo {OWNER/REPO}
```

It prints `{"repo": "...", "projectRoot": "...", "projectSlug": "...", "ticketRefPrefix": "...", "missing": [...]}`. `repo` is the canonical `OWNER/REPO`, used as `{target_repo}` below. `projectRoot` is a directory that contains the target's `.meta/label-map.json` and `.agents/preferences.yaml` as they appear on its default branch; `missing` names each that it does not contain, and the completion output reports each. On a non-zero exit, nothing has been created: Report the helper's stderr and stop.

The steps below state what changes for a target repository. A step that does not mention it runs unchanged.

<!-- guidance-hook: ticketing-preferences -->

## Process

### 1. Resolve project metadata

Get `project_slug` and `artifact_base_dir` -- but NOT the new ticket's `ticket_id` (that comes from the platform in step 6).

- Invoke `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs` via Bash to obtain `project_slug`, `artifact_base_dir`, and `ticket_base_url` from the manifest JSON emitted on stdout
- From the same manifest JSON, also read `ticket_id` as `branch_ticket_id`, the ticket from which the current branch is derived (empty when the branch name does not encode a ticket). The step-4 inference and the step-6 guard both read it; the new ticket's authoritative `ticket_id` still comes from the platform in step 6. Read `branch_name` and `default_branch` too, which the step-6 guard compares.
- Read `project.ticket_ref_prefix` from `.agents/preferences.yaml` (e.g., `CODY-`); if absent, default to empty string

For a [target repository](#another-repository), take `project_slug` from the helper's `projectSlug` and `ticket_ref_prefix` from its `ticketRefPrefix` instead. `artifact_base_dir` stays the session's.

### 2. Write ticket content

Create the ticket body describing WHAT needs to be done: problem, context, and acceptance criteria. Do NOT include the plan inline. Do NOT include the ticket ID in the heading yet (it's not known until step 6).

```markdown
<!-- include: ../_partials/ticket-skeleton.md / -->
```

**Spike mode.** If the ticket describes a spike, use the spike ticket template in [spike conventions](../_data/spike-conventions.md) in place of the skeleton above.

**Product-idea mode.** If the request describes a product idea to explore through a round of competing prototypes, use the product-idea ticket template in [product-idea conventions](../_data/product-idea-conventions.md) in place of the skeleton above.

<!-- include: ../_partials/ticket-composition.md / -->

`create-ticket` does not produce a plan, so _the implementation_ is derived when the work is later planned; state the subject and outcomes, and leave mechanism for that step.

<!-- include: ../_partials/ticket-criteria-conventions.md / -->

<!-- include: ../../_partials/prose-line-breaks.md / -->

Also draft the ticket string, per [`title-voice.md`](../_data/title-voice.md), for use in step 6.

Then decide the ticket's scope and type, for use in steps 5 and 6. The type is the [work type](../_data/work-types.json) of the change that the ticket asks for: a ticket reporting a defect is `fix`, and one asking for a new capability is `feat`. Append `!` only when the proposed change breaks consumers and the type's `breakingPolicy` admits the marker. The scope is the workspace that the change belongs to, per [Scope values](../_data/title-templates.md#scope-values); a change spanning more than one takes `*`, which does not render or label any scope. The pull request that implements the ticket compares its derived type with the type label applied here.

<!-- include: ../../_partials/work-type-choice.md / -->

For a [target repository](#another-repository), the scope is a key of the `scopes` section in `{projectRoot}/.meta/label-map.json`, or `*` when the target does not have a label map.

### 3. Resolve platform

For a [target repository](#another-repository), the platform is `github`: Skip the resolution below, and invoke its delegate.

Determine where to create the remote ticket:

1. **Preferences**: Check `.agents/preferences.yaml` → `integrations`:

- If exactly one integration is enabled → its key, such as `jira`
- If multiple enabled → ask

2. **Git remote**: If the preferences do not explicitly enable any integration:

- `git remote get-url origin` pointing to `github.com` → `github`
- Other hosts → ask

3. **Ask**: If platform cannot be determined

Once the platform resolves, invoke the delegate that its line below names, and follow the line when it says to stop. Do not fall back to another platform.

<!-- delegate-slot: ticket-creation [github, jira, linear] -->

Invoke it once. Each later step performs one of its parts, per the [delegate interface](#delegate-interface), without invoking it again. Read its constraints now, for steps 4 and 5.

### 4. Decide relationships

Three relationships are available, each stated from the new ticket's side:

- **parent**: The new ticket is a child of an existing ticket.
- **blocked-by**: The new ticket cannot proceed until the work of an existing ticket is merged.
- **blocking**: An existing ticket cannot proceed until the work of the new ticket is merged.

Decide which apply from the reason this ticket is being created, narrowed by `branch_ticket_id` (step 1): Work split out of the current branch's ticket relates to it, and a backlog idea raised in passing does not. An argument supplied by the caller replaces the inference for its own relationship.

Name the ticket that each inferred relationship concerns, per "Recording relationships" in the ticketing preferences. The reason for a ticket names whichever umbrella it is about, so do not take that ticket as the target without testing it:

- **An inferred blocker is never a ticket that has children.** When the needed work is in an umbrella, an epic, or an iteration, name the child that does it. When that work does not have a ticket of its own, say so at the confirmation, and propose splitting it out to block on. Read whether a candidate has children as the delegate's constraints state. When the delegate cannot report them, say at the confirmation that the check did not run, rather than treat the candidate as a ticket without children.
- **An inferred parent passes the parent test.** When the candidate's outcome is met without the new ticket, as for a ticket that extends or refines the feature that the candidate delivers, do not infer the candidate as the parent: Name the unit in which the new ticket is scheduled, such as a later iteration, or do not infer a parent.

For a [target repository](#another-repository), do not infer any relationship from `branch_ticket_id`, which identifies a ticket in the session's repository; apply only those that the arguments state. A reference resolves in the target, so pass a ticket in any other repository as its URL.

Apply the delegate's constraints to the decision: Each rule that they state for a relationship changes the decision here, before the confirmation, and a skip that a rule names is reported in the completion output.

**Most tickets have none, and for those, say nothing.** When nothing applies, continue to step 5 without asking.

When one or more apply, state each relationship and its target in the project's own reference form and confirm before anything is created, so that a wrong target is visible while it is still free to correct. A relationship supplied through an argument is one that the caller has already confirmed: State it in the completion output and do not ask about it; the confirmation covers the inferred relationships alone. If the delegate's constraints say that the platform cannot express one of them, say so here rather than reporting it as a skip in step 7.

<!-- include: ../_partials/action-items.md / -->

### 5. Resolve labels

When the delegate's constraints say that the platform applies labels, resolve them from the scope and type decided in step 2:

```bash
node {harness_home_dir}/scripts/describe-change.mjs resolve-labels --scope "{scope}" --type "{type}"
```

For a [target repository](#another-repository), add `--project-root "{projectRoot}"`, so that the labels come from the target's label map.

Read `labels` from the output, `{"labels":["feature","breaking","scope:agents"]}`; [`resolve-labels`](../_data/title-templates.md#resolve-labels) states what it contains. When the list is empty, the create call does not apply any labels. Relay any warning that the run writes to stderr.

When the platform does not apply labels, skip the command, and `labels` is an empty list. Either way, pass `labels` and the labels given through `--label`, as `caller_labels`, to the create part in step 6 as two lists: A delegate that cannot apply `caller_labels` reports them skipped.

### 6. Create remote ticket

The title and the branch association are the same on every platform; only creation itself differs. Render the title, create through the delegate, then finish at [Persist the branch association](#persist-the-branch-association).

#### Render the ticket title

Render with `describe-change.mjs`. Do **not** pass `--ticket-ref` when creating a ticket; the new ticket does not have a ref yet (that's what this step assigns).

```bash
node {harness_home_dir}/scripts/describe-change.mjs render-titles --title "{title}" --scope "{scope}" --type "{type}" \
  | python3 -c "import sys,json; print(json.load(sys.stdin).get('ticket_title',''))"
```

For a [target repository](#another-repository), add `--project-root "{projectRoot}"`, so that the title follows the target's `ticket.title_format`.

Use a JSON parser (python3 above; `jq -r '.ticket_title'` if `jq` is available) instead of `grep`/`cut` because rendered titles may contain backslash-escaped double quotes (`\"`), which a regex extractor would silently truncate.

The pipeline prints the rendered title. Read it from the command's output and pass it to the create part below as `ticket_title`, as literal text; it already includes any prefix (per the configured `ticket.title_format`) and the bare title text. Assigning the parse instead prints nothing, and a shell variable does not survive to the create call, so a call that reads `$ticket_title` submits an empty title. If the script is not found, fall back to the bare `{title}`.

#### Create through the delegate

Perform the delegate's create part with `ticket_title`, the step-2 body, `labels` and `caller_labels` (step 5), the work type and `--umbrella`, the parent that step 4 decided, `target_repo` for a [target repository](#another-repository), and `ticket_ref_prefix` and `ticket_base_url` (step 1).

Use the `ticket_id` and `url` that it returns in the steps below. When it returns `fallback`, take the [no-remote fallback](#fallback-no-remote-platform) with its warning. Keep its skipped labels, its skipped parent, and its `completion_lines` for the completion output.

#### Persist the branch association

For a [target repository](#another-repository), skip this section and report the skip, e.g. `Ticket {url} filed in another repository; skipped branch-manifest association.` The `ticket_id` comparison below would match a target issue whose number equals the branch's ticket ID.

Persist the new ticket's URL into the branch manifest so that later sessions reuse it (see [ticket source resolution](../_data/ticket-source-resolution.md#stored-ticket-url)), but only when the new ticket belongs to the current branch. Compare `branch_ticket_id` (step 1) against the `ticket_id` that the create part returned, and `branch_name` against `default_branch` (both step 1). The second comparison strips `default_branch`'s remote first, taking everything after its first `/`, since `default_branch` is remote-qualified (`origin/main`) whereas `branch_name` is bare (`main`). Comparing the two as written does not match on any branch and silently disables the guard.

- When the branch is not the default branch, and `branch_ticket_id` is either empty (the branch name does not encode a ticket) or equal to `ticket_id` (the branch is already linked to this ticket), persist:

  ```bash
  node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs --set-ticket-url "{url}"
  ```

- When the branch is the default branch, the new ticket is a backlog ticket by construction: That branch is not derived from any ticket, so it does not have an association to record. Skip the persist and report it, e.g. `Ticket {ticket_id} created on default branch {branch_name}; skipped branch-manifest association.`

- Otherwise the new ticket is a backlog/follow-up ticket created from an unrelated branch. Skip the persist so that it does not overwrite the branch → ticket link, and report the skip in the completion output, e.g. `Backlog ticket {ticket_id} created while on a branch linked to ticket {branch_ticket_id}; skipped branch-manifest association.`

The deriver refuses the write on the default branch regardless, per [Stored ticket URL](../_data/ticket-source-resolution.md#stored-ticket-url). Deciding it here produces the reported skip rather than a stderr diagnostic that never appears in the completion output.

Compare `ticket_id` rather than a bare issue number. `branch_ticket_id` comes from the deriver, and a delegate returns `ticket_id` in the same form, so the two agree on every project: bare on a `#`-style project, and prefixed when `ticket_ref_prefix` is a project key or the tracker's identifiers contain a team key. Comparing a bare number works only in the first case and silently skips every persist in the second.

Skip this section entirely when step 6 did not resolve a URL; there is nothing to store.

### 7. Apply relationships

Skip this step when step 4 decided none.

When step 6 did not create a remote ticket (the [no-remote fallback](#fallback-no-remote-platform)), there is nothing to link. Skip every relationship that step 4 decided, each with that as its reason, and report them. Never drop a relationship confirmed by the user without a line in the completion output.

Otherwise apply relationships after the ticket exists rather than as part of creating it. A reference rejected by the platform then fails only the link; the same reference passed to the creation call would fail the creation of the ticket. A platform whose clients must set the parent at creation is the exception: Its create part sets the parent and returns `parent_applied`, and its delegate states what replaces the guarantee there.

#### Relate through the delegate

Perform the delegate's relate part with `ticket_id`, each relationship that step 4 decided, `target_repo`, and `ticket_base_url`. Leave the parent out when the create part returned `parent_applied` or `parent_skipped`. Report what it applied and what it skipped.

#### When a relationship cannot be established

A relationship that the platform cannot express, and a call that fails, are each recorded and skipped. Never abort the run over one: The ticket already exists by this point, and losing the link does less harm than losing the ticket. Include every skipped relationship and its reason in the completion output; that report makes a platform's missing relationship surface visible.

### 8. Save local artifacts

Compute `ticket_ref` for the heading from `ticket_id` and `ticket_ref_prefix` (both already in scope from step 1) using the same logic applied by the bundled deriver:

- If `ticket_ref_prefix == '#'` and `ticket_id` is purely numeric: `ticket_ref = '#' + ticket_id`
- Otherwise: `ticket_ref = ticket_id`, because an ID that contains a prefix, such as a Jira key or a Linear identifier, already displays as itself

Ticket directory: `{artifact_base_dir}/projects/{project_slug}/tickets/{ticket_id}/`

`mkdir -p` the target directory before writing.

Save the ticket as a ticket-level artifact:

```
{YYYYMMDD-HHMMSSZ}_{slug}_ticket.md
```

The artifact begins with YAML frontmatter conforming to the [universal artifact frontmatter](../_data/artifact-conventions.md#universal-artifact-frontmatter) schema. Resolve fields per [Frontmatter resolution](#frontmatter-resolution) below. The body heading should include the ticket reference: `# {ticket_ref}: {title}`. On a GitHub-style project (`ticket_ref_prefix: '#'`) with issue number `461`, this renders as `# #461: {title}`.

Example: `20260226-213000Z_role-type-architecture_ticket.md`

If a plan is also saved in step 9, it uses the same frontmatter shape with `provenance.skill: create-ticket`.

### Frontmatter resolution

The artifact's frontmatter conforms to the [universal artifact frontmatter](../_data/artifact-conventions.md#universal-artifact-frontmatter) schema.

Source `{model_id}` from your system-prompt environment block: the line `model named ... model ID is ...`.

Run `{harness_home_dir}/scripts/resolve-frontmatter.sh --skill create-ticket --interactive true --model "{model_id}" --override ticket_id="{ticket_id}" --override ticket_ref="{ticket_ref}"` via Bash, substituting the just-created ticket's `ticket_id` (step 6) and `ticket_ref` (computed above). Prepend the output verbatim to the artifact body.

The `--override` flags force the frontmatter to the new ticket's own `ticket_id`/`ticket_ref` (the same values that its directory and `# {ticket_ref}:` heading use). Without them, `resolve-frontmatter.sh` resolves these from the current branch's manifest, so a ticket created from an unrelated branch would take the branch's id instead of its own. `branch` is left un-overridden so that it stays as authoring provenance. This applies to both the ticket artifact (step 8) and the plan artifact (step 9).

Append `--extra copies_remote=true` to the ticket artifact's invocation, and to that one alone, when step 6 created a remote ticket. It records that the saved body is a copy of the ticket of record; see [ticket frontmatter](../_data/artifact-conventions.md#ticket-frontmatter). Omit it on the [no-remote fallback](#fallback-no-remote-platform) alone, which saves a snapshot without a ticket of record to copy.

### 9. Save plan (if present)

If a plan exists in conversation context, save it as a ticket-scoped artifact in the same directory:

```
{YYYYMMDD-HHMMSSZ}_{slug}_plan.md
```

Then compose the comment in the plan comment format below, and attach it to the remote ticket through the delegate's comment part, with `ticket_id` and `target_repo`.

**Neither.** When the comment part returns the comment skipped, or the [no-remote fallback](#fallback-no-remote-platform) left nothing to comment on, the plan is saved locally alone. Report that in the completion output rather than passing over the attachment in silence.

Plan comment format:

```markdown
**Implementation notes** (from planning session, {YYYY-MM-DD})

_These notes capture initial exploration and a proposed approach.
The implementer should verify assumptions and adapt as needed._

{plan content}

---

Plan artifact: `{saved plan path}`
```

### Fallback: No remote platform

If remote ticket creation fails or a remote platform is not available, fall back to an auto-generated ticket ID: `{YYYYMMDD}-{4 random hex}` (e.g., `20260226-a3f2`). Save local artifacts using this ID. Log a warning that the remote ticket was not created, and report every relationship that step 4 decided as skipped per step 7.

## Completion

```
Remote ticket created: {URL}               <- only if a remote ticket was created, never on the no-remote fallback; its {ticket_id} when no URL resolved
Ticket saved: {ticket artifact path}
Plan saved: {plan artifact path}           <- only if plan existed
Plan comment skipped: {reason}             <- only if a plan was saved but not attached
Relationships: {list}                      <- only if any were created
Relationships skipped: {list with reasons} <- only if any were skipped
Labels skipped: {labels}                   <- only when the create part skipped any
{completion_lines}                         <- the delegate's lines, verbatim and in order; nothing when empty
Branch association skipped: {reason}       <- only when the step-6 guard skipped the persist
Start in its worktree: {skill?:start-ticket} <- omitted for a ticket in another repository
Target configuration missing: {files}      <- only when the target's default branch lacks a file in `missing`
```

Nothing else, with one exception. When all three conditions below hold, close the turn with an action-items block, as step 4 states it, that offers to invoke {skill?:start-ticket}:

- The session is interactive, not a dispatched subagent's.
- The developer invoked this skill directly. When a step of another skill invoked it, that skill's report closes the turn.
- Step 6 persisted the branch association, so the new ticket is the branch's own.

The `Start in its worktree` line names the skill and offers nothing. Beyond that exception, neither the report nor the turn offers to create or start the filed ticket's worktree, to implement the ticket, or to open its pull request: The developer runs each ticket in its own worktree and session.

<!-- include: ../_partials/ticket-delegate-interface.md / -->
