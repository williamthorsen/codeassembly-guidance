---
version: 1
---

# Customer-insights procedure

A customer-insights assessment studies a product's customers from the data that the product and its providers already record, and reports findings that answer the research questions of its ticket. Every run follows the stages below in order, so that two runs over the same question and window are comparable, a reader can trace each figure to its source, and a person disposes of every finding before the report includes it.

A run records the version of this brief that it followed, from the frontmatter above. A change to the stages, the terms, the required-context checklist, the source domains, the finding schema, the scales, the ranking rule, or the human-review triggers raises the version.

## Terms

- **Customer**: the paying account. A team account with ten seats is one customer.
- **User**: a person who uses the product, such as one seat of a team account.

A figure in an answer and a metric in a finding state which one they count, as `counts: customers` or `counts: users`, or `counts: amount` for a sum of money, with its currency as an ISO 4217 code such as `CAD`. A metric that is an amount also names whose money it is, as `of: customers` or `of: users`. A figure whose source does not state its unit or its currency keeps it unstated; the run never infers either.

## Inputs

- **Ticket**: the issue ticket that states the research. The run reads the required context from its body and its comments.
- **Required context**: the checklist below. Each item that the run uses records its value and its source.
- **Lenses**: a list of lens files, each named by its path relative to this brief, by default every lens that the library provides.
- **Sample threshold**: the count of customers or users below which a compared group is small, 30 by default.

### Required-context checklist

| Item                 | Content                                                                        |
| -------------------- | ------------------------------------------------------------------------------ |
| `research-questions` | The questions that the research answers, and any decision that each informs    |
| `business-model`     | The account types, the plans, and whether billing is per seat                  |
| `window`             | The time window that the research covers                                       |
| `sources`            | Each source, its domain, its kind (file or relay), and how it is accessed      |
| `terms-and-consent`  | The terms and the consent that govern the data, such as a provider's agreement |
| `protected-fields`   | The fields that must not appear in any answer or output, such as an email      |
| `metric-definitions` | The definitions already in use, such as what counts as an active account       |

Each recorded item names its source:

- `ticket`: the ticket's body or a comment states it.
- `developer`: the developer stated it when the run asked.
- `brief`: this brief's default, such as the sample threshold.
- `open-question`: neither the ticket nor the developer settled it. The item names the source that can answer it and the question that asks it (stage 1).

When the developer's answer and the ticket disagree, the developer's answer wins, and the run records the conflict. Both win over this brief's defaults.

The library provides five lenses:

- [Acquisition and activation](lenses/acquisition-and-activation.md)
- [Feature adoption](lenses/feature-adoption.md)
- [Retention and churn](lenses/retention-and-churn.md)
- [Monetization and pricing](lenses/monetization-and-pricing.md)
- [Segments](lenses/segments.md)

## Sources

A source is any system that records evidence about the customers. Each source has two properties, which the run records separately: its domain, which states what the source can answer, and its kind, which states how the run gets the evidence and how it checks what it reads.

### Domains

| Domain        | Records                                                              | Example                       |
| ------------- | -------------------------------------------------------------------- | ----------------------------- |
| `application` | The accounts, the users, and what they did in the product            | The product's database        |
| `billing`     | The subscriptions, the plans, the invoices, and the payments         | A billing provider            |
| `support`     | The conversations between the customers and the people who help them | A support-conversation export |

A source answers only the lens entries that name its domain (stage 0). A source that records more than one domain is listed once per domain, each with its own ID.

A domain profile, a file in `domains/` beside this brief that is named for its domain, states what a source of the domain records and does not record, the definitions that its figures depend on, and the population that its figures leave out. The run reads the profile of each source's domain before it composes a question for the source or reads its answers. A domain without a profile is routed by the lens entries alone. The library provides one profile:

- [Billing](domains/billing.md)

### Kinds

A new kind adds a subsection here and does not change the stages.

The kind follows from how the run can access the source, not from what the source is: A production database is a file source when its dump is on the machine that runs the skill, and a relay source when only the developer can query it. Take the kind from the ticket, and ask the developer when the ticket does not state how the source is accessed; never assume it.

#### File

A file source is one that the run can read itself, such as a database dump or an export on the machine. This version of the procedure does not read a file source: The run records it in its inputs with its path, does not write a question plan for it, and lists it in the report's limitations as set aside.

