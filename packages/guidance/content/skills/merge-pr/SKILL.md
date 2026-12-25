---
name: merge-pr
description: Merge a pull request by composing a merge-commit message, validating PR state, and delegating to the platform's merge API
user-invocable: true
---

# Merge pull request

Merge a pull request on the appropriate platform. `describe-change.mjs` resolves the merge-commit title and body from the PR's `change-record` block, its commits, and its curated description; this skill presents what it resolves at an approval gate, then delegates the actual merge to a platform-specific skill (`merge-gh-pr` or `merge-bb-pr`).

## Optional arguments

| Flag                          | Effect                                                                                                                                                     | Default                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `--pr {n}`                    | Merge PR `{n}` instead of the PR for the current branch.                                                                                                   | PR for the current branch     |
| `--scope {scope}`             | Override the scope. Outranks the PR's `change-record` block and every other source; `*` merges without a scope.                                            | resolved in step 3            |
| `--type {type}`               | Override the work type, spelled bare (`feat`, not `feat!`). Outranks the PR's `change-record` block and every other source, and keeps the resolved marker. | resolved in step 3            |
| `--breaking`, `--no-breaking` | Merge as breaking, or as not breaking. Outranks the PR's `change-record` block and every other source.                                                     | resolved in step 3            |
| `--strategy {s}`              | Override the merge strategy: `squash`, `merge`, or `rebase`.                                                                                               | per `merge_strategy`          |
| `--delete {v}`                | Override branch deletion: `both`, `remote`, or `none`. `both` is GitHub-only.                                                                              | per `merge_deletion_strategy` |
| `--confirm`                   | Show the approval gate even when `merge.approval` is `auto`.                                                                                               | per `merge_approval`          |

## Preference keys

Three keys in `.agents/preferences.yaml` and `~/.agents/preferences.yaml` set this skill's defaults: `merge.approval` (step 6), `merge.strategy`, and `merge.deletion_strategy` (step 4). Each value resolves from the CLI flag, then the project file, then the user file, then the built-in default (`ask`, `squash`, `remote`). `derive-session-context` resolves the files and reports `merge_approval`, `merge_strategy`, and `merge_deletion_strategy`; it fails on a value outside the accepted set, naming the file, the key, and the accepted values, which stops the run at step 1. [Preferences](../_data/preferences.md#mergeapproval) lists the accepted values.

## Process

### 1. Get session context

Invoke `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs` via Bash. The bundle emits the session-context manifest JSON to stdout; extract `ticket_ref`, `branch_name`, `default_branch`, `scm`, `ticket_id`, `ticket_dir`, `pr_url`, `merge_approval`, `merge_strategy`, and `merge_deletion_strategy` from it.

### 2. Resolve the PR

