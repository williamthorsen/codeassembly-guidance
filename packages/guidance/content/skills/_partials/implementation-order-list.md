## Implementation-order list

Print open tickets that have work of their own as a flat list for a narrow column, in the order in which you recommend implementing them. An umbrella, a ticket that has sub-issues, is left out, because its children do its work; the step names the children for them to be listed. The step that links here names the tickets, an `--external` entry for each ticket outside GitHub with a `--jira` for each one that is a Jira work item, and an `--edge` for each dependency that a tracker records and the helper cannot read, such as a Jira link. This section decides the order. A bundled helper reads the tickets, keeps your order within their blockers, and writes the fixed part of every line. You shorten the titles and notes and mark the publish gates.

1. **Judge the order.** Read each listed ticket's body and comments, fetching them with `gh issue view {N} --repo {OWNER/REPO} --json body,comments` when the session does not already hold them; judge a ticket outside GitHub from what the session holds. Add every open ticket on which a listed ticket depends, including one that the conversation only mentioned. Judge the hard dependencies that the tickets' content implies, where one ticket cannot start until another merges, whether or not anyone stated them. Among the tickets that do not depend on each other, judge a priority: first what unblocks the most work, then what the developer needs first. Never order by mention or by creation.

   Name the tickets to the helper in the recommended order. Pass each judged hard dependency as `--unrecorded-edge`, with a reason of a few words. Pass a priority reason, or a preference that is not a hard dependency, as `--reason` on the ticket that it places. The helper treats a judged dependency that the tracker already records as recorded.

2. **Run the helper.**

   ```bash
   node {harness_home_dir}/skills/implementation-order/implementation-order.mjs \
     --ticket {OWNER/REPO#N} --external "{REPOSITORY}:{KEY}={Title}" --jira {KEY} \
     --edge "{BLOCKER}>{BLOCKED}" --unrecorded-edge "{BLOCKER}>{BLOCKED}={reason}" --reason "{REF}={reason}"
   ```

   Write a GitHub ticket as `OWNER/REPO#N`, taking the repository from the ticket's URL. For a ticket outside GitHub, `{REPOSITORY}` is the repository in which the ticket is implemented, as `OWNER/NAME` when the owner is known and `NAME` otherwise; it gives the ticket that repository's prefix. Omit `{REPOSITORY}:` only when the repository is not known. Repeat each flag once per ticket, edge, or reason. Each side of an edge, and each `{REF}`, is `OWNER/REPO#N` or the key, without its repository, that an `--external` declares, and the blocked side is a listed ticket. On a non-zero exit, report the helper's stderr and do not print the list: A list that lacks a ticket misstates the order.

   The helper prints `{"tickets": [...], "omitted": [...], "cycle": [...], "proposals": [...], "legend": [...]}`. `tickets` is in list order, and it includes each open native blocker of a listed ticket that the arguments do not name. `omitted` names each ticket that the list leaves out, with its `reason`: `closed`, or `umbrella` for an open ticket that has sub-issues. `proposals` names each judged dependency that the tracker can hold and does not.

3. **Propose the blockers.** When `proposals` is not empty, ask once whether to record them as native blockers, listing each one as the blocked ticket, its blocker, and the reason. That ask is the turn's ask, in the calling skill's action-items block or its canonical block, and the list prints after the answer. Record each approved proposal with the command for its `tracker`:
   - `github`: `gh issue edit {number} --repo {repository} --add-blocked-by {blockerUrl}`
   - `jira`: `twg jira workitem link workitem --id {blockerKey} --target-id {blockedKey} --link-type-id Blocks -o json --output-summary none`, adding `--site {host}` when `ticket.base_url` is set

   Report each failure with the tool's error. Then run the helper again with the same flags, adding an `--edge` for each dependency recorded on Jira, and ignore `proposals` in its output. A declined or failed proposal stays a `🔗` note. When `proposals` is empty, skip this step.

4. **Shorten each title** to at most the ticket's `titleBudget` characters, and each note's `text` to at most its `budget`. Cut words rather than end with an ellipsis, and keep the leading verb. Leave a text that already fits as it is.

5. **Find the publish gates.** A gate follows a ticket when its change must be published before a ticket that it blocks can start, because the blocked ticket adds the published package as a dependency or raises its version. The candidates are the tickets in the ticket's `crossRepositoryBlocked`. The tracker does not record whether a blocked ticket consumes the blocking repository as a published package, so judge that for each candidate from the tickets and the conversation.

6. **Print the list** as one fenced block. For each ticket, in order:
   - Its line: `lead`, then the shortened title. The `[n]` in `lead` is the ticket's stage, and tickets with the same stage can proceed in parallel.
   - Its `blockerLine`, when that is not null.
   - Each of its `notes`: `lead`, then the shortened `text`.
   - Its gate, when step 5 found one: `gateLead`, then the package's name, then `, needed by `, then the label of each candidate that consumes the package, separated by commas: `📦 publish tank, needed by wo.1000, cs.75`. Name the package rather than the repository when the two differ. When the text after `gateLead` exceeds `gateBudget` characters, break the line after a comma and indent each continuation two spaces past `gateLead`'s indent.

   After the tickets, add each line of `legend`. When `cycle` is not empty, add a last line inside the block: `⚠️`, then the labels of the tickets in `cycle`, then `block each other`.