#### Relay

A relay source is one that only the developer can query, such as a billing provider's AI agent or a production database to which only the developer has access. The run cannot read it, but it decides what to ask it and checks what it answers:

- The run writes a question plan per lens. The developer runs the plan against the source and saves the answers into the round's answer file.
- Each question asks for aggregates, never for a record of one customer or user, names the fields that the answer must not contain, names its window, and asks the source to state the definitions and the filters that it used.
- The run scans the saved answers for personal data before an agent reads them, and transcribes them, recording a definition, a filter, a window, or a `counts` that the source did not state as unstated.

## Stages

### 0. Reconcile the inputs

- **Input**: the ticket, and the developer's answers.
- **Output**: the required context, each item with its value and its source, and the coverage.
- **Run record**: the inputs, each conflict with the side that won, and the coverage.

Read each checklist item from the ticket. Ask the developer once, in one batch, for each item that the ticket lacks, and only for those. Record each item that neither settles as an `open-question`.

The coverage routes each entry of each lens to the sources whose domain the entry names: the relay sources that a plan asks about it, and the file sources that could answer it. The developer sees the coverage before the first question plan. The run does not ask any source about an entry without a relay source in one of its domains, and the report lists that entry in its limitations.

### 1. Question plans

- **Input**: the required context, the coverage, and the lenses.
- **Output**: per relay source, a question plan for round 1.
- **Run record**: each plan.

A plan asks its source only about the entries that the coverage routes to it, and each of its questions names its entry. A plan never asks a source about an entry outside the source's domain, even when a research question concerns that entry: Such an entry waits for a source that records it.

The first question of round 1 asks the source what it records: the kinds of record, the period that they cover, and which of the plan's topics it cannot answer. Its ID has the prefix `SRC`, and its answer is a description, not a figure. When the answer shows that the source does not record what a question of the plan needs, the run records that question as declined and does not ask it again.

Each lens entry's `**Ask a relay source:**` field states the topics of its questions. Compose each question from those topics, the profile of the source's domain, and the required context: its window, the fields that its answer must not contain, the figures that it expects with their `counts`, and the request to state the definitions and the filters used. Each `open-question` item becomes a question of round 1 for the source that it names. A plan also declares its reconciliation relations: each total, the parts that must sum to it, and the absolute tolerance within which they agree.

### 2. Collection

- **Input**: the question plans, and the answers that the developer saves.
- **Output**: per round, the transcribed answers, their flags, and the follow-up questions.
- **Run record**: each round's plan, the personal-data scan, the answers, and the flags.

For each round, the developer relays the plan and saves the answers. The run scans them for personal data, transcribes them, and flags each answer, other than a described answer to an `SRC` question, that is:

- unanswered, or lacks a figure that its question expects;
- without a stated window, or with a window that differs from the one asked;
- without stated definitions;
- without stated filters;
- without a stated `counts`, or with a `counts` that differs from the one expected;
- an amount without a stated currency, or in a currency that differs from the one expected;
- part of a reconciliation relation whose parts do not sum to its total within the tolerance.

Each flag becomes a follow-up question in the next round's plan, which names the flag that it addresses, and an answer to it that clears the flag closes that flag and leaves the question's other flags open. Two figures from different answers that should agree or add up, and that no relation covers, become a question in the same plan for the figure that lets a relation check them. Collection ends when every flag is closed or the developer ends it; a flag that remains open goes to the review queue and limits the evidence strength of every finding that cites its answer.

### 3. Lens passes

- **Input**: the required context, every transcribed answer and its flags, and one lens.
- **Output**: one findings file per lens, then the merged findings.
- **Run record**: each lens's findings, and the merge.

Dispatch one read-only reader per lens. Each reads every answer of every round, not only its own lens's, against its lens, entry by entry. A lens does not see another lens's findings. A finding cites only answered questions. Before stage 4, the run joins the findings that report one insight into one, which keeps every source finding's ID.

### 4. Refutation

- **Input**: for each merged finding, its claim, its metric, and its evidence. The refuter does not see the lens's evidence strength or reasoning.
- **Output**: for each finding, the result of each test below, a verdict (upheld or disputed), and the evidence strength that the refuter would assign.
- **Run record**: each test, verdict, and evidence strength.