Resolve the PR to merge per [PR source resolution](../_data/pr-source-resolution.md#runtime-resolution-path-add-change-record-review-pr-merge-pr): An explicit `--pr {n}` overrides; otherwise a stored `pr_url` from session context is the default; otherwise discover the PR for the current branch. Persist the resolved URL via `--set-pr-url`, and invalidate (`--clear-pr-url`) and re-resolve a stored URL that does not yield the expected PR.

Read the PR's metadata for the steps below, dispatching on `scm`:

- **`"github"`**:

  ```bash
  gh pr view {pr} --json number,title,body,labels,headRefName,headRefOid,baseRefName,isCrossRepository,mergeStateStatus,url
  ```

- **`"bitbucket"`**: Issue an `action: "get"` call per [Bitbucket pull-request access](../_data/bitbucket-pr-access.md), then map its fields onto the same names that the steps below use: `description` to `body`, `source.branch.name` to `headRefName`, `source.commit.hash` to `headRefOid`, `destination.branch.name` to `baseRefName`, `links.html.href` to `url`, and an empty array to `labels`. `isCrossRepository` is true when `source.repository.full_name` names a repository other than the PR's own. Bitbucket does not report a counterpart to `mergeStateStatus`, so leave it unset.
- **Unknown or missing**: Ask the user which platform to use, matching step 7's behavior.

If this step cannot resolve or discover a PR, stop with: "No open PR found for branch `{branch_name}`. Create one with `{skill:create-pr}` first."

Capture `title` (PR title), `body` (PR body), `labels` (label objects), `number`, `headRefName` (head branch), `headRefOid` (head commit), `baseRefName` (base branch), `isCrossRepository`, and `mergeStateStatus` from the response. The steps below use them.

Then fetch the PR's base branch and head, so that step 3 reads the PR's own commits whichever branch is checked out. `{remote}` is the remote that `default_branch` names (`origin` in `origin/main`):

```bash
git fetch {remote} {baseRefName} {headRefName}
```

For a GitHub PR whose `isCrossRepository` is true, fetch `pull/{number}/head` in place of `{headRefName}`. A Bitbucket fork's head cannot be fetched from `{remote}`, so fetch the base branch alone. A failed fetch does not stop the merge: Step 3 reports a head commit that it cannot read, and resolves without the commits.

### 3. Resolve the merge

`describe-change.mjs` resolves the effective record, the merge-commit title, and the body in one run, by the rules in [Where the record is read](../_data/change-record.md#where-the-record-is-read). This step runs it and resolves nothing by itself.

Write the PR body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-pr{number}-{timestamp}.md`. On GitHub, write it from the platform, so that the file contains the body byte for byte:

```bash
gh pr view {pr} --json body --jq '.body' > "{body_file}"
```

On Bitbucket, write the `description` from step 2 to the file verbatim.

Then run the helper, opening with the assignment and the guard:

```bash
body_path="{absolute path from the write step}"
[ -s "$body_path" ] || { echo "Body file missing or empty: $body_path" >&2; exit 1; }
node {harness_home_dir}/scripts/describe-change.mjs resolve-merge \
  --base "{remote}/{baseRefName}" \
  --head "{headRefOid}" \
  --pr-number "{number}" \
  --pr-title "{title}" \
  --pr-body-file "$body_path" \
  [--pr-label "{label_1}" --pr-label "{label_2}" ...] \
  [--ticket-ref "{ticket_ref}"] \
  [--override-scope "{scope}"] [--override-type "{type}"] [--override-breaking | --no-override-breaking] \
  [--override-title "{title}"]
```

The guard keeps a failed read out of the merge. The redirect above truncates the file before `gh` writes, so a failed read leaves it empty, and an empty body does not contain a `## What` or a `change-record` block: The helper would resolve the effective record from the labels alone, step 5 would dispatch the drafter, and the offer below would propose adding a block to a body that was never read. If the guard refuses, stop.

Pass each PR label from step 2 as a separate `--pr-label` flag. Pass `--ticket-ref` only when `ticket_ref` from session context is non-null and `headRefName` is `branch_name`, since a PR merged from another branch's checkout belongs to another ticket; the helper uses that reference only when the PR title contains none. Pass this skill's `--scope`, `--type`, `--breaking`, and `--no-breaking` as `--override-scope`, `--override-type`, `--override-breaking`, and `--no-override-breaking`, omitting each one that was not given.

If this step's first run exits non-zero, or the helper is not found, stop with its message. Do not compose a title or body without it. Step 8's re-read stops the same way, since the failure there does not come from any answer, and ends the reply with the [refusal summary](#13-report-the-outcome).

A re-run driven by a decision or an answer at step 6's gate does not stop the skill, and neither does a refused `amend-entry`. Report the helper's message and return to the decision or the question that produced the value: The refusal is in the value, and the resolution already in hand is still good. A type spelled with `!` is that case, which step 6 maps rather than passes through.

The helper prints one JSON object. Read it from the command's output, with python3 (or jq) when a parser helps:

- `effective_record`: the effective `title`, `scope`, `type`, `breaking`, `ticket_ref`, and `pr_number`.
- `effective_sources`: the source that supplied each field of `effective_record` apart from `pr_number`, such as `block`, `commits`, `labels`, `pr_title`, or `flags`.
- `merge_title`: the rendered merge-commit title, which includes the breaking marker.
- `body`: the PR's `## What` section, without the `change-record` block and without the `Closes` line.
- `merge_block`: the `change-record` block that the merge body contains below the lede, rendered from the PR block's change entries, or `null` when the PR block records none.
- `entry_count`: the number of change entries that `merge_block` records, `0` when it is `null`.
- `sources`: what the block, the commits, the labels, and the PR title each name, whether or not the resolution used them, each `null` if it was not read.
- `defects`: each condition that the author must settle before approval. A defect naming an `entry` is a change entry's, identified by its 0-based index, and settled by amending that entry; any other is `effective_record`'s, settled by an override.
- `notices`: what the gate shows beside the proposal.

[`resolve-merge`](../_data/title-templates.md#resolve-merge) states every field.

The overrides passed to this run are the merge's **override set**. Each later run of this step, for a choice at the gate or for step 8's re-read, passes the whole set with that run's addition, and the same `--head`.

**When the first run's `notices` contains `absent-block`, offer to add the block, if this checkout can draft it.** The pull request does not contain a change record, so the merge would not publish any change entries. `{skill:add-change-record}` drafts the entries from `{default_branch}...HEAD`, and refuses when HEAD is not the pull request's head commit. Read the local head before offering:

```bash
git rev-parse HEAD
```

When it is not `headRefOid`, do not make the offer: This checkout describes other commits, and the merge of a pull request from another branch's checkout is a case that this skill supports. Carry the notice to the gate at step 6 and name the checkout there as the reason for not drafting a block here.

When it is `headRefOid`, ask once, naming that consequence and saying that the offer runs `{skill:summarize-change}` to draft the entries:

```
PR #{number} does not contain a change record, so the merge would not publish any change entries. Draft the entries and add the block? This runs `{skill:summarize-change}`. 👍🏼👎🏼
```

On yes, invoke `{skill:add-change-record}` with `--pr {number}`. Then write a fresh body file from the platform as this step does and run the helper again, with the same override set and the same `--head`. A failure there stops the skill as the first run does, since the failure does not come from any answer.

On no, and when `{skill:add-change-record}` stopped for any of its own reasons, continue with the report that the first run produced. The gate at step 6 then reports the notice.

### 4. Resolve strategy and deletion strategy

```
resolveStrategy(cliOverride):          return cliOverride ?? merge_strategy
resolveDeletionStrategy(cliOverride):  return cliOverride ?? merge_deletion_strategy
```

`--delete both|remote|none` map directly to the same string values.

Refuse here when `scm` is `"bitbucket"` and the resolved deletion strategy is `both`, before step 6 asks for anything. Stop with:

<!-- include: ../_partials/bitbucket-delete-both-refusal.md / -->

### 5. Compose merge-commit body

The report's `body` is the merge-commit **lede** candidate. The published body is that lede followed by the report's `merge_block`, which the last part of this step composes.

A lede is **thin** if it is empty or contains fewer than 30 characters of non-whitespace content. The 30-character threshold is a default heuristic; proceed with a shorter lede if it is clearly intentional and self-contained (e.g., "Cosmetic only.", "Reverts #418.").

If the lede is thin, compose fresh content through the drafter that `summarize-change` dispatches, rather than writing it here. The drafter contains the lede doctrine.

Resolve the tier by looking up the report's `effective_record.type` in [work-types.json](../_data/work-types.json).

If `defects` contains an entry defect, settle every entry defect here as step 6 does, since an amended entry can change the effective record. Then, if `defects` shows that the effective record does not declare a type (`missing-type`, or an `undeclared-type` that does not name an `entry`), decide the type here as step 6 does rather than composing against a guess, then re-run step 3 with that type added to the override set and resolve the tier from the new report.

Dispatch the `{subagent:entry-drafter}` subagent via the {tool:Task} tool with this block:

```dispatch
type: {resolved type}
tier: {resolved tier}
ticket-source: {ticket URL or reference}
```

The block contains scalars only, and only these keys. Do not compose any prose into it: The drafter gathers every fact itself, and a sentence written here introduces this session's weighting into the draft. Read its `## Report` for any source that it could not access.

The lede is the drafter's `## Lede` section. The merge publishes the entries themselves in `merge_block`, so nothing here renders them.

**Compose the published body**: the lede, a blank line, and the report's `merge_block` verbatim.

```
{lede}

{merge_block}
```

Append `merge_block` to whichever lede is used, the drafted one included, since it comes from the PR's block rather than from the body. A report whose `merge_block` is `null` publishes the lede alone, without a blank line after it.

Do not audit the draft here: The user reads the published body at the approval gate in step 6, before anything is published.

<!-- include: ../_partials/nested-list-indent.md / -->

### 6. Approval gate

Settle every item in `defects` before showing the proposal. Settle the entry defects first, in entry order: Amending an entry can change the effective record, and with it the record's own defects. Decide each type and each marker by the test below and the type's `breakingPolicy`, never by asking which to choose: This session has the diff, the sources, and the test, and the gate's title shows the result before the merge.

**An entry defect** (one that names an `entry`) is settled by amending that entry in the PR body, because an override changes only the effective record, and the merge block would still publish the entry as it stands. Decide each amendment: For an `undeclared-type`, the type that the test below assigns to the entry's own text; for a `policy-violation`, the same test's type, with the marker kept when that type's `breakingPolicy` permits it and dropped otherwise. The amendments rewrite the PR body, which is remote shared state, so ask once to authorize all of them: Quote each entry's `text` from `sources.block.entries`, name its defect, and state the decided type or marker with its reason in one line. A no is a redirect, not a request for a menu: Take the type or marker that the developer names in place of the decided one.

On approval, re-read the PR body into a fresh scratch file as step 3 writes one, named `gh-body-pr{number}-amend-{timestamp}.md`: from the platform on GitHub, and on Bitbucket from a fresh read of the description through step 2's platform dispatch. Because the approval is human-paced, the copy that step 3 read can be older than the PR, and writing it back would discard an edit made while the ask was pending. Then amend each entry in that file, opening each call with the assignment and the guard. Pass `--type` when the amendment changes the type, and `--breaking` or `--no-breaking` when it changes the marker:

```bash
body_path="{absolute path from the re-read}"
[ -s "$body_path" ] || { echo "Body file missing or empty: $body_path" >&2; exit 1; }
node {harness_home_dir}/scripts/describe-change.mjs amend-entry \
  --body-file "$body_path" \
  --entry "{entry}" \
  [--type "{type}"] [--breaking | --no-breaking]
```

The helper rewrites the file in place and refuses an amendment that would leave the entry defective. [`amend-entry`](../_data/title-templates.md#amend-entry) states its refusals. Then write the amended body to the PR:

- **`"github"`**: Write it in a call that opens with the same assignment and runs the public-reference check in place of the guard:

  ```bash
  body_path="{absolute path from the re-read}"
  node {harness_home_dir}/scripts/check-public-references.mjs --body-file "$body_path" >/dev/null || exit 1
  gh pr edit {number} --body-file "$body_path"
  ```

- **`"bitbucket"`**: [Bitbucket pull-request access](../_data/bitbucket-pr-access.md) does not document a description-write action. Stop, showing the amended `change-record` block from the body file and saying that the author pastes it over the description's block in the Bitbucket UI, then runs the merge again.

Then re-run step 3 with the same override set and the same `--head`. Its fresh read of the body confirms that the PR contains the amendment.

**A defect of the effective record** is settled by an override, which changes nothing outside this run, so decide it without an ask and state the decision in one line with its reason:

- **`missing-type` or `undeclared-type`**: Add `--override-type` with the type that the test below assigns to the diff.
- **`policy-violation`**: Add `--override-type` with the test's type when it differs from the record's, and `--no-override-breaking` when that type's `breakingPolicy` forbids the marker.

The work-type descriptions are the entries of [`work-types.json`](../_data/work-types.json). Decide each type by applying this test to the change, whether the diff or an entry's own text, not by how many sources name the type:

<!-- include: ../../_partials/work-type-choice.md / -->

Apply the test to the diff whether or not `defects` contains an item. Commits, labels, and a PR title that agree can agree on one wrong type, which does not raise a defect, and the merge title would then publish that type. When the test's type differs from the effective record's, add `--override-type` with the test's type to the override set and state the decision in one line with its reason; when they agree, report nothing, here or at the gate.

A type that the developer named, through `--type` or in an answer at the gate, stands: Never replace it with the test's type, here or in a record defect above: The gate shows the type so that the developer can correct it, and replacing the correction leaves the developer unable to merge under it. When the test disagrees with it, state the disagreement in one line at the gate and change nothing.

Take a type spelled with the marker, whether decided here or named by the developer, as the pair that the flags imply: `feat!` is `--override-type feat` with `--override-breaking`, and for an entry, `--type feat` with `--breaking`. The helper refuses a type spelled with `!`, so it would refuse such a type passed through unchanged, and the defect would stay unsettled.

When asking option-style questions, follow [option format](#option-format).

Re-run step 3 after each amendment and each override, with every override added to the override set, until `defects` is empty. Never offer the merge while `defects` contains an item. If an override or an amendment moves the effective record to another tier and step 5 drafted the body, re-run step 5's drafting against the new tier.

**Decide whether to ask.** The gate asks unless every one of these holds, in which case the run merges without asking:

- `merge_approval` is `auto`, and `--confirm` was not passed.
- `scm` is `"github"`. Bitbucket does not report merge state, so the gate fails closed there.
- The report's `notices` is empty.
- The run did not decide anything of its own: It did not amend an entry in this step, did not add an override in this step on its own decision, and step 5 did not dispatch the drafter. An override passed as a flag and an answer that the developer gave are not the run's decisions, and a work-type test that agrees with the record adds nothing.
- `effective_record.breaking` is false.
- `mergeStateStatus` is `CLEAN` or `HAS_HOOKS`. Any other value, or a missing one, means that a check is pending or failing, or that the state is unknown.

When the gate asks because one of these failed, do not add a line saying which: The notice, the decision, the `!` in the title, or the merge state already appears in the report.

When `effective_record.ticket_ref` is a Jira key, one that matches `^[A-Z][A-Z0-9_]+-[1-9][0-9]*$` and that the [platform resolution cascade](../_data/ticket-source-resolution.md#platform-resolution-cascade) does not resolve to Linear, the merge also transitions that ticket at step 11. A Linear issue identifier has the same shape, so the pattern alone does not identify a Jira key. Read the status that the transition uses before rendering:

```bash
node {harness_home_dir}/scripts/manage-jira-ticket.mjs done-status
```

It prints `{"doneStatus": ...}`. When it fails, write `its done status` wherever `{doneStatus}` appears below; step 11 still runs the transition.

Render the proposed merge to the user:

```
Proposed merge for PR #{pr_number}:

  Title:    ▶︎ {merge_title} ◀︎
  Strategy: {strategy}
  Delete:   {deletion_strategy}
  Ticket:   transition {key} to {doneStatus}

  ▼ Body
  {published body}
  ▲

{notices}

{confirmation}
```

Render the `Ticket:` line only for a Jira key; for any other `ticket_ref`, and for a null one, omit it.

`{published body}` is step 5's composed whole, the lede and its `change-record` block together. The triangle delimiters wrap the title and body, the parts that will actually be published, and a squash merge writes them to a protected default branch where they cannot be amended.

**Between the closing `▲` and `{confirmation}`, report only what is wrong.** A line belongs there only when it names a condition that blocks or complicates the merge: a notice, a failing or pending check, or a defect in the published body, such as a typo that the merge commit would publish verbatim. The user reads silence as a clean merge, so never report an absence: Do not write a line for an empty `defects` or `notices`, a mergeable state, passing checks, or sources that agree. An empty `{notices}` renders nothing, and a clean run shows the proposal followed directly by `{confirmation}`. Do not write a line that restates a value that the triangles already show, such as the scope, type, or breaking marker in the title.

Render each notice there as one line. When a line says where a field came from, name the source that `effective_sources` gives for that field:

- **`absent-block`**: The PR does not contain a `change-record` block, so the merge does not publish any change entries, and the effective record comes from the sources that `effective_sources` names field by field.
- **`malformed-block`**: Because the PR's `change-record` block cannot be read (its `defect`), the labels and the commits resolved the effective record.
- **`commits-unavailable`**: The commits were not read (its `reason`). When the block does not record any entries, the effective record comes from the labels alone.
- **`pr-title-divergence`**: The PR title's prefix differs from the proposal on the fields that the notice's `fields` lists. Name the prefix's values for those fields, read from `sources.pr_title`.
- **`pr-title-unparsed`**: The PR title did not parse. The title comes from the source that `effective_sources.title` names.
- **`malformed-entries`**: Because the block's entry list cannot be read (its `defect`), the block does not record any entries, and the labels and the commits resolved the base record. Its title and overrides still stand.
- **`stale-entries`**: The block's entries were derived at the commit that the notice's `entries_commit` names, `null` when the block records none, and not at the head that its `head_commit` names. Commits pushed since then may not be described by the entries, whose record still stands.

**A `stale-entries` notice is reported and nothing is re-derived.**

A `pr-title-divergence` notice names values that the user can merge under instead, and the title is theirs to replace. If the user answers the gate with such values or a new title rather than a clear approval or decline, add them to the override set (a scope as `--override-scope`, `*` to merge without a scope, a type as `--override-type`, a marker as `--override-breaking` or `--no-override-breaking`, and a title as `--override-title`), re-run step 3, settle any new defect, and render this gate again.

Render `{confirmation}` so that the ask itself names every destructive side effect and every write to a ticket that the approval authorizes. The permission auto-classifier grants only what the ask text names, so a branch deletion shown only in the `Delete:` line above is not authorized; the ask must name it too. When the proposal contains the `Ticket:` line, append the transition to the line below as its last clause: `Merge PR #{pr_number} and transition {key} to {doneStatus}? 👍🏼👎🏼` for `none`, and `Merge PR #{pr_number}, delete the remote branch {headRefName}, and transition {key} to {doneStatus}? 👍🏼👎🏼` for `remote`, with `the local and remote branch` for `both`:

- `none` → `Merge PR #{pr_number}? 👍🏼👎🏼`
- `remote` → `Merge PR #{pr_number} and delete the remote branch {headRefName}? 👍🏼👎🏼`
- `both` → `Merge PR #{pr_number} and delete the local and remote branch {headRefName}? 👍🏼👎🏼`

When the run merges without asking, render the authorization line in place of the ask, naming the same side effects, and continue to step 7. The transition is not a reason to ask. When the proposal contains the `Ticket:` line, append the transition in the same way, such as `Merging PR #{pr_number}, deleting the remote branch {headRefName}, and transitioning {key} to {doneStatus} without confirmation, as merge.approval: auto authorizes.` for `remote`:

- `none` → `Merging PR #{pr_number} without confirmation, as merge.approval: auto authorizes.`
- `remote` → `Merging PR #{pr_number} and deleting the remote branch {headRefName} without confirmation, as merge.approval: auto authorizes.`
- `both` → `Merging PR #{pr_number} and deleting the local and remote branch {headRefName} without confirmation, as merge.approval: auto authorizes.`

Under a `stale-entries` notice, open the ask with `The change record is stale. ` so that the approval names what it accepts: `The change record is stale. Merge PR #{pr_number}? 👍🏼👎🏼`. Under an `absent-block` notice, open it with `The pull request does not contain a change record. ` in the same way.

If the user declines, stop without making an API call or writing an artifact. If they approve, continue.

<!-- include: ../_partials/action-items.md / -->

### 7. Detect platform and select delegate

Read `scm` from session context:

- `"github"` → delegate to `{skill:merge-gh-pr}`
- `"bitbucket"` → delegate to `{skill?:merge-bb-pr}`
- Unknown or missing → ask the user which platform to use

### 8. Re-read the PR and re-confirm a changed title or body

This step exists because a published merge-commit title and body cannot be amended on a protected default branch under a squash merge. The approval gate is human-paced, so an edit made to the PR while it is pending would otherwise be discarded and the merge would publish the pre-gate text irrecoverably. Do not fold this read back into step 2: A single pre-gate read leaves that window open.

Re-read the PR's `title` and `description` (or `body` on GitHub) using step 2's platform dispatch, then re-run step 3 over them: a fresh body file, the new title, the `headRefOid` read in step 2, and the override set as settled at the approval gate. Then compare the two values that the merge publishes:

- **Title**: Compare the new `merge_title` with the approved one.
- **Lede**: Compare the new report's `body` with the `body` of the report behind the body that the user most recently approved. If it changed, re-run step 5 over it in full, the thin-lede fallback included, so that a description that has since gained a real `## What` is picked up. Advance the baseline with each approval, as for the title; if it stayed at the pre-gate report, every pass would re-run the fallback and the loop would never converge.
- **Merge block**: Compare the new report's `merge_block` with the approved report's, as strings. If it changed and the lede did not, recompose the published body from the approved lede and the new `merge_block`, without dispatching the drafter, since the lede is unaffected.

If neither the lede nor the merge block changed, keep the approved body.

If the new report contains a defect, return to step 6 and settle it before comparing.

The lede comparison keys on the report's `body` rather than on the composed lede because step 5's thin-lede fallback composes fresh prose, which does not reproduce word for word from one run to the next. Comparing composed output would report a change on every pass, and the loop below would never reach a fixed point. The helper's extraction is deterministic, so it has one. Keying on the `## What` section rather than on the whole description also means an edit confined to another section raises nothing, which is correct: Nothing outside `## What` appears in the merge commit.

The merge block takes a comparison of its own because `body` excludes the `change-record` block: An edit confined to that block leaves `body` identical while changing what the merge publishes, and `merge_title` catches only the subset of such edits that move the record ranked from the entries. Because `merge_block` is rendered by the helper rather than drafted, comparing it has the fixed point that the lede comparison needs `body` to supply.

The window that this step closes is an edit to the PR's title or description. New commits pushed to the branch are not in scope: The re-run reads the commits up to the head commit read in step 2, and a generated body is not recomposed on account of later commits. The delegate's own branch-sync check reports local and remote divergence.

When step 6 merged without asking, the approved values are the ones that it rendered: its `merge_title`, the report's `body` and `merge_block`, and the published body. A change then shows the gate, and the rest of the run proceeds as if `merge_approval` were `ask`.

If every re-read value matches the approved one, continue to step 9 without saying anything. If any differs, re-render step 6's gate with the new values and ask again, and repeat this step after each approval until the values stop changing. Merging the newest version silently would publish text that the user never approved, which is the same defect from the other direction. If the user declines, stop without merging or writing an artifact, exactly as step 6 does.

### 9. Check the published body

The merge commit is the record from which release-kit reads the change entries, and it rejects a whole block on any defect, so read the approved body back before publishing it. Write the published body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-pr{pr_number}-check-{timestamp}.md`, then run the helper with the approved report's `entry_count`, opening with the assignment and the guard:

```bash
body_path="{absolute path from the write step}"
[ -s "$body_path" ] || { echo "Body file missing or empty: $body_path" >&2; exit 1; }
node {harness_home_dir}/scripts/describe-change.mjs check-merge-body \
  --body-file "$body_path" \
  --entry-count "{entry_count}"
```

The helper refuses a body whose block is malformed, or whose entry count differs from `--entry-count`. A count of `0` requires the body not to contain a block. [`check-merge-body`](../_data/title-templates.md#check-merge-body) states the rules.

If it exits non-zero, stop, and end the reply with the [refusal summary](#13-report-the-outcome), with its message as the reason. Nothing is merged.

### 10. Call delegate

Pass the following inputs to the selected delegate per the delegate interface:

| Input               | Value                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `pr_number`         | Resolved PR number                                                                                    |
| `title`             | Rendered `merge_title` as step 8 last resolved and the user approved                                  |
| `body`              | Published body as step 8 last resolved and the user approved                                          |
| `strategy`          | Resolved strategy from step 4                                                                         |
| `deletion_strategy` | Resolved value from step 4 (`both` \| `remote` \| `none`)                                             |
| `ticket_dir`        | `ticket_dir` from session context, or the directory that {skill:save-artifact} states when it is null |

The orchestrator never passes a title that `defects` blocks, or a `prompt` sentinel, to the delegate: All values are concrete by this point.

If the delegate stopped or failed, stop: Its reply ends with its own summary. Otherwise continue.

### 11. Transition the Jira ticket

This step runs only when step 10 continued, which it does only when the delegate reported a merge: A refusal, a failure, or a merge that the delegate could not confirm stops the run at step 10. Skip this step silently when `effective_record.ticket_ref` from the last run of step 3 is null or is not a Jira key, as step 6 tests it. Take the key from that field rather than from session context, for the reason that step 14 states. Otherwise run the transition without a post:

```bash
node {harness_home_dir}/scripts/manage-jira-ticket.mjs close --key {key}
```

It checks `acli`'s active site, reads the ticket's status, and transitions the ticket to the repository's `integrations.jira.done_status` only while the status category is not `done`. Read its JSON and compose one line for step 13:

- **`transitioned` is `made`**: `Jira {key}: ✅ Transitioned to {doneStatus}`, with `{doneStatus}` as step 6 rendered it. The result reports the status before the transition, not the one after it.
- **`transitioned` is `skipped`**: `Jira {key}: ⏩ Already {status.name}`.
- **A non-zero exit**, including the refusal of a site mismatch, or an `acli` that is unavailable: Make the same status check and transition through the Jira client that {skill?:update-jira-ticket} names. When that also fails, or no client remains, the line is `Jira {key}: ❌ Not transitioned: {reason}`, with the helper's stderr or the client's error as the reason.

Never retry the transition, and never run `acli jira auth switch`, because the active site is shared by every session on the machine. A failed transition does not stop the run: The merge has already happened, and step 13 reports both.

### 12. Record the change in the usability report

A ticket that triage filed for a usability change names its **report subjects** in its `## Context`, one `Usability report:` line per subject, as {skill?:triage-spike-findings} "Usability report records" states. Record the merge in each report file that the merged ticket names, so that the report's pages show each subject as fixed and name the pull request and the files that fixed it. Like step 11, this step runs only when step 10 continued.

Take the ticket from `effective_record.ticket_ref` from the last run of step 3, for the reason that step 14 states, and skip this step silently when it is null. Otherwise read the ticket's body through the platform fetch in [ticket source resolution](../_data/ticket-source-resolution.md#platform-specific-fetch), on GitHub `gh issue view {N} --json body,comments`, of which the step reads the body. When the read fails, the line is `Usability report: ❌ Not recorded: {reason}`. Skip the rest of the step silently when the body does not contain a `Usability report:` line.

For each report file that the lines name, in the order of its first line, expand its `~/` to an absolute path. When the file does not exist on this machine, its line is `Usability report {file}: ❌ Not recorded: the file does not exist`. Otherwise:

1. Write `{ticket_dir}/development-report-records.json`, with `{ticket_dir}` as step 10 resolves it, as a JSON array of one `solution` record per subject of the file, at stage `developed`:
   - `text`: one sentence of what the merge changed for the subject, from the lede of the body that step 10 published, in the style of a grouping's title: an imperative, with UI labels quoted, never a noun phrase.
   - `pullRequest`: `#{pr_number}` on GitHub, which the report's page links into the repository, or the PR's `url` from step 2 otherwise.
   - `files`: the paths that `git diff --name-only {remote}/{baseRefName}...{headRefOid}` prints, over the refs that step 2 fetched. When the command fails, such as for a Bitbucket fork whose head step 2 does not fetch, omit `files`, and add `, without files` to the file's line.
2. Append the records:

   ```bash
   node {harness_home_dir}/skills/assess-usability/assess-usability.mjs record {report file} --records {ticket_dir}/development-report-records.json
   ```

   `record` skips each record that the report already contains; [the usability helper reference](../_data/usability/helper.md#stages-and-records) states how a record sets a subject's status.

3. Render `report.html` and `client-report.html` in the report file's directory, replacing the earlier ones, with the two `render` commands of {skill?:assess-usability} step 6. When the `usability-findings` artifact in the report's ticket directory, the parent of the report file's directory, names a URL on its `Page URL:` line and the Artifact tool is loaded, republish `report.html` to it; never publish the client report.

Compose one line per report file for step 13: `Usability report {file}: ✅ {appended} appended, {skipped} skipped` when `appended` is above 0, `Usability report {file}: ⏩ Already recorded` otherwise, and `Usability report {file}: ❌ Not recorded: {message}` on a result whose `ok` is false, with `{file}` written `~/`-relative. Never retry a failed command. A failure does not stop the run: The merge has already happened, and step 13 reports it.

### 13. Report the outcome

Report nothing beyond the delegate's completion report and the lines of steps 11 and 12, and invoke nothing but step 14's offer to close the parent. The completion report ends with the delegate's outcome summary, a rule followed by a heading that states the outcome. Print the summary verbatim, with the lines of steps 11 and 12, when there are any, directly below it in that order; together they are the last element of the reply, or sit directly above step 14's action-items block when the turn has an ask. The summary's heading states the merge whatever those lines report. Do not write any sentence of your own before it that restates the outcome: The heading states it, and the bottom of the reply is the part that the terminal shows first.

Every stop after the merge is approved, at step 6's gate or by `merge_approval: auto`, ends the reply the same way. When the delegate did not produce the summary, because the run stopped at step 8 or step 9, end the reply with the refusal summary:

```
---

## ❌ Not merged

PR: {url}
Reason: {reason}
```

`{url}` is the PR's URL from step 2. Keep the lines single-spaced: When the reason spans several lines, drop its blank lines.

A decline at step 6's gate, or at the gate that step 8 re-renders, is the developer's own choice, and keeps the form that those steps state. The merge flow does not record a lede decision or offer to record one; a capture is the author's own request, made whenever they choose.

### 14. Offer to close the parent

A parent ticket stays open when its last child closes, so offer to close it when this merge closed that child, or to file the child that its remaining work needs. Skip this step silently when `scm` is not `"github"`, since the check reads GitHub's sub-issues, or when `effective_record.ticket_ref` from step 3 is null or is not a GitHub `#{N}` reference. Take the ticket from that field rather than from session context: It names the ticket that the merge commit closes, and session context names the current branch's ticket, which is another one when `--pr` merges another branch's PR. Otherwise read the merged ticket's parent:

```bash
node {harness_home_dir}/skills/groom-backlog/groom-backlog.mjs parent-status --ticket {N}
```

The command writes nothing. The parent can be in another repository, so name it by the result's `parent.ref` and act on it by `parent.url`, never by its number. `{parent_ref}`, `{parent_title}`, `{parent_url}`, and `{child_ref}` below are the result's `parent.ref`, `parent.title`, `parent.url`, and `parent.childRef`. Act on the result:

- **`ok: false`**: Report its `message` in one line and offer nothing.
- **`offer` is false**: Say nothing. The ticket does not have a parent, the parent is closed, another child is open, or the merge left the ticket open.
- **`offer` is true and `parent.uncheckedCriteria` is empty**: Ask in the closing [action-items block](../_data/action-items.md): "Close parent {parent_ref} ({parent_title}), whose children are all closed? 👍🏼👎🏼". Closing a ticket is remote shared state, so close nothing without a clear yes. On a clear yes, close it with a comment that names the last child by `{child_ref}` and the PR by `{pr}`: `#{pr_number}`, from `effective_record.pr_number`, when `{parent_ref}` starts with `#`, and the PR's `url` from step 2 otherwise, so that the link resolves from the parent's repository:

  ```bash
  gh issue close {parent_url} --reason completed --comment "Every child is closed; {child_ref} closed last, merged in {pr}."
  ```

- **`offer` is true and `parent.uncheckedCriteria` is not empty**: Do not offer to close the parent. Each criterion is work that none of its children covers, which is a missing child per "Recording relationships" in the ticketing preferences. Ask in the closing action-items block: "File a child of {parent_ref} ({parent_title}) for the work that none of its children covers? 👍🏼👎🏼", and list each criterion beneath the question. Creating a ticket is remote shared state, so file nothing without a clear yes. On a clear yes, invoke {skill:create-ticket} with `--parent {parent_url}`, composing one child whose acceptance criteria are the listed criteria.

## Important

- The orchestrator owns every decision that it presents (PR resolution, strategy and deletion strategy, body composition, the approval gate), and `describe-change.mjs` owns the resolution of the effective record, the merge title, and the body. Delegates own only execution (platform API calls + state validation).
- Local state is intentionally untouched after the merge. The delegate deletes the branch on the remote per the resolved decision; the local working copy and current branch are not modified. In the default `remote` mode, `merge-gh-pr`'s bundled helper deletes the remote branch once the PR is merged; `both` mode passes `--delete-branch` to `gh pr merge`, which is incompatible with worktree-based workflows: `gh pr merge --delete-branch` fails when the base branch is checked out in another worktree. On Bitbucket, `both` does not have any counterpart and `merge-bb-pr` refuses it, naming `--delete remote` as the alternative.
- Never bypass branch protections. The orchestrator does not expose `--admin`; users who need that capability run `gh pr merge --admin` directly.
- Never list automated checks (formatting, linting, typechecking, unit tests) in the merge body. They run automatically in CI.

<!-- include: ../_partials/gh-body-file.md / -->

<!-- include: ../_partials/option-format.md / -->
