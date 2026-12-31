# Jira tickets

Jira's fetch, blocker read, and write, per the interface that [ticket source resolution](ticket-source-resolution.md#platform-documents) states.

## Fetch

The identifier is the issue key (`MAC-42`).

Access Jira Cloud through Atlassian's TWG CLI, `twg`, falling back to a connected Jira read tool. Reading ranks the clients as [Write](#write) does: `twg` reaches every site that its token reaches without any state that other sessions share, and it reports success and failure in one JSON envelope, so neither path gains from another order. Detect the CLI with `command -v twg`.

**Preferred: `twg`.** Before the first `twg` call, check that its token reaches the ticket's host, taken from the ticket URL, or from `ticket_base_url` when the ticket URL is not known:

```
node {harness_home_dir}/scripts/manage-jira-ticket.mjs check-site --target {ticket URL or ticket_base_url}
```

The helper prints `{"activeSite": ..., "targetSite": ..., "match": ...}` and exits non-zero unless the token reaches the site. On a refusal, read the ticket through another client below. When neither URL is known, skip the check and leave out `--site`, so that `twg` uses its default site.

Pass every call the site and the output flags after its subcommand, and treat a non-zero exit, or `"ok": false` in the output, as a failed read. Read the ticket:

```
twg jira workitem get {key} --fields summary,description,status,issuetype,parent,updated,issuelinks --site {host} -o json --output-summary none
```

The fields are under `.data[0]`, without a `.fields` level. The description is Atlassian Document Format (ADF), because TWG does not have a Markdown view: Read the text from its nodes. Read the comments, oldest first, with a second call, and treat its failure as the first one's:

```
twg jira workitem comment query --issue-id {key} --first 100 --site {host} -o json --output-summary none
```

Each entry of `.data` has `body` as ADF, `created`, and `id`. While `.pageInfo.hasNextPage` is true, read the next page with `--after {.pageInfo.nextCursor}`.

When the source is a Jira URL rather than a key, the key is its `PROJECT-NUMBER` segment, which is the final segment of a `/browse/` URL. First-time setup is `twg setup`, which records TWG's terms consent and signs in through a browser; the developer runs it in a terminal.

**Fallback: A connected Jira read tool.** Because tool names vary by server and by machine alias, identify the tool by its parameters:

- **Takes an issue URL**: Pass the ticket URL. Prefer this shape when both are connected, since it does not need site resolution.
- **Takes an issue key and a cloud ID**: Resolve the cloud ID first, from the same server's tool listing accessible Atlassian sites. It is the `id` of the site whose URL matches the ticket URL's host, or of the sole site listed when the ticket URL is not known. If neither settles it, ask the user which site hosts the ticket. Resolve it once and reuse it for the rest of the session.

A tool of either shape that takes a field list is asked for the `comment` field with the issue; one that returns every field does not need it.

**A client that the machine adds.** {skill?:update-jira-ticket} lists any Jira client that this machine adds to the cascade, with the sites that it can access and its rank. Read through it as its entry states.

**Last resort.** When no client can read the ticket and `check-site` refused, report the refusal rather than a missing ticket: Repeat the helper's stderr line, which names the step that fixes it, such as `twg login --site {site}`, for the developer to run in a terminal. When no client is available, present the Jira key and ask the user for the ticket content. When `ticket.base_url` is configured, the ticket URL is reconstructed from the base and `ticket_id` (per [auto-resolve](ticket-source-resolution.md#auto-resolve) step 4d), so it does not have to be supplied or re-pasted. A caller with a sound default source may substitute it for that prompt, as [When auto-resolve fails](ticket-source-resolution.md#when-auto-resolve-fails) allows.

The stored URL applies throughout: A Jira ticket URL resolved once is reused on later sessions, and it is invalidated like any other stored URL when it does not yield the expected ticket (see [Stored ticket URL](ticket-source-resolution.md#stored-ticket-url)). A site refusal does not invalidate the stored URL, because it does not show that the ticket is missing.

## Open blockers

Read the links through the Jira clients that [Fetch](#fetch) ranks, after the same site check: the `issuelinks` field of `twg jira workitem get`, or a connected read tool asked for the `issuelinks` field. TWG flattens only the work item's own fields, so each link keeps the REST shape below. A blocker is a link whose `type.name` is `Blocks`, or whose `type.inward` reads `is blocked by`, and that has an `inwardIssue`. It is open while `inwardIssue.fields.status.statusCategory.key` is not `done`. Name it by its key and `fields.summary`.

## Write

Update through {skill?:update-jira-ticket}, which states the tool-shape branch and bundles the pre-flight checker that its HTML surface needs.

<!-- include: ../_partials/jira-task-list-flattening.md / -->

A write replaces the whole description, which the client renders from the Markdown that it is given, so a partial revision re-renders the sections that it leaves alone; report it as a re-rendering of the whole description rather than an edit confined to the revised section.