An agent that did not write the findings argues against each one from the answers. It applies each test and states the ones that it could not apply for lack of data:

- **Confounders**: a third factor, such as a price change or a launch in the window, that explains the pattern.
- **Small samples**: a compared group below the sample threshold.
- **Survivorship bias**: a population that leaves out the customers or users who left, such as satisfaction measured among those who stayed.
- **Seasonality**: a window too short, or placed in a season, to separate a trend from the calendar.
- **Customers and users**: a metric that counts one while the claim needs the other, or that mixes the two.
- **Source coverage**: a claim about a population wider than the one that the cited source records, such as a claim about every user that rests on a billing source, which records only the customers who paid.

Refutation never removes a finding: A disputed finding goes to the review queue with both arguments.

### 5. Human review

- **Input**: the review queue.
- **Output**: the developer's disposition of each finding: confirmed, rejected, or changed in evidence strength or impact, with a reason.
- **Run record**: each recommendation, each disposition, and whether the developer accepted the recommendation.

A person disposes of every finding. A finding is not final before that person confirms or changes it. The run may recommend a disposition for each finding, so that the developer can accept a batch as recommended.

### 6. Report

- **Input**: the disposed findings, the run record, and the report template.
- **Output**: the report notes, and the report.
- **Run record**: the report's path, its template, and its notes.

The report follows a template, a Markdown file of headings, fixed prose, and blocks that the helper fills from the run's data. The library provides one, the [default](report-templates/default.md). The report includes only confirmed and changed findings, ranked per [Ranking](#ranking), and lists the rejected findings in an appendix, as disposed. The run records its judgments in the report notes before it renders the report: the executive summary, the recommendations, and each open question, such as an `open-question` item that collection did not answer.

## Finding schema

| Field             | Content                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| ID                | The lens's prefix and a number, such as `RC03`                                                |
| Lens              | The lens that raised it                                                                       |
| Claim             | The insight in one sentence                                                                   |
| Metric            | Its name, its `counts` (with `currency` and `of` for an amount), its window, and its value    |
| Evidence          | Each answered question that it cites, with the figure that it uses                            |
| Evidence strength | `strong`, `moderate`, or `weak`, per the scale below                                          |
| Impact            | The research question that it answers, and `high`, `medium`, or `low`, per the scale below    |
| Tests considered  | The refutation tests that the lens itself weighed, each with its result                       |
| Next step         | An action that the finding supports, or a further question that would strengthen or settle it |

## Evidence strength

- **Strong**: Every cited answer states its definitions, its filters, and its window, matches the window asked, reconciles, and states its `counts`, and every compared group meets the sample threshold.
- **Moderate**: One caveat remains, such as a short or seasonal window, or a compared group near the threshold.
- **Weak**: The finding rests on an answer with an open flag, or on a group below the threshold.

## Impact

- **High**: It answers one of the listed research questions, or would change a decision that the question names.
- **Medium**: It narrows or qualifies an answer, or would change how a decision is put into effect, without settling either.
- **Low**: It is context, without a bearing on a listed research question.

## Ranking

A finding's priority is its evidence strength (strong 3, moderate 2, weak 1) multiplied by its impact (high 3, medium 2, low 1). The report lists the findings by priority, from the highest; a tie goes to the higher impact, then to the lower ID.

## Human-review triggers

The run adds each of these to the review queue:

- Every finding.
- Every flag still open when collection ends, as one grouped item.

## Lens files

A lens file is data: Adding a lens adds a file and does not change this brief. A lens file contains:

- Frontmatter with `lens`, its name; `label`, the text that a finding's lens field shows; and `prefix`, the letters of its entry IDs and its finding IDs. A prefix is never `SRC`, which stage 1 reserves.
- A `#` title and introductory prose. The file uses `##` headings only for its entries.
- One entry per pattern, headed `## {prefix}{NN}: {name}`, such as `## RC01: Cohort retention`. An entry ID never changes within a version of this brief.
- In each entry, `**Look for:**`, the pattern in the figures; `**Ask a relay source:**`, the topics of the questions that a plan draws from it; `**Counts:**`, `customers` or `users`, the unit that the entry counts by default; and `**Domains:**`, the domains whose sources can answer the entry, separated by commas.
