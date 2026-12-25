---
version: 12
---

# Customer-insights procedure

A customer-insights assessment studies a product's customers from the data that the product and its providers already record, and reports findings that answer the research questions of its ticket. Every run follows the stages below in order, so that two runs over the same question and window are comparable, a reader can trace each figure to its source, and a person disposes of every finding before the report includes it.

A run records the version of this brief that it followed, from the frontmatter above. A change to the stages, the terms, the required-context checklist, the source domains, the finding schema, the scales, the ranking rule, or the human-review triggers raises the version.

## Terms

- **Customer**: the paying account. A team account with ten seats is one customer.
- **User**: a person who uses the product, such as one seat of a team account.
- **Conversation**: a customer conversation of a support source, as [the coding guide](coding.md#customer-conversations) defines it. One customer may have several.

A figure in an answer and a metric in a finding state what they count: `counts: customers`, `counts: users`, or `counts: conversations`; `counts: amount` for a sum of money, with its currency as an ISO 4217 code such as `CAD`; or `counts: other` with a `unit` for anything else that the source states, such as `subscriptions`, `invoices`, or `seats`. A table in an answer states one unit for all of its cells. A metric that is an amount also names whose money it is, as `of: customers` or `of: users`. A figure whose source does not state its unit or its currency keeps it unstated; the run never infers either.

## Inputs

- **Ticket**: the issue ticket that states the research. The run reads the required context from its body and its comments.
- **Required context**: the checklist below. Each item that the run uses records its value and its source.
- **Lenses**: a list of lens files, each named by its path relative to this brief, by default every lens that the library provides.
- **Sample threshold**: the count of customers or users below which a compared group is small, 30 by default. The group is the population over which a share or a rate is computed, not the members who show the behavior: A small share of a group that meets the threshold is not a small sample.
- **Deliverables**: each deliverable of the ticket that is not a finding, such as an inventory of the plans on sale, with an ID and a description. A lens entry does not ask for a deliverable's data, so a plan asks for it on purpose (stage 1).
- **Feature areas**: the product's feature areas, each with an ID, a name, and, for a database dump, the tables that record its use, which the developer confirms at stage 0.
- **Test accounts**: the markers that identify the product's own test accounts in a database dump, each a field and the values that mark an account, such as a billing coupon reserved for test accounts or a staff login alias. A marker may name a field of any class, because only the helper reads it. A dump source without markers excludes no account.

### Required-context checklist

| Item                 | Content                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `research-questions` | The questions that the research answers, and any decision that each informs                               |
| `business-model`     | The account types, the plans, and whether billing is per seat                                             |
| `window`             | The time window that the research covers                                                                  |
| `sources`            | Each source, its domain, its kind (file or relay), how it is accessed, and a relay source's message limit |
| `terms-and-consent`  | The terms and the consent that govern the data, such as a provider's agreement                            |
| `protected-fields`   | The fields that must not appear in any answer or output, such as an email                                 |
| `metric-definitions` | The definitions already in use, such as what counts as an active account                                  |

Each recorded item names its source:

- `ticket`: the ticket's body or a comment states it.
- `developer`: the developer stated it when the run asked.
- `brief`: this brief's default, such as the sample threshold.
- `open-question`: neither the ticket nor the developer settled it. The item names the source that can answer it and the question that asks it (stage 1).
- `pending`: the ticket does not state it, and the developer has not yet answered the run's question about it. Stage 0 does not end while an item is pending.

When the developer's answer and the ticket disagree, the developer's answer wins, and the run records the conflict. Both win over this brief's defaults.

The library provides six lenses:

- [Acquisition and activation](lenses/acquisition-and-activation.md)
- [Feature adoption](lenses/feature-adoption.md)
- [Retention and churn](lenses/retention-and-churn.md)
- [Monetization and pricing](lenses/monetization-and-pricing.md)
- [Segments](lenses/segments.md)
- [Problems and needs](lenses/problems-and-needs.md)

## Sources

A source is any system that records evidence about the customers. Each source has two properties, which the run records separately: its domain, which states what the source can answer, and its kind, which states how the run gets the evidence and how it checks what it reads.

### Domains

| Domain        | Records                                                              | Example                       |
| ------------- | -------------------------------------------------------------------- | ----------------------------- |
| `application` | The accounts, the users, and what they did in the product            | The product's database        |
| `billing`     | The subscriptions, the plans, the invoices, and the payments         | A billing provider            |
| `support`     | The conversations between the customers and the people who help them | A support-conversation export |

A source answers only the lens entries that name its domain (stage 0). A source that records more than one domain is listed once per domain, each with its own ID.

A domain profile, a file in `domains/` beside this brief that is named for its domain, states what a source of the domain records and does not record, the definitions that its figures depend on, and the population that its figures leave out. The run reads the profile of each source's domain before it composes a question for the source or reads its answers. A domain without a profile is routed by the lens entries alone. The library provides three profiles:

- [Application](domains/application.md)
- [Billing](domains/billing.md)
- [Support](domains/support.md)

### Kinds

The kind follows from how the run can access the source, not from what the source is: A production database is a file source when its dump is on the machine that runs the skill, and a relay source when only the developer can query it. Take the kind from the ticket, and ask the developer when the ticket does not state how the source is accessed; never assume it.

#### File

A file source is one that the run can read itself, such as a database dump or an export on the machine. Its entry in the inputs names its path and its format. The helper reads a PostgreSQL dump, plain or archive; the run sets aside a file source of any other format, does not route any entry to it, and lists it in the report's limitations.

An agent never reads a row of a dump, because a dump contains the personal data of the product's customers. The helper reads it, and the agents read only what the helper writes:

- **Profile**: per table, its row count and, per column, its type, its null rate, and its date range, without any value of a text field.
- **Classification**: each field's class, which decides how an aggregate may read it (by value, only whether it has a value, or not at all), and the user and account keys. The developer confirms it before the helper computes any aggregate.
- **Aggregate plan**: one per file source, which states each aggregate as a spec rather than as SQL: its entry, its feature area, its window, its tables, its filters, its groups, and its measures. The helper refuses a spec that breaks a rule of the classification, of the coverage, or of the feature areas before it reads the dump.
- **Computed answers**: each aggregate's figures, with the definitions, the filters, and the window that it used. The helper suppresses a group below its minimum cell size, which each answer's definitions state, and an aggregate whose every group is suppressed is declined. A suppressed group is below the sample threshold. Every aggregate excludes the accounts that the source's test-account markers match, and the users who belong to one, and each answer's definitions state how many accounts each marker excluded.

A computed answer always states its window, its definitions, its filters, and its `counts`, so a file source does not have flags or rounds: The run revises its plan and computes it again.

A support-conversation export is a file source that the run reads only as its theme file. The helper prepares a redacted sample of the export, and coders code it into themes, per [the coding guide](coding.md). The theme file states, per theme, the conversations coded with it against the customer conversations, a few checked excerpts of the customers' messages, and how far two independent coding passes agree. The stages below read the theme file and the codebook, and never a conversation.

#### Relay

A relay source is one that only the developer can query, such as a billing provider's AI agent or a production database to which only the developer has access. The run cannot read it, but it decides what to ask it and checks what it answers:

- The run writes a question plan per lens. The developer runs the plan against the source and saves the answers into the round's answer file.
- Each question asks for aggregates, never for a record of one customer or user, and names its window. The plan states once, as its terms, the fields that an answer must not contain and the request that the source state the definitions and the filters that it used.
- A relay source may limit the length of one message. The inputs record the limit in characters, or record that the source does not have one; the developer states which at stage 0. The helper renders each plan as messages within that limit: The first opens with the plan's terms, and each later one with a reminder of them.
- The run scans the saved answers for personal data before an agent reads them, and transcribes every figure and every table that they state, recording a definition, a filter, a window, or a `counts` that the source did not state as unstated.

## Stages

### 0. Reconcile the inputs

- **Input**: the ticket, the developer's answers, the profile of each database dump, and each support export.
- **Output**: the required context, each item with its value and its source, the deliverables, each relay source's message limit, the confirmed classification of each dump, the feature areas, the test-account markers with the count of accounts that each matched, the prepared conversations of each support export with their split among the coders, and the coverage.
- **Run record**: the inputs, each conflict with the side that won, each profile and classification, each count of test accounts, each preparation and its coding assignments, and the coverage.

Read each checklist item, the deliverables, and the test-account markers of each database dump, from the ticket. Record each item that the ticket lacks as `pending`. A source whose domain or kind the ticket does not state is not routed until the developer states both.

Evaluate each research question against the domain profile of each source and the business model: whether a source of the run can answer it, and whether it counts customers, users, or records. Propose a rewording of a question that the sources cannot answer as stated, or that counts records, and propose a question for a topic that a source can answer and that the ticket does not ask. A question changes only on the developer's decision, and a decision that replaces the ticket's list is a conflict.

Then profile each database dump, and propose its classification and the feature areas, each with the tables that record its use. The developer corrects both; the classification counts as confirmed only on the developer's word. Bind each test-account marker to a field of the profile, and have the helper count the accounts that each marker matches; the developer checks each count, because a marker that matches too broadly or not at all misstates every figure.

A support export is not profiled or classified. Once the window is settled, the helper prepares each one, as [File](#file) states, and splits the prepared conversations into the pilot subset and each coder's batches, per [the coding guide](coding.md).

The coverage routes each entry of each lens to the sources whose domain the entry names: the relay sources that a plan asks about it, the file sources that the run reads for it, and the file sources set aside. An entry with a source of either of the first two kinds is covered. The report lists each entry that is not covered in its limitations.

The developer sees the settled items, the deliverables, the evaluation of the research questions, the coverage, the classifications, the feature areas, the test-account counts, and each preparation's counts together, before the first plan. At the same point, the run asks the developer once, in one batch, for each item, each marker set, and each relay source's message limit that the ticket lacks, and only for those. After the answers, the run repeats only the steps whose inputs an answer changed, and shows what changed. Record each item that neither the ticket nor the developer settles as an `open-question`.

### 1. Question plans

- **Input**: the required context, the coverage, the lenses, each dump's profile and confirmed classification, and each support export's pilot subset.
- **Output**: per relay source, a question plan for round 1, per dump that the run reads, an aggregate plan, and per support export, a codebook that the developer has seen.
- **Run record**: each plan and each codebook.

A plan asks its source only about the entries that the coverage routes to it, and each of its questions names its entry. A plan never asks a source about an entry outside the source's domain, even when a research question concerns that entry: Such an entry waits for a source that records it.

The first question of round 1 asks the source what it records: the kinds of record, the period that they cover, and which of the plan's topics it cannot answer. Its ID has the prefix `SRC`, and its answer is a description, not a figure. When the answer shows that the source does not record what a question of the plan needs, the run records that question as declined and does not ask it again.

Each lens entry's `**Ask a source:**` field states the topics of its questions and its aggregates. A plan states its terms once: the fields that an answer must not contain, the request to state the definitions and the filters used, and the rules that every answer follows. Compose each question from those topics, the profile of the source's domain, and the required context: its window and the figures that it expects with their `counts`. A question that splits customers into categories counts each customer once: It asks for a category of its own for a customer who fits more than one, such as a customer with several subscriptions, so that the parts sum to the total. Each `open-question` item becomes a question of round 1 for the source that it names. Each deliverable becomes a question of round 1 for each relay source, and an aggregate for each file source, whose domain records its data. Its ID has the prefix `DLV`, and it does not name a lens entry. A plan also declares its reconciliation relations: each total, the parts that must sum to it, and the absolute tolerance within which they agree.

An aggregate plan likewise contains aggregates only for the entries that the coverage routes to its source, each naming its entry. Compose each aggregate from the entry's topics, the profile of the application domain, the dump's profile and classification, the feature areas, and the required context. An aggregate that reads a table of a feature area names an area whose tables include one that it reads; any other aggregate does not name an area. A figure about an absence, such as the users without a payment, is the difference of two aggregates.

A support export gets a codebook in place of an aggregate plan. A drafter derives it from the pilot subset and the feature areas, per [the coding guide](coding.md). The developer sees every theme and corrects the codebook before a coder applies it, and the helper checks the corrected codebook.

### 2. Collection

- **Input**: the question plans, the answers that the developer saves, the aggregate plans, and each support export's codebook and batches.
- **Output**: per round, the transcribed answers, their flags, and the follow-up questions; per dump, the computed answers; per support export, the theme file.
- **Run record**: each round's plan, the personal-data scan, the answers, and the flags; each aggregate plan and its computed answers; each codebook version, each coder's codings, and each theme file.

The helper computes each aggregate plan from its dump. When it refuses an aggregate, the run corrects that aggregate and computes the plan again; when it declines one, the developer decides whether the run revises the plan.

Coders code each support export in the order that [the coding guide](coding.md) states: a first pass over every batch, one revision of the codebook when the first pass left a customer conversation without a theme, a second pass, and the tally that writes the theme file. The second coder runs on a different model from the first coder's, and each coder keeps its model for the whole run, so that the agreement measures whether another reader applies the codebook in the same way. The helper names the next coding step from the run's files, so a resumed run continues at the first step that is not done. The developer sees the tally's counts, the coders' agreement, and a revised codebook before the lens passes.

For each round of a relay source, the developer relays the plan and saves the answers. The run scans them for personal data, transcribes them, and flags each answer, other than a described answer to an `SRC` question, that is:

- unanswered, or lacks a figure that its question expects;
- without a stated window, or with a window that differs from the one asked;
- without stated definitions;
- without stated filters;
- without a stated `counts`, or with a `counts` that differs from the one expected;
- an amount without a stated currency, or in a currency that differs from the one expected;
- part of a reconciliation relation whose parts do not sum to its total within the tolerance.

Each flag becomes a follow-up question in the next round's plan, which names the flag that it addresses, and an answer to it that clears the flag closes that flag and leaves the question's other flags open. Two figures from different answers that should agree or add up, and that no relation covers, become a question in the same plan for the figure that lets a relation check them. An answer that shows that an entry's question missed a split on which a research question depends permits a new question on that entry in the same plan, and the round's checkpoint names each such question as new. Collection ends when every flag is closed or the developer ends it; a flag that remains open goes to the review queue and limits the evidence strength of every finding that cites its answer.

### 3. Lens passes

- **Input**: the required context, every transcribed answer and its flags, every computed aggregate, and one lens.
- **Output**: one findings file per lens, with the entries that the lens could not test, then the merged findings.
- **Run record**: each lens's findings, and the merge.

Dispatch one read-only reader per lens. Each reads every answer of every round, every computed aggregate, and every theme file, not only its own lens's, against its lens, entry by entry. A lens does not see another lens's findings, and never reads a dump or a conversation. A finding cites only answered questions, answered aggregates, and themes of a theme file. It cites an answer by a named figure or by a table, whole or by one row, column, or cell. A finding that cites a theme quotes at least one of that theme's excerpts from the theme file, and never another part of a conversation.

A lens records each of its entries that the answers could not test, with what is missing. When the run routed such an entry to a source, the run stops before the merge: It returns to collection and then runs every lens again, or the developer accepts the entries as untested, and the report lists them in its limitations.

Before stage 4, the run joins the findings that report one insight into one, which keeps every source finding's ID.

### 4. Refutation

- **Input**: for each merged finding, its claim, its metric, its evidence, the sources that it does not cite, and what those sources record in the feature areas of its evidence. The refuter does not see the lens's evidence strength or reasoning.
- **Output**: for each finding, the result of each test below, a verdict (upheld or disputed), the evidence strength that the refuter would assign, and a second-source result.
- **Run record**: each test, verdict, evidence strength, and second-source result.

An agent that did not write the findings argues against each one from the answers. It applies each test and states the ones that it could not apply for lack of data:

- **Confounders**: a third factor, such as a price change or a launch in the window, that explains the pattern.
- **Small samples**: a compared group below the sample threshold.
- **Survivorship bias**: a population that leaves out the customers or users who left, such as satisfaction measured among those who stayed.
- **Seasonality**: a window too short, or placed in a season, to separate a trend from the calendar.
- **Customers and users**: a metric that counts one while the claim needs the other, or that mixes the two.
- **Source coverage**: a claim about a population wider than the one that the cited source records, such as a claim about every user that rests on a billing source, which records only the customers who paid.
- **Coding reliability**: a count of a theme that rests on a codebook which the two coding passes apply differently. The test fails when a kappa that [Evidence strength](#evidence-strength) reads for the theme is below 0.4, and passes when each is at least 0.6; between the two, the refuter argues the case from the theme's agreement cells. It does not apply to a finding that does not cite a theme.

**Second source.** The refuter also compares each finding with the sources that the finding does not cite, along a dimension that both record: a feature area, a period, or a plan. Sources count in different units, such as customers and conversations, so the comparison reads direction and order, never one source's share against another's. It has three results:

- **Supports**: A second source shows the same direction or order on the shared dimension, in its own unit.
- **Contradicts**: A second source shows the opposite. A finding that a second source contradicts is disputed. The evidence-strength scale does not change.
- **Cannot test**: The other sources do not record the finding's subject on a shared dimension, or the groups to compare are suppressed or below the sample threshold. The result states what a second source would need to record.

A result that supports or contradicts names the dimension and its value, and cites the figures, tables, or themes of the second source, which the helper checks against the run. A source that the finding cites is never its second source. The comparison reads aggregates and themes only: It does not link one source's records to another's.

Refutation never removes a finding: A disputed finding goes to the review queue with both arguments.

### 5. Human review

- **Input**: the review queue.
- **Output**: the developer's disposition of each finding: confirmed, rejected, or changed in evidence strength, impact, claim, or meaning, with a reason. A disposition that restates the claim restates the meaning with it. The report states a changed claim in place of the lens's claim, with the lens's claim beneath it, and a changed meaning in place of the lens's meaning. When a finding quotes an excerpt, also the developer's review of every quoted excerpt, with the excerpts that the developer removed.
- **Run record**: each recommendation, each disposition, whether the developer accepted the recommendation, and the excerpt review.

A person disposes of every finding. A finding is not final before that person confirms or changes it. The run may recommend a disposition for each finding, so that the developer can accept a batch as recommended.

The redaction of a support export misses names, such as those of a customer's own clients, and a script cannot tell a name from another word. The developer therefore reads every excerpt that a finding quotes for a person's name before the report quotes it, and removes each one that contains a name. The run reads them first and recommends the removals. The run records the review only on the developer's word that the developer read the excerpts.

### 6. Report

- **Input**: the disposed findings, the run record, and the report template.
- **Output**: the report notes, and the report.
- **Run record**: the report's path, its template, and its notes.

The report follows a template, a Markdown file of headings, fixed prose, and blocks that the helper fills from the run's data. The run renders two reports, each from a library template: the internal report, from the [default](report-templates/default.md) template, and the client report, from the [client](report-templates/client.md) template. The internal report includes only confirmed and changed findings, ranked per [Ranking](#ranking), and lists the rejected findings in an appendix, as disposed. It quotes only the excerpts that the developer's review kept, states each theme's count against the customer conversations of its theme file rather than against the sample's size, and states in an appendix how each support source was sampled and coded. The client report is an HTML page that prints to PDF, written for the product's owner: It groups the same findings by research question, each question with its direct answer, states each finding's evidence strength and impact as a plain phrase, and leaves out the finding IDs, the lenses, the review, the rejected findings, the excerpts, the appendix on coding, and the question log. The run records its judgments in the report notes before it renders the report, as client-facing text: the executive summary; the direct answer to each research question; a caveat on each confirmed or changed finding; the terms on which the figures depend; the limitations of the whole study; the recommendations; and each open question, such as an `open-question` item that collection did not answer, with its addressee, the product owner or a source. The notes name findings only through ID lists, never in their text: each answer's supporting findings, each term's, each recommendation's, and each open question's. A template may also place sections, each of which the report notes fill by its key, for a deliverable of the ticket that is not a finding. A run with such a deliverable renders each report from its own copy of the library template, which places the section.

## Finding schema

| Field             | Content                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID                | `{prefix}-F{NN}`, the lens's prefix and a number, such as `RC-F03`                                                                                                                                         |
| Lens              | The lens that raised it                                                                                                                                                                                    |
| Claim             | The insight in one sentence                                                                                                                                                                                |
| Meaning           | The claim restated for a reader outside the analysis, with the base of each figure that it states                                                                                                          |
| Metric            | Its name, its `counts` (with `currency` and `of` for an amount, or `unit` for another unit), its window, and its value                                                                                     |
| Evidence          | Each answered question or aggregate that it cites, with the figure, or the table and the row or column of it, that it uses, and each theme of a theme file that it cites, with the excerpts that it quotes |
| Evidence strength | `strong`, `moderate`, or `weak`, per the scale below                                                                                                                                                       |
| Impact            | The research question that it answers, and `high`, `medium`, or `low`, per the scale below                                                                                                                 |
| Tests considered  | The refutation tests that the lens itself weighed, each with its result                                                                                                                                    |
| Next step         | An action that the finding supports, or a further question that would strengthen or settle it                                                                                                              |

## Evidence strength

- **Strong**: Every cited answer states its definitions, its filters, and its window, matches the window asked, reconciles, and states its `counts`, and every compared group meets the sample threshold.
- **Moderate**: One caveat remains, such as a short or seasonal window, or a compared group near the threshold.
- **Weak**: The finding rests on an answer with an open flag, or on a group below the threshold.

A finding that cites a theme is graded by the base of the theme's count, the customer conversations of its theme file, and by three kappas of that file's agreement: of the customer-conversation judgment, of the themes overall, and of the cited theme.

- **Strong**: The base meets the sample threshold, and each of the three kappas is at least 0.6.
- **Moderate**: One caveat remains: One of the kappas is from 0.4 to 0.6 or cannot be computed, or the shared subset contains conversations that shaped a revision of the codebook.
- **Weak**: The base is below the threshold, or one of the kappas is below 0.4.

A finding that cites both a figure and a theme takes the lower of the two grades.

## Impact

- **High**: It answers one of the listed research questions, or would change a decision that the question names.
- **Medium**: It narrows or qualifies an answer, or would change how a decision is put into effect, without settling either.
- **Low**: It is context, without a bearing on a listed research question.

## Ranking

A finding's priority is its evidence strength (strong 3, moderate 2, weak 1) multiplied by its impact (high 3, medium 2, low 1). The report lists the findings by priority, from the highest; a tie goes to the higher impact, then to the lower ID.

## Human-review triggers

The run adds each of these to the review queue:

- Every finding.
- Every excerpt that a finding quotes, for the review of stage 5.
- Every flag still open when collection ends, as one grouped item.

## Lens files

A lens file is data: Adding a lens adds a file and does not change this brief. A lens file contains:

- Frontmatter with `lens`, its name; `label`, the text that a finding's lens field shows; and `prefix`, the letters of its entry IDs, `{prefix}{NN}`, and of its finding IDs, `{prefix}-F{NN}`. The two formats differ so that a reader can tell an entry from a finding. A prefix is never `SRC` or `DLV`, which stage 1 reserves.
- A `#` title and introductory prose. The file uses `##` headings only for its entries.
- One entry per pattern, headed `## {prefix}{NN}: {name}`, such as `## RC01: Cohort retention`. An entry ID never changes within a version of this brief.
- In each entry, `**Look for:**`, the pattern in the figures; `**Ask a source:**`, the topics of the questions and the aggregates that a plan draws from it; `**Counts:**`, `customers`, `users`, or `conversations`, the unit that the entry counts by default; and `**Domains:**`, the domains whose sources can answer the entry, separated by commas.
