---
name: create-gh-ticket
description: Create a GitHub issue using the delegate interface from create-ticket
user-invocable: false
delegate:
  slot: ticket-creation
  platform: github
---

# Create GitHub ticket

Internal delegate that creates an issue on GitHub. Invoked by `create-ticket` once its platform resolves to GitHub; this skill does not decide the ticket's content, title, labels, or relationships.

<!-- include: ../_partials/ticket-delegate-interface.md / -->

## Constraints

GitHub expresses parent, blocked-by, and blocking, and applies labels. It does not have any rule that changes a relationship decision.

Read whether a candidate blocker has children, for step 4, with `gh issue view {number} --json subIssuesSummary {repo_flag}`: It has children when `total` is above 0.

## Create

Append `caller_labels` to `labels`; they add to the resolved scope and type labels and never replace them. `gh issue create` fails on a label that the repository does not have, so the caller of `--label` checks that each label exists before invoking `create-ticket`.

Write the body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-issue-{timestamp}.md`, since the issue does not have a number until this step returns one. Then run the helper:

```bash
node {harness_home_dir}/skills/create-gh-ticket/create-gh-ticket.mjs create --title "{ticket_title}" --body-file {absolute body path} --ref-prefix "{ticket_ref_prefix}" {label_flags} {repo_flag}
```

`{label_flags}` is one `--label "{label_name}"` flag per label in the combined list, written as literal text, and empty when the list is. `{repo_flag}` is `--repo {target_repo}` when `target_repo` is set, and empty otherwise; [Relate](#relate) and [Comment](#comment) pass it the same way. Pass the body path as the literal absolute path, unquoted, without a shell variable or a guard: The helper refuses a missing or empty file, and it runs the public-reference check on the title and the body itself, so this part does not run `check-public-references.mjs`. The helper's `--help` states every flag, output, and exit code.

The helper runs `gh issue create` exactly once and does not create any label. It prints `{"ticketId": "123", "number": 123, "url": "...", "labelsSkipped": []}`. Return `ticketId` as `ticket_id`, `url`, and `labelsSkipped` as `labels_skipped`. Creation never sets the parent, and this part does not return any completion lines.

On a non-zero exit, read what it printed:

- `{"refused": [...]}`: The title or the body references a repository that is not public, and nothing was created. Describe each repository that stderr names without naming it, its tickets, or its project, then run the helper again.
- `{"fallback": ...}`: Nothing was created, as when the repository lacks one of the labels. Return `fallback` with the helper's `warning`.
- `"number": null`: `gh issue create` ran and did not print the issue's URL. Read the URL from `rawOutput` when it contains one, and otherwise look for the issue on GitHub. Never run `create` again: A second call creates a second issue.
- Nothing: An argument or the body file was rejected before any `gh` call, as stderr states. Fix it and run the helper again.

## Relate

When the inputs name at least one relationship, one call applies every relationship decided:

```bash
node {harness_home_dir}/skills/create-gh-ticket/create-gh-ticket.mjs relate --ticket-id {ticket_id} --ref-prefix "{ticket_ref_prefix}" --parent "{parent}" --blocked-by "{blocked_by}" --blocking "{blocking}" {repo_flag}
```

Omit the flag for any relationship that the inputs do not name. Each takes issue numbers or URLs, comma-separated for the two that accept several.

The helper prints `{"applied": [{"relationship": "blocked-by", "target": "#7"}], "skipped": [...]}`, in which each skipped entry has a `reason`. Return both lists. It exits non-zero only when an argument was rejected before any `gh` call, as stderr states; fix it and run the helper again.

## Comment

Write the comment body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-issue{number}-{timestamp}.md`, where `{number}` is the `number` that the create part printed. Then run the helper, passing the path as in [Create](#create):

```bash
node {harness_home_dir}/skills/create-gh-ticket/create-gh-ticket.mjs comment --ticket-id {ticket_id} --ref-prefix "{ticket_ref_prefix}" --body-file {absolute body path} {repo_flag}
```

The helper prints `{"posted": true}`, or `{"posted": false, "skipped": "..."}` with the reason. Return `posted` and `skipped`. On a non-zero exit, read what it printed, as in [Create](#create): `{"refused": [...]}` means that nothing was posted, and nothing means a rejected argument or body file.

<!-- include: ../_partials/gh-body-file.md / -->
