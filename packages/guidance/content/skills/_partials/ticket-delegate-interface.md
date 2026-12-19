## Delegate interface

`create-ticket` makes every decision, and a platform delegate makes the platform's calls. `create-ticket` invokes the delegate of the resolved platform once, right after it resolves the platform, and each later step performs one of the delegate's four parts by name. A delegate never decides a ticket's content, title, work type, or relationships, and never saves an artifact.

Each part returns its results to `create-ticket`, which reports them in its completion output. Where a delegate says to report something, such as a skipped parent or a skipped link, it returns the item with its reason in the part's results. A body crosses the interface as composed text, and the delegate writes it to the scratch file that its platform call reads.

**Constraints.** Read by `create-ticket` before the relationship confirmation of its step 4 and the label resolution of its step 5. The part does not take any inputs.

| Result           | Description                                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `relationships`  | Which of parent, blocked-by, and blocking the platform expresses                                                                                                        |
| `applies_labels` | Whether the create part applies `labels`; when it does not, `create-ticket` does not resolve them                                                                       |
| `rules`          | Each platform rule that changes a relationship decision before the confirmation, such as a parent that the platform rejects, with the skip that `create-ticket` reports |

**Create.** Creates the ticket.

| Input               | Description                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| `ticket_title`      | The rendered title, as literal text                                                              |
| `body`              | The ticket body that `create-ticket`'s step 2 wrote                                              |
| `labels`            | The labels resolved from scope and type; empty when the platform does not apply labels           |
| `caller_labels`     | The labels given through `--label`; possibly empty                                               |
| `work_type`         | The work type decided in `create-ticket`'s step 2                                                |
| `umbrella`          | Whether the caller passed `--umbrella`                                                           |
| `parent`            | The parent that step 4 decided, or none; read by a platform that must set the parent at creation |
| `target_repo`       | The canonical `OWNER/REPO` of a target repository, or none                                       |
| `ticket_ref_prefix` | `project.ticket_ref_prefix`, or the target's                                                     |
| `ticket_base_url`   | `ticket_base_url` from the session-context manifest, or none                                     |

| Result             | Description                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `ticket_id`        | The new ticket's ID, in the form that `branch_ticket_id` takes                                       |
| `url`              | The new ticket's URL; absent when neither the client nor `ticket_base_url` yields one                |
| `labels_skipped`   | Each label that was not applied, with its reason                                                     |
| `parent_skipped`   | The parent, when it was not applied, with its reason                                                 |
| `parent_applied`   | Whether creation set the parent, so that the relate part does not set it again                       |
| `fallback`         | Set, with its warning, when nothing was created; `create-ticket` then takes its no-remote fallback   |
| `completion_lines` | The platform's own completion lines, in order, which `create-ticket` prints verbatim; possibly empty |

**Relate.** Applies the relationships after the ticket exists.

| Input             | Description                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `ticket_id`       | The create part's `ticket_id`                                                                        |
| `parent`          | The decided parent, or none; none when the create part returned `parent_applied` or `parent_skipped` |
| `blocked_by`      | The decided blocked-by references, or none                                                           |
| `blocking`        | The decided blocking references, or none                                                             |
| `target_repo`     | As for the create part                                                                               |
| `ticket_base_url` | As for the create part                                                                               |

| Result    | Description                                    |
| --------- | ---------------------------------------------- |
| `applied` | Each relationship applied, with its target     |
| `skipped` | Each relationship not applied, with its reason |

**Comment.** Attaches the plan comment.

| Input         | Description                                                            |
| ------------- | ---------------------------------------------------------------------- |
| `ticket_id`   | The create part's `ticket_id`                                          |
| `body`        | The comment, which `create-ticket` composes in its plan comment format |
| `target_repo` | As for the create part                                                 |

| Result    | Description                                                    |
| --------- | -------------------------------------------------------------- |
| `posted`  | Whether the comment was posted                                 |
| `skipped` | The reason, when it was not, such as a client without comments |
