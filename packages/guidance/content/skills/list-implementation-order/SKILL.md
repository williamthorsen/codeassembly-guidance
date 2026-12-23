---
name: list-implementation-order
description: List the tickets created or discussed in the conversation in the recommended implementation order, as a flat list for a narrow column with each dependency stated. Invoke only when the developer asks.
disable-model-invocation: true
---

# List implementation order

Print the open tickets that the conversation created or discussed and that have work of their own, in the order in which you recommend implementing them. You collect the tickets, and the [implementation-order list](#implementation-order-list) section judges their order and renders them.

Never invoke this skill on your own initiative, and never suggest it.

## Process

1. **Collect the tickets.** List every ticket that the conversation created, discussed, or mentioned; the list's first step decides their order. Give a ticket outside GitHub its key, its title, and, when the conversation establishes it, the repository in which the ticket is implemented. For an umbrella, name its children as well: The list leaves the umbrella out.

   When the conversation does not contain any ticket, say so in one line and stop.

2. **Collect the dependencies that a tracker records and the helper cannot read.** The helper reads GitHub's native blockers. Add an `--edge` for each dependency recorded on another tracker, such as a Jira link, and a `--jira` for each ticket that is a Jira work item. Leave every other dependency to the list's judgment, which passes it as a judged edge whether or not anyone stated it.

3. **Print the list** per [implementation-order list](#implementation-order-list). When it proposes blockers, its ask is this turn's only ask, and the list prints after the answer. When the helper exits non-zero, stop after reporting its stderr.

<!-- include: ../_partials/implementation-order-list.md / -->
