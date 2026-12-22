---
name: create-linear-ticket
description: Create a Linear issue using the delegate interface from create-ticket
user-invocable: false
delegate:
  slot: ticket-creation
  platform: linear
---

# Create Linear ticket

Internal delegate that creates an issue on Linear. Invoked by `create-ticket` once its platform resolves to Linear; this skill does not decide the ticket's content, title, labels, or relationships.

<!-- include: ../_partials/ticket-delegate-interface.md / -->

## Linear tools

Every call below goes through the Linear MCP server, in the team that `integrations.linear.team` sets in the repository's `.agents/preferences.yaml`, the key that [Linear's fetch](../_data/ticket-platform-linear.md#fetch) reads. Identify the tools by their parameters, as that fetch does: The tool that creates an issue when called without an issue identifier, such as `save_issue`, also changes an issue when called with one.

## Constraints

Linear expresses parent, blocked-by, and blocking, and applies labels. It does not have any rule that changes a relationship decision.

Read whether a candidate blocker has children, for step 4, through the Linear MCP server, identifying its tools as [Linear's fetch](../_data/ticket-platform-linear.md#fetch) states: It has children when a tool that lists issues by their parent returns one for the candidate. When the server does not offer such a tool, report that the check did not run.

## Create

Read `integrations.linear.team`. Return `fallback`, without any call, with the warning that names the cause:

- The key is not set: `integrations.linear.team is not set; remote ticket not created.`
- The Linear MCP tools are not connected: `Linear tools are not connected; remote ticket not created.` When the harness lists them as deferred, load them first.

### Create the issue

Call the creation tool once, passing only:

- `team`: `integrations.linear.team`
- `title`: `ticket_title`
- `description`: `body` as Markdown, with literal newlines. Linear keeps task-list syntax as checkboxes, so do not flatten it.

Labels are applied after the issue exists, so that a label that Linear rejects fails only itself. When the call fails without saying whether the issue was created, check Linear for an issue with `ticket_title` in the team rather than calling again: A second call creates a second issue.

### Apply the labels

Append `caller_labels` to `labels`; they add to the resolved scope and type labels and never replace them. The label names are those that the project's label map declares, so a Linear project spells its team's labels there, and the caller of `--label` need not check them first.

For each label in the combined list, call the creation tool with the new issue's identifier as `id` and the label as `addLabels`, one call per label: A team may hold labels in a single-select group, which accepts one label per issue, and a call that carried several would fail or succeed as a whole.

After the last call, read the issue's labels: from the last response, when it contains the full label set, and otherwise once through the issue tool that [Linear's fetch](../_data/ticket-platform-linear.md#fetch) names. Return each label that is not applied in `labels_skipped`, with its reason: the error message when Linear rejected the call, or `not applied by Linear` when the label is absent from the issue's labels.

### Record the identifiers

`ticket_id` is the new issue's identifier verbatim (e.g. `ABC-123`), which the creation tool returns as `id`, beside the issue's UUID as `uuid`. The identifier already contains the team key, so the `ticket_ref_prefix` reconstruction performed by `create-gh-ticket` does not apply here.

`url` is the returned `url`. If the tool returns none, the issue still exists: Return it by identifier without a URL, and `create-ticket` skips the branch association.

Creation never sets the parent, and this part does not return any completion lines.

## Relate

Apply each relationship through the creation tool, called with `ticket_id` as `id`, and make one call per reference: `parentId` for the parent, and `blockedBy` or `blocks` naming one referenced identifier. A reference that Linear rejects then fails only its own link. Pass the references as given, without checking their form, because Linear rejects a malformed or unknown identifier itself. Do not retry a call that fails: Return the relationship as skipped, with the error.

## Comment

Comment through the tool that comments on an issue, such as `save_comment`, with `ticket_id` as `issueId` and `body` as Markdown. When the tools are not connected, return the comment skipped.
