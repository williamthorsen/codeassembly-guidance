# Linear tickets

Linear's fetch, blocker read, and write, per the interface that [ticket source resolution](ticket-source-resolution.md#platform-documents) states.

## Fetch

For a purely numeric `ticket_id`, the identifier is `integrations.linear.team`, a hyphen, and the number (`ABC-357`). Fetch a `ticket_id` that contains a prefix as it is, without comparing its prefix with `integrations.linear.team`: Identifiers are unique within a Linear workspace, and several repositories may share a team.

Read a Linear issue through the Linear MCP server. Tool names vary by machine alias, so identify the tools by their parameters; when the harness lists them as deferred, search for a Linear issue tool to load them.

- **The issue**: A tool that takes an issue identifier (`ABC-123`) and returns the issue, such as `get_issue`. Request `title`, `description` (the body), `labels`, `updatedAt`, and `url`. Its `team` field contains the team's name, not its key, so do not compare it with `integrations.linear.team`.
- **The comments**: A tool that lists the comments of an issue by its identifier, such as `list_comments` with `issueId`. Order by `createdAt`, request the next page while `hasNextPage` is true, and sort the comments oldest first, because the tool does not state the direction of its order.

When the tools are not connected, present the identifier and ask the user for the ticket content. A caller with a sound default source may substitute it for that prompt, as [When auto-resolve fails](ticket-source-resolution.md#when-auto-resolve-fails) allows.

The issue's `url` (`https://linear.app/{workspace}/issue/{identifier}/{slug}`) is the URL to persist, so a Linear project does not need a base URL.

## Open blockers

Request the issue's `relations` field, in the same field selection as the fetch's fields when both come from one call: On `get_issue`, a nonempty `fields` selection overrides the include options, so `includeRelations: true` beside it returns no relations. Each entry of `relations.blockedBy` names a blocker by its identifier (`id`) and `title`, without its status, so request each blocker's `statusType` field with a second request. A blocker is open while its `statusType` is neither `completed` nor `canceled`. Name it by its identifier and title.

## Write

Linear does not offer an automated write. Apply the fallback that [platform-specific write](ticket-source-resolution.md#platform-specific-write) states for a platform without one.
