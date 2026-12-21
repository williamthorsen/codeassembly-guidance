---
name: get-ticket-id
description: Extract ticket ID from branch name, commit message, or current context
user-invocable: false
---

# Get ticket ID

Extract a Jira-style ticket ID from the current context.

## Arguments

- _(none)_: Extract from current context (branch name, then commit message)
- `from-branch` or `from-branch:<name>`: Extract from branch name (current if unspecified)
- `from-commit` or `from-commit:<ref>`: Extract from commit message (HEAD if unspecified)

## Pattern

Matches the canonical Jira-style ticket ID shape: case-insensitive, two-or-more letters, hyphen, digits; uppercased on output. Examples: `ABC-123`, `PT-1234`, `mac-130 → MAC-130`. Trailing `.N` sub-ticket and `-description` suffixes are tolerated in input but not part of the ID. See [`_data/ticket-id-extraction.md`](../_data/ticket-id-extraction.md) for the full contract and behavior table; it is the single source of truth shared with the `derive-session-context` TypeScript implementation.

Note: Kebab-case words followed by a digit (e.g., `feat-2`, `foo-2`) are matched and uppercased per the contract; branch slugs that incidentally contain such patterns will produce non-empty ticket IDs (`FEAT-2`, `FOO-2`). See the contract for the rationale.

Note: `PR-<n>` (e.g., `PR-123`) is a sanctioned identifier for a pull request without a backing ticket. It matches the pattern like any two-letter prefix, so it resolves to `PR-123` and supplies a branch name and artifact directory. The session-context deriver treats it as a non-ticket and does not build a ticket URL for it.

## Implementation

### From branch name

The session-context deriver extracts a ticket ID from a branch name. Its `ticket-id` subcommand prints `{"ticket_id": "...", "ticket_ref": "..."}` for `--branch`, or for the current branch, with both null when the branch name does not encode a ticket. It reads the preferences alone and never writes a branch manifest, so it is safe for a branch other than the session's:

```bash
node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs ticket-id --branch "{branch_name}"
```

Omit `--branch` for the current branch. Read `ticket_id` from the output.

In branch names, `_` and `/` are interchangeable separators (see `branch-format.md`). The Jira-style match is case-insensitive and unanchored, so it extracts the ID regardless of which separator is used or whether an author/scope prefix appears (e.g., `wt/COMPPLAN-795`, `wthorsen/MAC-130`, `feat/COMPPLAN-795-add-foo`). The result is uppercased before being returned.

When the branch name does not contain a Jira-style ID, the deriver falls back to a **bare issue number** anchored to the start of the branch name, and formats it per the [bare-numeric fallback](../_data/ticket-id-extraction.md#bare-numeric-fallback):

| Branch         | Preferences                                     | `ticket_id` |
| -------------- | ----------------------------------------------- | ----------- |
| `152`          | `ticket_ref_prefix: '#'`                        | `152`       |
| `147/feat/foo` | `ticket_ref_prefix: MAC-`                       | `MAC-147`   |
| `42`           | none                                            | `42`        |
| `357`          | Linear the only enabled integration, team `ABC` | `ABC-357`   |

### From commit message

```bash
commit="${1:-HEAD}"
git log -1 --pretty=format:'%s' "$commit" | grep -oiE '[A-Z]{2,}-[0-9]+' | head -1 | tr '[:lower:]' '[:upper:]'
```

### From current context (default)

| Branch ticket | Commit ticket | Action                                      |
| ------------- | ------------- | ------------------------------------------- |
| Found         | Same          | Return ticket ID                            |
| Found         | Different     | Use branch ticket; ask developer to confirm |
| Found         | None          | Return branch ticket ID                     |
| None          | Found         | Return commit ticket ID                     |
| None          | None          | Error: No ticket ID found                   |
