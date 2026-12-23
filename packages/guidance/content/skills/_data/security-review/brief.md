---
version: 30
---

# Security review procedure

A security review checks one scope of a codebase, at one commit, against one or more named standards. Every run follows the stages below in order, so that two runs over the same scope and commit are comparable, a reader can tell what was checked, and a person reviews every point at which an agent's judgment is not enough.

A run records the version of this brief that it followed, from the frontmatter above. A change to the stages, the finding schema, the severity scale, the notification triggers, or the human-review triggers raises the version.

## Inputs

- **Purpose**: `review`, a review whose findings are delivered, or `rehearsal`, a run that gathers data about the procedure and does not deliver its findings. The purpose decides whether the report is deliverable (stage 6).
- **Reading depth**: `full`, the default, at which a lens reads every file that [Coverage](#coverage) counts, or `risk-based`, at which some of those files are scanned and searched but not read by any lens. Only the reviewer chooses `risk-based`, such as when the engagement asks for a best-effort review or its deadline does not allow a full read, and the run records the choice with its reason and the reviewer's name. The purpose and the reading depth together decide whether coverage is a gate (stage 3) and how the queue disposes of unread files (stage 5).
- **Earlier run**: in a retest, the finished run whose findings the retest follows up, such as the run that delivered an interim report. The retest names it as its predecessor in its records and matches its own items to the earlier findings (stage 3), so that a person rules on each unresolved earlier finding, whether a lens reported it again or not (stage 5). The earlier run must be sealed, so that its rulings are final. An earlier run that finished before the run recorded its records is converted first, at stage 0, into a directory of records inside the retest's run directory, which the retest names as its predecessor in place of it.
- **Risk acceptances**: in a retest, each decision by which the client accepted the risk of an earlier finding, or withdrew such an acceptance, since the earlier run's report: the finding, who at the client decided, the date, and the severity accepted. The decision is the client's: The reviewer transcribes it, and the run never infers one.
- **Scope**: the paths that the review covers, relative to the repository root, and the paths that it excludes, such as generated code, vendored code, and fixtures.
- **Commit**: the commit that the review reads. The run records its SHA in the run record and in every finding.
- **Tree**: the commit's tree, limited to the scope and exported with `git archive <sha> -- <scope paths>` into a directory of the run's own. Every stage reads this tree, never the working directory, which can contain uncommitted changes and ignored files such as env files.
- **Engagement constraints**: the limits that the engagement's terms set on the review, from the agreement or from the notes that cite it: scope exclusions, category limits, data-egress rules (what may leave the machine, and to where), and the definition of the protected data (whose data, and which classes of it). A run without an engagement records that it has none, and its protected data is every item of personal data in the scope.
- **Flagged lines**: whether a line that the secret scan flags reaches the agents in full. By default the agents see it masked, with facts that describe each value on it (its type prefix, its length, its entropy, and whether it matches a dummy pattern) and never the value. Only the engagement's data-egress rules allow the full line, because a live secret on it would then reach the model provider.
- **Lenses**: a list of lens files, each named by its path relative to this brief. An entry may contain a `categories:` list of entry IDs that limits the pass to those entries; without one, the pass covers every entry of the lens. An entry that has a limit may add a `passing:` list of entry IDs that the lens records only when it sees a flaw of that entry while it reads for the limited ones, without searching for it.

  ```yaml
  lenses:
    - lens: lenses/owasp-top-10.md
      categories: [A01, A05]
    - lens: lenses/owasp-llm-top-10.md
      categories: [LLM01, LLM02]
      passing: [LLM03, LLM05]
    - lens: lenses/supplementary.md
  ```

The library provides three lenses:

- [OWASP Top 10](lenses/owasp-top-10.md)
- [OWASP Top 10 for LLM Applications](lenses/owasp-llm-top-10.md)
- [Supplementary checks](lenses/supplementary.md), drawn from the OWASP ASVS and the CWE Top 25

When two inputs conflict, the engagement constraints win over the run request, and the run request wins over this brief's defaults.

## Stages

### 0. Reconcile the inputs

- **Input**: the run request and the engagement's terms.
- **Output**: the inputs that the run uses, each with its source: the engagement, the run request, or this brief.
- **Run record**: the inputs, and each conflict with the side that won.

Collect the engagement constraints, then compare each one with the run request: its scope, its lenses and their limits, its tools, and anything that it sends off the machine. Report each conflict to the reviewer, settle it by the precedence under Inputs, and record the outcome. A later request that changes an input, such as a decision relayed by another session, goes through the same comparison.

### 1. Baseline

- **Input**: the tree, and the repository's history for the history scan.
- **Output**: each scanner's results, saved redacted, each result beside its disposition.
- **Run record**: for each tool, its name, its version, the command that ran it, and its result; each tool that did not run, with its reason.
- **Records**: the run's manifest, recorded when the tree is exported: the commit's SHA, the scope, the exclusions, and the earlier run as the predecessor in a retest.

Run deterministic scanners locally, over the tree. Use the repository's own copy of a tool when it has one, and otherwise the default below. Never send source code to a hosted service.

| Scan                | Default                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| Dependency audit    | `osv-scanner` against its offline database, for every lockfile in the scope   |
| Secret scan         | `gitleaks --redact`, over the tree and the history                            |
| Static analysis     | `semgrep`, with a local ruleset and metrics off                               |
| Container-file lint | `hadolint`, for each Dockerfile in the scope                                  |
| Personal data       | A pattern pass for the classes of the protected data, reporting file and line |

**Redaction.** Saved output never contains a matched secret, credential, or item of personal data. A tool that can print a matched value runs with its redaction option, such as gitleaks's `--redact`; for a tool that has none, such as semgrep with its matched lines, the run removes the matched text before saving the output. The personal-data pass records file, line, and class, and never the match.

**Visible personal data.** The agents read the tree through a view that masks literals, secrets, and personal data. When an item of the protected data would stay visible in that view, the run halts before stage 2, names each item by file, line, and class, and the reviewer decides whether to start a new run that excludes those files, to continue, or to stop. Continuing sends the items to the model provider, so the run records the reviewer's choice.

**Dependency audit.** The default audit runs offline in two steps: Fetch osv-scanner's offline database, then scan the lockfiles with networking off, so that the scan does not send any package name off the machine. The package manager's own audit, which sends the lockfile's package names and versions to the registry, is an option only where the engagement allows that egress.

**Static analysis.** semgrep runs only on a ruleset stored locally. Without one, the run records static analysis as not run.

**Missing tools.** A scanner that is not installed is fetched only when the engagement allows it, and only as a container image pinned by digest or through an ephemeral runner at a pinned version. Otherwise the run records it as not run, with its reason, and continues.

**Reach beyond the scope.** A scanner whose reach exceeds the scope, such as the history scan, which covers every path and every commit, records each hit outside the scope as out of scope, with its path and its commit, and the hit does not become a lead. A secret among those hits is still a [notification trigger](#notification-triggers).

A scanner result is a lead for stage 3, not a finding. Each saved result sits beside its disposition (a lead, out of scope, or dismissed with its reason), so that a later reader of the output, such as another agent, does not raise a dismissed result again.

### 2. Map

- **Input**: the tree.
- **Output**: the attack-surface map.
- **Run record**: the map, and every flow that the agent could not trace to its end.

The map has these headings, in this order. Each item is one line with its file and line.

- **Entry points**: routes, handlers, commands, jobs, and message consumers.
- **Authentication**: where an identity is established, and how a session carries it.
- **Authorization**: where each permission is checked, and what it guards.
- **Ingress**: untrusted content entering the system: request data, uploaded files, third-party responses, and documents that an agent or a model reads.
- **Model calls**: a table with the columns `Call | Prompt contains | Output to`, one row per call to a language model.
- **Outbound**: what leaves the system, and where it goes.
- **Data stores and SQL**: each store, and each site that builds a query from input.
- **Shell**: each site that runs a process or a shell command.
- **Not traced**: each flow that the agent could not follow to its end, and where it stopped.

The run may delegate the map to several agents, and by default splits it by layer, such as the client, the server, and a batch or pipeline layer. A merge then joins the agents' reports under the headings above, and joins both halves of each boundary that crosses layers, such as a control that the client hides and the server check that enforces it, so that neither half is left as the other agent's part.

Build the map before any lens pass. A pass per category misses a flaw that spans a data flow; the map is what lets each lens follow one.

### 3. Lens passes

- **Input**: the map, the baseline results, and one lens with its category limit.
- **Output**: one report per lens and batch, then the merged findings.
- **Run record**: each lens's standard, edition, category limit, batches, and reports; the coverage result; the trace-closure groups and their reports; and the merge.

**Batches.** Split each lens's pass into batches of files, by directory, each small enough for one agent to read every file in it. Dispatch one read-only subagent per batch. Each one gets the map and the scanner leads, reads its batch against the lens, entry by entry, and may follow a flow into files outside its batch, so that the split does not hide a flaw that spans batches. A lens does not see another lens's reports.

**Reading.** A file counts as read when the agent opened it and read it through. A search hit, or a read of a few lines around one, does not count. A lens may set priorities, such as the map's points to close first; they decide the order and the depth of reading, never whether a file is read. Only the reviewer's recorded reading depth leaves a counted file unread. The agent records a flaw of an entry in the lens's `passing:` list only when it meets one while reading, and marks the finding as seen in passing.

**Report.** Each report has these headings, in this order:

- **Findings**: a table with the columns `ID | Label | Severity (L×I) | Location | Confidence`, then a detail block per finding with the flaw, the attack path, and the fix.
- **Entries without findings**: each entry of the limit that the agent checked and found clean.
- **Scanner leads dismissed**: each lead, and the reason that it does not apply.
- **Not traced**: each flow that the agent could not follow to its end.
- **Files read**: the repository-relative path of each file that the agent read, as defined above.
- **Search hits only**: each file that the agent saw only through a search hit.

**Coverage gate.** In a review at full depth, the stage ends, and the merge runs, only once every file that [Coverage](#coverage) counts appears in some report's `Files read` list. The run dispatches further batches for the files that remain, and when files still remain unread, it stops for the reviewer's choice between reading them and recording a risk-based reading depth. In a rehearsal, and in a review at a risk-based depth, the remaining files go to the queue, per [Coverage](#coverage).

**Trace closure.** Once the coverage gate passes, and before the merge, the run settles each untraced flow that a report marks as closable by a read. A closable flow names the files whose reading would close it. The run groups the closable flows by the lens and category limit of the report that raised them, and by the closing files that they share, and dispatches one read-only subagent per group under that lens. The agent reads the group's files through and writes a lens report that also states, for each flow, whether the read followed it to its end and what it found, and, for a flow that it closed, the score of each finding that depends on the flow in light of the trace. A flaw that the trace reveals is an ordinary finding of that report. The step runs once: A flow that the read leaves open, a flow that a closing report itself cannot trace, and a closable flow that does not name any file go to the queue unread.

**Merge.** Before stage 4, the run joins the findings that report one flaw, from any lenses or batches, into one item: findings that share one root cause and one fix, wherever they are, so that one flaw found at several places is one item with several locations, and findings at overlapping locations that report different flaws stay apart. The run records each join, and each separation of overlapping findings, with its reason. The item takes the standard's label, per the [finding schema](#finding-schema), lists the findings that it merges with the location at which each reports the flaw, and keeps each severity when they differ; its headline severity is the highest of them. A closed flow does not go to the queue: Each finding that depends on it takes the closing read's score in place of its own, and its item records the flow, what the read found, and the score that the read replaced. In a retest, the items are numbered after the highest number that an earlier run gave to a finding or an item, so that an ID never names two findings, or a finding and a rejected item. The run records each item as an observation of its commit, with its flaw, every location, attack path, fix, and references, and the findings that it merges. In a retest, the run then matches the items to the earlier runs' unresolved findings, judged by the flaw and the code rather than by the location, because a fix changes the code and moves its lines. It links each item that reports an earlier finding's flaw to that finding. It carries each finding that no item reports, and that has a location in this export, into a new item with the finding's evidence, at every location of it in the current code, and records each finding whose every location is outside this export as outside it. Stage 4 and the queue take the merged items, carried items included.

### 4. Refutation

- **Input**: for each merged item, its label, its severity (each severity, when the merged findings differ), its locations, and the flaw in one sentence. The refuter does not see the lenses' confidence, reasoning, or reports.
- **Output**: for each item, the refuter's argument against it, a verdict (upheld or disputed), and the severity that the refuter would assign.
- **Run record**: each argument, verdict, and severity.

An agent that did not produce the finding argues against it from the code. An item with several locations is one flaw, and its locations are instances of it: The refuter argues against the flaw at each of them. Refutation never removes a finding: A disputed finding goes to the review queue with both arguments. An argument that rests on a library's behaviour that the refuter recalls rather than reads in the code is marked as from memory, so that the reviewer can weigh it.

### 5. Human review

- **Input**: the review queue, which contains every item that a trigger below names.
- **Output**: the reviewer's disposition of each item: confirmed, rejected, changed in severity, or, for a finding that reports the same flaw as other findings, consolidated into them, with a reason.
- **Run record**: each reading guide, each assisted pass's table, each finding that the reviewer adds with its refutation, each limit of the review that the reviewer records with its question for the client, each challenge, each disposition and its reviewer, whether the reviewer accepted the run's recommendation, each finding's ruling, each finding's approved text, in a retest each risk acceptance that the reviewer transcribes, and the seal.

A person disposes of the queue. A finding is not final before that person confirms it. The run may recommend a disposition for each item, so that the reviewer can accept a batch as recommended.

Once the queue is disposed of, the run records each finding's disposition as the reviewer's ruling on its observation, and seals the run. The seal makes the rulings final and makes each confirmed observation a finding under its item's ID, so that a later retest can follow the run up; an observation that follows up an earlier finding does not become a new one, and that finding keeps its ID. A consolidated observation does not become a finding either: The finding minted from each observation that absorbs it keeps its locations, and takes its severity when that severity is at a higher level. A disposition that changes before the seal replaces its ruling; after the seal, only a later run's follow-up corrects it. In a retest, the seal also needs the reviewer's follow-up of each unresolved earlier finding: open, fixed, a false positive, not retested, or a duplicate of another finding. A follow-up row allows only the outcomes that its evidence supports: open when its observation is confirmed, fixed or a false positive when it is rejected, and not retested when its code is outside the export. It settles open for a confirmed observation and not retested outside the export, so that accepting it as recommended can keep a finding open but never mark one fixed. Once the run has recorded a ruling or a follow-up, the queue lists, before the rulings, each observation without a ruling, each follow-up that is missing or contradicts its observation's ruling, and each finding without approved text, and the run seals only once that list is empty.

Before the seal, the reviewer also approves the client-facing text of each finding that the report will show from this run's observations: each confirmed observation that the seal makes a finding, and each one that keeps an earlier finding open. The text is a title, a description, an attack path, a fix, and the weakness: the CWE that classifies the flaw, with its name. The run drafts the title, the description, the attack path, and the fix for the client's reader from the lens's wording and the reviewer's rewording, and for an earlier finding from its approved text, and it drafts the weakness from the CWEs of the finding's lens entry. The reviewer approves the weakness with the rest of the text, because the merge joins findings whose lenses can give different CWEs. The run records the approved text beside the evidence, which it leaves unchanged, and the text approved last stays in force for the finding until a later run records another, so that a finding not retested keeps its wording. A run begun under an earlier version of this brief did not record texts, and its findings keep the lens's wording; a run begun before version 27 did not need a weakness in each text.

In a retest, the run also records, before the seal, each risk acceptance that the reviewer transcribes from the client. An acceptance is the client's business decision, not a verification result: It does not change the finding's status, its severity, or the follow-up that the seal needs, and the reviewer rules on the finding as on any other. It applies to a finding that the earlier run left open or not retested. It holds while the finding's severity is the one that the client accepted, it is stale while the severity differs, and it ends when a run finds the finding fixed, a false positive, or a duplicate, so that a later regression is not accepted. The client's withdrawal ends it as well.

In a retest, the absence of an earlier finding from the lens reports does not show a fix, because a lens may have missed the flaw. A carried item therefore goes to the queue like any finding, and the reviewer reads the current code and confirms the flaw as still present or rejects it as fixed. Each finding row states the earlier findings that its item links or carries, with each one's status before this run, so that a link to a fixed finding shows as a possible regression.

While reviewing the queue, the reviewer may add a finding that no lens reported, such as a flaw met while reading the sensitive code. The reviewer states it as a lens would, under the lens entry that fits it, with its locations, flaw, attack path, fix, and severity, and gives the reason for adding it. The run records it as the reviewer's observation of the commit, numbered after every item of the run, and puts it through stage 4 and the challenge below in a round of its own, so that an added finding faces the same arguments as a lens's. The reviewer then disposes of it like any finding, and its finding row and its entry in the report state that the reviewer raised it.

An agent that did not write the recommendations challenges each finding's recommendation from the finding, the refutation, the recommendation's reason, and the code, and sees nothing else of the run. It agrees, or disagrees with the disposition and the severity that it would set, with its argument and the locations that it read. A finding needs a ruling when a lens or its recommendation scores it high or critical, when it has no recommendation, or when its challenger disagrees, and the queue presents those findings first.

A sensitive-code item is the exception: It is a reading task for the reviewer, queued so that a person reads the code on which an all-clear rests. It does not take a disposition. The run notes what the lenses found in its files, and the reviewer attests which of its files the reviewer reviewed, by file or by the whole item. Accepting a batch as recommended attests nothing, and the report states every file that the reviewer did not attest as not yet reviewed by a person. The queue presents the sensitive code directly after the findings, the files without findings first, and states for each row type why its items are queued and what each disposition attests.

The run recommends an assisted pass over each sensitive-code item in place of the reviewer's solo reading. The agent reads the item's files at the reviewed commit, starting from each range of its reading guide, and reads each library on which a security decision rests at the version that the lockfile pins, rather than recalling it. It presents the item as one table, with one line per range of the reading guide and per further point that it raises: the lines, the point's class, and the decision that the point asks of the reviewer. Every point takes one class:

- **Matches**: The lines are a location of a finding row, which the line names; the reviewer weighs the row with what the lines show.
- **New candidate**: The lines contain a flaw that no finding row reports; the reviewer decides whether to add it as a finding.
- **Limit**: The lines rest on something outside the scope, such as a value that excluded infrastructure code sets, or on a library that the agent could not read at its pinned version; the reviewer decides whether to record it as a limit of the review.
- **Sound**: The security decision that the lines make is correct. It takes one line and asks the reviewer to decide nothing, so that the table puts the decisions in front of the reviewer.

After an assisted pass, an attestation states that the reviewer went through the pass and made its decisions, not that the reviewer read every file alone. The reviewer may decline the pass for an item and read its files alone.

From the queue, such as during an assisted pass, the reviewer may also record a limit of the review: what the review could not check and why, the queue row whose reading raised it, and, optionally, a question for the client that would settle it. A limit is not an observation: It does not take a disposition, does not go through refutation, and a retest does not follow it up. The queue lists each limit, and the report states it among its limitations as raised by the reviewer.

An agent that does not judge the files writes a reading guide for each sensitive file, from the file, the code that it calls, and the findings' locations and flaws, and sees nothing else of the run. The guide states what the file does in one sentence, the line ranges that make its security decisions with one line each on why, and the checks in it on which findings located in other files rely, naming those findings. It says where to read, not whether the code is sound.

The queue has one row type per trigger, each with the fields that the reviewer needs to dispose of it:

| Row            | Fields                                                                                                                                                                                                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finding        | The flaw in one line, the lens's and the refuter's severities side by side, the refuter's argument in one clause, the recommendation, the challenge, the traces that a closing read closed, whether the finding needs a ruling, in a retest the earlier findings that it links or carries, and for an added finding the reviewer who added it and why |
| Dismissed lead | The tool, the rule or advisory, and the reason that it does not apply                                                                                                                                                                                                                                                                                 |
| Untraced flow  | Where the trace stopped, the findings that depend on it, whether a targeted read would close it, and what a closing read found when it did not                                                                                                                                                                                                        |
| Sensitive code | The files that handle authentication, sessions, authorization, cryptography, or secrets, each with its findings, the agents that read it, and its reading guide, and the run's reading note                                                                                                                                                           |
| Follow-up      | In a retest, the earlier finding with its evidence and its status, the observation that its match links or carries with that observation's ruling or recommendation, the outcomes that the evidence allows, the outcome that the evidence settles, and whether the seal needs one                                                                     |
| Coverage       | In a rehearsal or a review at a risk-based depth, the unread files grouped by directory, the count in each group, and the reason that they went unread                                                                                                                                                                                                |

A severity that depends on a condition states the condition in words, such as which victim makes the impact high, rather than as a bare product. The run's records keep the condition on the finding; the report states it once, as an open question that lists every finding that depends on it, and each of those findings cites the question.

### 6. Report

- **Input**: the disposed queue, the run record, and the report template.
- **Output**: the report notes, the report, a SARIF 2.1.0 log of the report's final findings, which contains only what the report gives the client, the deliverable, the document that the client receives, as HTML and as a PDF, the check of the deliverable, and its review.
- **Run record**: the report's path, its template, its notes, the SARIF log's path, and the deliverable's paths.

The report follows a template, a Markdown file of headings, fixed prose, and blocks that the helper fills from the run's data. The library provides two:

- [Default](report-templates/default.md): the usual structure of a client report: a header, an executive summary, the themes, the scope and method, the assumptions, limitations, and open questions, the limits grouped by area, each with its origin (the run or the reviewer), and each question for the client, a summary of findings ordered by severity, the detailed findings, recommendations, a disclaimer, and appendices that contain the severity scale, the risk matrix, and every queue item that is not a final finding, as disposed.
- [Interim](report-templates/interim.md): a findings list delivered before a retest, under a header marked as preliminary, with the scope, the method, and the limitations condensed, the severity key, the summary of findings, and the detailed findings.

The run uses the default template unless its inputs select the interim template or a template of the run's own. The header names the commit, the brief's version, and the run's purpose, states a risk-based reading depth with its reason, and marks a rehearsal's report as not deliverable. The report of a review at a risk-based depth is deliverable.

Each finding with an approved text appears under its title, with that text in place of the lens's wording, in the summary of findings and in the detailed findings; its category, severity, locations, and references come from the evidence. The run does not render the report while a finding that this run reported lacks its approved text.

The run records its judgments in the report notes before it renders the report: the overall risk and the executive summary, the recommendations, each open question, with the findings that depend on it and how their severity changes with the answer, one rule for rating a finding that depends on an open question, and, for each tool or test not run, the engagement term that excluded it when one did. Each finding whose severity depends on a condition appears under an open question.

The notes also group the final findings into themes: Each theme states one root cause, the findings that it explains, and the fix that resolves them together, and every final finding belongs to exactly one theme. The report states each theme with its highest severity, which it takes from the theme's findings. The notes state each limit of the review for the client: the area of the system that it concerns, its reason in the client's terms, the findings whose verdict depends on it, and who can answer it, at the client or another party. Each limit that the reviewer recorded at stage 5 takes those fields in the notes as well, because its dependent findings are known only once the findings are final. The report groups the limits by area. A run begun before version 27 does not record themes or those fields.

A retest's report states what became of every finding that an earlier run of the same codebase reported, each under the ID that it has had since its first report, and the run renders it only after the seal, because a status is final only then. The summary of findings lists every such finding and every new one, with its status (open, risk accepted, not retested, fixed, false positive, or duplicate), a regression label when it is open after an earlier run found it fixed, and its earlier and current severity, where the earlier one is the last that an earlier run recorded, so that a regression shows its severity before the fix. The detailed findings cover each finding that is open or not retested, and each one that this run resolved, with the reviewer's reason. An open finding that no lens reported again says so, and gives its location at the commit of the run that first reported it; a finding not retested gives the reason, and its location, attack path, and fix at that commit. A finding whose risk the client accepted at its current severity has the status risk accepted, and its detailed entry states the severity accepted, who decided, and when. When the finding's severity has changed since, the report keeps the finding's status, marks the acceptance as stale, and states both severities. Only the open and the not-retested findings count as current risk, those with an accepted risk included: The risk matrix and the most urgent findings leave the others out, and the run rates the overall risk from those findings alone. An open question names a finding by that ID, not by the queue row that reports it.

The deliverable states the report's client-facing content as a document for print: a cover with the client, the system, the reviewed commit, the classification, the author, the date, the version, and the document's history, which the report notes record; the executive summary with the themes; the summary of findings; one card per finding, which states its severity as a likelihood and an impact in words and its weakness with its CWE ID; the recommendations; and appendices with the scope and method, the limits and open questions, the severity scale, and the disclaimer. It names each finding by its ID and does not name any other item or step of the review. It contains a section only when the template places that section's block, and it contains each section that the report notes add. The deliverable's order of sections is its own: An engagement's format decides which sections it contains, not their order. A machine without a Chrome-family browser produces the HTML alone, and the run tells the reviewer why the PDF is missing. A run begun before version 28 whose notes do not record the cover does not produce a deliverable.

An engagement that defines a deliverable format constrains the selected template rather than replacing it. The run writes a template of its own from the selected one: It keeps every section unless the engagement excludes one, applies the engagement's order, adds each item that the engagement requires and that no block provides as a section whose text the report notes contain, and meets a page budget with the condensed form of each block that has one, the detailed findings included, whose full entries then move to an appendix. When the report still exceeds the budget with every condensed form, the run keeps every required item and tells the reviewer by how much the report exceeds it. The run tells the reviewer each section that the engagement excluded, with the term that excluded it.

Before the reviewer approves the deliverable, the run checks every section other than the finding cards, whose texts the reviewer approved at stage 5. The deliverable's severity counts, each theme's highest severity, the findings that the themes list, and the summary rows and cards agree with the run's findings, and the client-facing prose of the report notes does not state a count that the findings contradict, name a finding that the report does not contain, or contain an identifier or a step of the review. The run resolves each problem, or puts one that it judges mistaken to the reviewer, and stage 6 ends when the reviewer approves the deliverable. A run begun before version 29 takes the check when it has a deliverable.

Once the check leaves no problem unresolved, an agent that did not write the deliverable reads it as the client's engineering lead would, with the engagement's notes and the reviewed code, and reports each point that such a reader would object to or ask about in a section other than the finding cards: a claim of the summary or a theme that the findings do not support, a theme's fix that would not resolve its findings, a limit that the client could not act on, a statement of the scope or the method that claims more than the review did, a cited term that the engagement's notes do not contain, wording of the review's internal process, and anything else that the reader would have to ask. The agent reviews the deliverable once per run. The reviewer decides each point, the run applies each change that the reviewer decides on and checks the deliverable again, and stage 6 ends when the reviewer approves it. A run begun before version 30 takes the review when it has a deliverable.

## Finding schema

| Field         | Content                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Label         | The lens's `label` and the entry's ID, such as `OWASP Top 10:2025 A01`, or `Supplementary S03` |
| Severity      | `critical`, `high`, `medium`, or `low`, from the severity scale                                |
| Location      | The file, relative to the repository root, and the line or line range                          |
| Description   | The flaw, and the path by which an attacker reaches it                                         |
| Suggested fix | The change that removes the flaw                                                               |
| Confidence    | `high`, `medium`, or `low`: the lens's confidence that the flaw is real and reachable          |
| Commit        | The SHA of the reviewed commit                                                                 |

A finding that maps both to an entry of a standard's lens and to a supplementary check takes the standard's label.

A finding states one flaw: the one that one fix removes, from one root cause. Two flaws met at one place, or on one path, are two findings, each with its own label, location, description, and fix, because the merge in stage 3 joins whole findings and cannot split one. For example, this finding states two flaws:

| Finding | Location                  | Description                                                                                                                  | Suggested fix                                                            |
| ------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| F01     | `src/llm/client.ts:40-52` | Personal data reaches a model provider that the configuration does not pin, and the pipeline routes skip the residency check | Pin the provider in the configuration, and check residency on each route |

A lens reports it as two findings, which the merge can join to other findings or keep apart, one flaw at a time:

| Finding | Location                       | Description                                                                | Suggested fix                         |
| ------- | ------------------------------ | -------------------------------------------------------------------------- | ------------------------------------- |
| F01     | `src/llm/client.ts:40-52`      | Personal data reaches a model provider that the configuration does not pin | Pin the provider in the configuration |
| F02     | `src/pipeline/routes.ts:12-88` | The pipeline routes send personal data onward without the residency check  | Check residency on each route         |

## Severity scale

Severity is likelihood multiplied by impact, each scored 1 (low), 2 (medium), or 3 (high).

**Likelihood**:

- Low: The flaw needs privileged access or an unlikely chain of conditions.
- Medium: An authenticated user can reach it, or it needs one precondition.
- High: An unauthenticated actor can reach it without preconditions.

**Impact**:

- Low: limited disclosure, without any loss of integrity; a brief delay; or a non-essential function degraded.
- Medium: one user's data, one degraded function, or one function unavailable for a time.
- High: many users' data, code execution, a gain of full privilege, or the service unavailable to many users.

| Likelihood \ Impact | Low (1)  | Medium (2) | High (3)   |
| ------------------- | -------- | ---------- | ---------- |
| **High (3)**        | 3 medium | 6 high     | 9 critical |
| **Medium (2)**      | 2 low    | 4 medium   | 6 high     |
| **Low (1)**         | 1 low    | 2 low      | 3 medium   |

A product of 9 is critical, 6 is high, 3 or 4 is medium, and 1 or 2 is low. Products 5, 7, and 8 cannot occur.

## Notification triggers

The run records each of these, notifies the reviewer at once, and continues without waiting for a reply. A trigger is a finding to report, never a reason to end the review.

- A critical finding that stage 3 shows to be reachable. A finding that rests on a dependency advisory alone, however high its score, is not a trigger until a lens shows the vulnerable code reachable.
- A secret or a credential that any scanner finds, in the tree or in the history. Reporting it does not depend on the review's scope: A secret in a path outside the scope, or in an excluded path, is exposed wherever the repository is cloned.
- An item of the protected data, as the engagement constraints define it. Personal data outside that definition, such as data of people whom the engagement does not protect, is recorded as a lead rather than a trigger.

The record and the notice for a secret, a credential, or an item of personal data name its file and line, never its value. The same rule holds for every output of the run: A report, a finding, or a record never repeats the value.

## Human-review triggers

The run adds each of these to the review queue, whether or not a lens reported anything:

- Code that handles authentication, sessions, authorization, cryptography, or secrets.
- A finding that the refuter disputed, or that a lens marked below high confidence.
- A scanner result that an agent dismissed.
- A flow that an agent could not trace to its end.
- In a retest, an unresolved earlier finding that no merged item reports, carried into the queue as a finding.
- A finding that the reviewer added at stage 5.
- In a retest, each unresolved earlier finding, and each resolved one that a merged item links, as a follow-up.
- In a rehearsal or a review at a risk-based depth, the unread files that [Coverage](#coverage) lists, as one grouped item.

## Coverage

The run computes coverage at the end of stage 3, over the in-scope files that a lens can read as text: Those absent from every report's `Files read` list are unread. Lockfiles, which the stage 1 audit covers, and binary files, such as images and fonts, are outside coverage; the run record lists them, each with that reason. A file in a `Search hits only` list and in no `Files read` list is unread.

- In a review at full depth, coverage is a gate: Stage 3 does not end, and the merge does not run, while any file is unread. When files remain unread, the run stops for the reviewer's choice between reading them and recording a risk-based depth.
- In a rehearsal, and in a review at a risk-based depth, the unread files go to the queue as one item, grouped by directory, with the count in each group and the reason that the files went unread: a property of the files, or a choice that the run made. The reviewer disposes of each group rather than each file.

## Lens files

A lens file is data: Adding a standard adds a lens file and does not change this brief. A lens file contains:

- Frontmatter with `standard`, the standard's name; `edition`; `source`, the official URL or a list of URLs; `label`, the text that a finding's label starts with; and `prefix`, the letters of its entry IDs.
- A `#` title and introductory prose. The file uses `##` headings only for its entries.
- One entry per category, headed `## {prefix}{NN}: {name}`, such as `## A01: Broken Access Control`. An entry ID never changes within an edition.
- In each entry, `**Look for:**`, what the flaw looks like in code, and `**Where:**`, the files, layers, or map elements to read. An entry may add `**CWEs:**`, the CWE IDs to which the category maps, and `**Source:**`, the part of the standard from which the entry is drawn.

A lens describes each category in the library's own words and cites the official source; it does not copy the standard's text.
