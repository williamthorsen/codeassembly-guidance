---
name: create-jira-ticket
description: Create a Jira work item using the delegate interface from create-ticket
user-invocable: false
delegate:
  slot: ticket-creation
  platform: jira
---

# Create Jira ticket

Internal delegate that creates a work item on Jira. Invoked by `create-ticket` once its platform resolves to Jira; this skill does not decide the ticket's content, title, work type, or relationships.

<!-- include: ../_partials/ticket-delegate-interface.md / -->

## Constraints

Jira expresses parent, blocked-by, and blocking. It does not apply labels: `--label` is not applied, so return `caller_labels` as `labels_skipped`.

Read whether a candidate blocker has children, for step 4, through the Jira read tool that [Jira's fetch](../_data/ticket-platform-jira.md#fetch) ranks: It has children when its `subtasks` field is not empty, or when a search for `parent = {key}` returns a work item.

Two rules change a relationship decision before the confirmation:

On Jira, an `--umbrella` ticket does not take a parent that `create-ticket`'s step 4 infers: An umbrella is an epic by default, and Jira rejects a level-0 work item or another epic as an epic's parent, which would fail the creation itself. Report the inferred parent skipped in the completion output. A parent given through `--parent` is passed through, because the caller may name a higher-level item, such as an initiative.

On Jira, a parent decides the child's issue type, because Jira places a child exactly one level below its parent: Under a level-0 parent, such as a `Task`, the child is created as a subtask, at the type that `integrations.jira.subtask_issue_type` sets (`Subtask` by default). This applies to an inferred parent and a passed one alike. A parent at a level that cannot take the child, such as a subtask, is skipped and reported, and the ticket is created without it. [Create](#create) states how each client applies this.

## Create

### Resolve the target

```bash
node {harness_home_dir}/scripts/manage-jira-ticket.mjs resolve-target --work-type {type} {umbrella_flag}
```

`{type}` is `work_type`, and `{umbrella_flag}` is `--umbrella` when `umbrella` is true, and empty otherwise. The helper reads `integrations.jira` and `project.ticket_ref_prefix` from the repository's `.agents/preferences.yaml`, never from the global file, and prints `{"projectKey": "...", "issueType": "..."}`. Use both values as printed: Never infer a key from the repository name or from a ticket reference seen elsewhere in the session, and never choose an issue type from the ticket's content, because a project need not define `Story` or `Bug`.

When the preferences do not name a project, the helper prints `{"fallback": "no-project-key", "warning": "..."}` instead. Return `fallback` with that warning.

### Create the work item

Identify the client per {skill:update-jira-ticket}, which ranks the three client shapes and states the description format that each one takes. If it identifies none, return `fallback`, naming the absent client in the warning.

<!-- include: ../_partials/jira-task-list-flattening.md / -->

**A parent on a connected tool.** When `parent` is set, read its `issuetype.hierarchyLevel` before creating, through the Jira read tool that [Jira's fetch](../_data/ticket-platform-jira.md#fetch) ranks, asked for the `issuetype` field. Pass it to `resolve-target` as `--parent-level {level}`, which then also prints `parentAllowed`, and create with the `issueType` that it prints. When it prints `parentAllowed: false`, or the read fails, report the parent skipped. When the type is a subtask, pass the parent in the creation call, because a subtask cannot exist without one; a tool that does not take a parent at creation cannot create the child, so report the parent skipped and create at the type that `resolve-target` prints without `--parent-level`.

- **`contentFormat` tool** (e.g. `createJiraIssue`): `projectKey`, `issueTypeName`, `summary` (`ticket_title`), and `body` as a top-level `description` with `contentFormat: "markdown"`. Take any further required argument from the tool's own schema, which a connected server may extend.
- **HTML tool** (e.g. `create_jira_issue`): The same target and summary, with the body as `description_html`, rendered to the allowlist and passed through that skill's pre-flight checker before the call.
- **`acli`**: Write `body` as Markdown to a scratch file per [gh body file](#gh-body-file), naming it `jira-body-{timestamp}.md`, and run the helper once:

  ```bash
  node {harness_home_dir}/scripts/manage-jira-ticket.mjs create --summary "{ticket_title}" --body-file {absolute body path} --work-type {type} {parent_flag} {umbrella_flag}
  ```

  `{parent_flag}` is `--parent {parent}` when `parent` is set, and empty otherwise; `{umbrella_flag}` is as for `resolve-target`. Pass the body path as the literal absolute path, unquoted, without a shell variable or a guard: The helper refuses a missing or empty file before it calls `acli`.

  When `ticket.base_url` is set, in the repository's preferences or the global file, the helper first compares `acli`'s active site with the base URL's host, because `acli` creates on whichever site it is signed in to. It then converts the body to ADF, reads a parent's hierarchy level with `acli jira workitem view`, and runs `acli jira workitem create` exactly once. It prints `{"issueType": "Task", "key": "ABC-123", "rawOutput": "...", "parentSkipped": false, "activeSite": "..."}`, in which `issueType` is the type with which the work item was created and `activeSite` is null when `ticket.base_url` is unset. `parentSkipped: true` means that Jira rejected the parent reference, or that the parent's level could not be read or cannot take the work item, and the work item was created without it; report the parent skipped, with the reason that stderr states. Report a child created at the subtask type as a subtask.

  On a non-zero exit, read what it printed:
  - `{"fallback": "no-project-key"}`: As under [Resolve the target](#resolve-the-target), and `acli` was not called.
  - `{"fallback": "wrong-site"}` or `{"fallback": "site-unreadable"}`: `acli` is signed in to another site, or its site could not be read, and nothing was created. Create through the next client that {skill:update-jira-ticket} ranks, including a client that the machine adds. When none remains, return `fallback` with the helper's warning, which names both sites and the `acli jira auth switch` command. Never run that command, because the active site is shared by every session on the machine.
  - `"key": null`: The create call ran, and stderr says why the key is missing. Read the key from `rawOutput` when it contains one, and otherwise check Jira for the work item. Never run `create` again: A second call creates a second work item.
  - Nothing: An argument or the body file was rejected before any `acli` call, as stderr states. Fix it and run the helper again.

Return `parent_applied` as true when the creation call set the parent: through `acli` unless it printed `parentSkipped: true`, and for a subtask on a connected tool.

### Record the identifiers

`ticket_id` is the returned key verbatim (e.g. `ABC-123`). The key already includes its project prefix, so the `ticket_ref_prefix` reconstruction performed by `create-gh-ticket` does not apply here.

`url` is the URL returned by the client. If the client returns none, join `ticket_base_url` to the key. If neither yields one, the work item still exists: Return it by key without a URL, and `create-ticket` skips the branch association.

### Record the repo

Once a client has returned a key, whichever client created the work item, record the repository that the work item concerns, so that `thor-jira issue list` shows and filters it:

```bash
node {harness_home_dir}/scripts/manage-jira-ticket.mjs record-repo --key {ticket_id}
```

The helper runs `thor-jira repo set` once without naming a repo, so that `thor-jira` resolves the working directory's repo by the rule that `thor-jira repo set --help` states, and prints JSON naming the repo that `thor-jira` recorded (`repo`, null when its output does not name one), the reason that it skipped the record (`skipped`), or the error from `thor-jira` (`error`, with a non-zero exit). Report the result in the completion output. Run it once and never again: Its result, a failure included, does not change the work item or stop the run. Skip it when returning `fallback` and whenever a key was not returned.

Return the result as one of these `completion_lines`:

```
Repo recorded: {repo}                      <- when `record-repo` recorded the repo and `repo` is not null
Repo recorded                              <- when `record-repo` recorded the repo and `repo` is null
Repo record skipped: {reason}              <- when `record-repo` skipped the record
Repo record failed: {error}                <- when `thor-jira` failed
```

## Relate

**Parent.** On a connected tool the parent is set here, after the work item exists, through the update tool's `fields`, which takes it as an object rather than a bare key: `"parent": { "key": "{parent}" }`. A reference rejected by Jira then fails only the relationship, as `create-ticket`'s step 7 intends. Report the parent skipped when the update tool does not expose a parent field. A subtask is the exception: Its parent is set in the creation call, per [Create](#create).

`acli` is the exception, and the only one: `acli jira workitem edit` does not have a `--parent` flag, so the [Create](#create) helper sets the parent in the creation call, after checking the reference.

**blocked-by and blocking.** Both are Jira links, and the client that creates them is ranked as [Create](#create) ranks the creation clients: a connected issue-link tool when one is available, `acli` next, a reported skip only when neither is. The link client need not be the one that created the work item, because a link call does not include a description and the creation client's format contract does not apply to it.

Through a connected tool, use the link type named `Blocks`, falling back to a type whose outward description reads `blocks` when the site does not define a type of that name; `getIssueLinkTypes` lists them. Place the blocker in `inwardIssue` and the blocked work item in `outwardIssue`, the mapping stated by the tool's own argument documentation and confirmed by a live call.

The two clients take opposite argument orders for the same relationship: `acli --out` names the blocker, whereas a connected tool's `inwardIssue` does. A link type's inward and outward descriptions describe how Jira stores the link, and only `acli`'s argument names follow that orientation, so take each client's mapping from its own documentation and the descriptions only to select the type.

After a create through `acli`, the work item is on the active site; link through `acli` without a further check. After a create through another client, first compare the active site with `ticket_base_url` when it is set, and report each link skipped with the helper's stderr line when it exits non-zero:

```bash
node {harness_home_dir}/scripts/manage-jira-ticket.mjs check-site --target {ticket_base_url}
```

Then:

```bash
acli jira workitem link create --out "{blocked}" --in "{blocker}" --type Blocks --yes
```

`--in` names the blocker, although the confirmation that `acli` prints names the `--out` side as the blocker. The two relationships differ only in which side the new key occupies: blocked-by puts the referenced key in `--in`, and blocking puts the new key there.

If the available clients do not offer a link surface, report each link as skipped, naming the client.

## Comment

Comment through the client that created the work item, in the format assigned to that client by {skill:update-jira-ticket}: a connected tool's own comment surface, or `acli` reading the comment as ADF from a scratch file. Flatten task lists for a connected tool as [Create the work item](#create-the-work-item) states. When the client does not offer a comment surface, return the comment skipped.

The scratch file follows [gh body file](#gh-body-file), whose rules are about the path rather than the platform: `acli` reads a file the same way `gh` does, and a path passed between Bash invocations resolves to nothing either way.

```bash
adf_path="{absolute path from the write step}"
[ -s "$adf_path" ] || { echo "Comment file missing or empty: $adf_path" >&2; exit 1; }
acli jira workitem comment create --key "{ticket_id}" --body-file "$adf_path"
```

<!-- include: ../_partials/gh-body-file.md / -->
