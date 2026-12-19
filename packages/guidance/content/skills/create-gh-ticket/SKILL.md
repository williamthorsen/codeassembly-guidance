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

## Create

Append `caller_labels` to `labels`; they add to the resolved scope and type labels and never replace them. `gh issue create` fails on a label that the repository does not have, so the caller of `--label` checks that each label exists before invoking `create-ticket`.

Render one `--label "{label_name}"` flag per label in the combined list, and write them into the create call below as literal text. Because a shell variable does not survive the Bash invocation that assigns it, a call that reads one from an earlier call does not apply any labels at all.

Write the body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-issue-{timestamp}.md`, since the issue does not have a number until this step returns one; do not inline the body into the shell command. Include `--label` flags if the combined list contains any labels:

```bash
body_path="{absolute path from the write step}"
node {harness_home_dir}/scripts/check-public-references.mjs --title "{ticket_title}" --body-file "$body_path" {repo_flag} >/dev/null || exit 1
gh issue create --title "{ticket_title}" --body-file "$body_path" {label_flags} {repo_flag}
```

`{repo_flag}` is `--repo {target_repo}` when `target_repo` is set, and empty otherwise; [Relate](#relate) and [Comment](#comment) pass it to `gh` the same way.

`gh issue create` prints the issue URL. Read it from the command's output; the issue number is its final path segment. Never capture either into a shell variable. When the call fails, return `fallback` with its error as the warning.

Construct the ticket ID from `ticket_ref_prefix` and `number`:

- If `ticket_ref_prefix` is `#`: `ticket_id` = `{number}`; the `#` is display-only and is added only when `create-ticket` forms `ticket_ref`, e.g. `123` → `#123`
- If `ticket_ref_prefix` is any other value (e.g., `ABC-`): `ticket_id` = `{ticket_ref_prefix}{number}` (e.g., `ABC-` + `123` → `ABC-123`)
- If `ticket_ref_prefix` is empty: `ticket_id` = `{number}` (e.g., `123`)

Creation never sets the parent, and this part does not return any completion lines.

## Relate

`{number}`, here and in [Comment](#comment), is the issue number: `ticket_id` without its `ticket_ref_prefix`.

One call applies every relationship decided:

```bash
gh issue edit {number} --parent "{parent}" --add-blocked-by "{blocked_by}" --add-blocking "{blocking}" {repo_flag}
```

Omit the flag for any relationship that the inputs do not name. Each takes issue numbers or URLs, comma-separated for the two that accept several.

These flags are native to `gh` 2.94 and later. They are not the REST dependencies endpoint, which takes an issue's database `id` rather than its number; using that endpoint is the mistake that this note exists to prevent.

## Comment

Write the comment body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-issue{number}-{timestamp}.md`; do not inline the comment into the shell command:

```bash
body_path="{absolute path from the write step}"
node {harness_home_dir}/scripts/check-public-references.mjs --body-file "$body_path" {repo_flag} >/dev/null || exit 1
gh issue comment {number} --body-file "$body_path" {repo_flag}
```

<!-- include: ../_partials/gh-body-file.md / -->
