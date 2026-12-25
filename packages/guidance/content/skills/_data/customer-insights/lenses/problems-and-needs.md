---
lens: Problems and needs
label: Problems and needs
prefix: PN
---

# Problems and needs lens

This lens reads what customers report, try to do, and ask for when they write to support, per feature area of the run's list. It is the lens that informs a decision about what to fix and what to build. Its counts are of conversations: Read the population of the [support domain](../domains/support.md) before claiming anything about customers.

For a coded export, each entry reads the themes of one kind in the source's theme file. [The coding guide](../coding.md#theme-kinds) defines the kinds. When the theme file's customer conversations are fewer than the sample threshold, state each theme's count and share without ranking the themes or the feature areas: A lead of a few conversations on such a base does not show an order.

## PN01: Problems per feature area

**Look for:** The themes of the kind `problem`, per feature area: the share of the customer conversations that report each one, a feature area that accounts for most of the reported problems, and a problem that the customers' own words show to block their work.

**Ask a source:** Per feature area, the conversations in the window in which a customer reports that something failed or blocked them, grouped by problem; what the source counts as a conversation and how it grouped them.

**Counts:** conversations

**Domains:** support

## PN02: Tasks per feature area

**Look for:** The themes of the kind `task`, per feature area: what customers were trying to do when they wrote, and a task that draws many conversations although nothing failed, which shows that the product does not make it evident how to do it.

**Ask a source:** Per feature area, the conversations in the window in which a customer asks how to do something, grouped by task; what the source counts as a conversation and how it grouped them.

**Counts:** conversations

**Domains:** support

## PN03: Requests per feature area

**Look for:** The themes of the kind `request`, per feature area: the changes that customers ask for, and a request that a large share of the customer conversations makes.

**Ask a source:** Per feature area, the conversations in the window in which a customer asks for a change to the product or its price, grouped by request; what the source counts as a conversation and how it grouped them.

**Counts:** conversations

**Domains:** support

## PN04: Themes outside the listed feature areas

**Look for:** The themes that do not concern any feature area of the run's list, such as a request for a feature that does not exist, and whether together they show an area that the list lacks.

**Ask a source:** The conversations in the window that concern none of the listed feature areas, grouped by what the customer reports or asks for.

**Counts:** conversations

**Domains:** support
