# Ticket ID extraction (Jira-style)

This is the canonical contract for extracting a Jira-style ticket ID from a branch name or commit message subject. The `derive-session-context` bundled TypeScript helper implements it for branch names, and the `get-ticket-id` skill calls that helper's `ticket-id` subcommand rather than implementing it again. The skill's commit-message extraction applies the same pattern with `grep`.

## Contract

- **Pattern (case-insensitive):** `[A-Za-z]{2,}-[0-9]+`. Two or more letters, a hyphen, one or more digits. Single-letter prefixes (`a-1`, `x-99`) are not valid ticket IDs.
- **Position:** Matched anywhere in the input. The first match wins.
- **Output normalization:** The captured ID is uppercased before being returned (`mac-130` → `MAC-130`).
- **Suffix tolerance:** Trailing `.N` (sub-ticket) and `-description` segments are accepted in input but are not part of the canonical ID. The greedy `[0-9]+` boundary stops at any non-digit (`.`, `-letter`, `/`, `_`, end-of-string), so these suffixes are naturally truncated; post-match stripping is not required.

## Behavior table

The following inputs are the test oracle for both implementations.

| Input                       | Output         |
| --------------------------- | -------------- |
| `MAC-130`                   | `MAC-130`      |
| `mac-130`                   | `MAC-130`      |
| `wt/compPlaN-795`           | `COMPPLAN-795` |
| `wthorsen/MAC-130`          | `MAC-130`      |
| `wt/jira-123.1-some-suffix` | `JIRA-123`     |
| `jira-123-1`                | `JIRA-123`     |
| `MAC-147-some-description`  | `MAC-147`      |
| `feat-2`                    | `FEAT-2`       |
| `feat/foo-2`                | `FOO-2`        |
| `PR-123`                    | `PR-123`       |
| `main`                      | _(empty)_      |

Two of these cases are surprising in isolation but follow directly from the contract:

- `feat-2 → FEAT-2`: `feat` is a valid two-or-more-letter prefix, so `feat-2` matches the Jira-style shape. Branch slugs that happen to start with a kebab-case word followed by a digit will be picked up as ticket IDs.
- `feat/foo-2 → FOO-2`: Because the match is unanchored, `foo-2` later in the string matches even though `feat/` does not.

This is intentional: Case-insensitive unanchored matching is the price of supporting `wt/mac-130` and `wthorsen/MAC-130` uniformly. Callers that want stricter shapes should not rely on this contract; use the bare-numeric fallback (described below) instead.

## Pull-request identifier

`PR-<n>` (e.g. `PR-123`) matches the pattern like any other two-letter prefix, so it extracts to `PR-123`. This is a sanctioned identity for a pull request that does not have a backing ticket, giving it a branch name and an artifact directory. Downstream URL derivation treats a `PR-<n>` id as a non-ticket: `derive-session-context` does not build a ticket URL for it, even when a ticket base URL is configured (see `resolveTicketUrls` in `compose-manifest.ts`).

## Bare-numeric fallback

When a branch name does not contain a Jira-style ID, `extract-ticket-id.ts` in `packages/guidance/src/derive-session-context/` falls back to a **bare numeric prefix** anchored at the start of the name. The anchor keeps digits embedded in slugs (`feat/foo-2`) from matching. The preferences format the number:

- When `integrations.linear` is the one integration that the repository's `.agents/preferences.yaml` enables, and `project.ticket_ref_prefix` is unset, empty, or `#`: `{team}-{number}`, the Linear identifier, from `integrations.linear.team`.
- When `project.ticket_ref_prefix` is a project key, such as `MAC-`: `{prefix}{number}`.
- Otherwise: the bare number. A `#` prefix appears only in `ticket_ref`, because it is a GitHub display convention and never part of an ID or a path.
