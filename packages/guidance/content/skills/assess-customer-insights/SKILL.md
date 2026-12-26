---
name: assess-customer-insights
description: Study a product's customers through every stage of the customer-insights brief -- take the required context from a ticket and ask only for what it lacks, route each lens entry to the sources whose domain can answer it, profile each database dump and confirm its classification, prepare each support-conversation export, write question plans for each relay source, an aggregate plan for each dump, and a codebook for each support export, check the answers that the developer relays, compute the aggregates of each dump, code each support export into themes, read them through independent lenses, refute the findings, put every finding before the developer, and render the report. Use when asked for customer research, customer insights, or an analysis of churn, retention, activation, feature adoption, pricing, or segments from billing, application, or support data.
user-invocable: true
publishes-branch: false
supported-harnesses: [claude]
dependencies:
  skills:
    - review-skill-run
---

# Assess customer insights

Run the procedure in [the brief](../_data/customer-insights/brief.md) from stage 0 to stage 6. The brief states what each stage produces, the terms, the required-context checklist, and the scales; this skill states how you perform each stage. A bundled helper does every mechanical step and every check that a script can make, and you do the judgment: reading the context from the ticket, composing the questions, transcribing the answers, merging the findings, the recommendations, and the developer's dispositions. The {subagent:customer-insights-codebook-drafter} and {subagent:customer-insights-coder} subagents code a support export, and the {subagent:customer-insights-assessor} and {subagent:customer-insights-refuter} subagents read the evidence.

Never read a file source's dump, at the path that its `access` names, and never run a command on it other than the helper's: The dump contains the personal data of the product's customers. Read only what the helper writes about it.

Never read a support source's export either, or its `conversations.jsonl`, or any `.jsonl` or `.codings.json` file under its `coding/` directory: They contain the customers' messages, which only the drafter and the coders read. Read the helper's results, `preparation.json`, the codebook, and the agreement of `themes.json`.

The skill does not write anything remote other than a ticket about this skill's own text, which the closing review files only on approval, and it does not commit. A finding is not final before the developer disposes of it at stage 5.

## Inputs

- **The ticket**: the issue that states the research. Required: Without one in the invocation or encoded by the branch, ask for its reference, and do not start without it. A ticket that schedules this skill takes the form that [assessment tickets](../_data/spike-conventions.md#assessment-tickets) states: Its unit names the research subject in free text, and its scope notes are `Lenses` and `Sample threshold`. Stage 0 reads the required-context checklist from the ticket's body and comments.
- **Lenses**: lens files relative to the brief, by default the five that the brief lists.
- **Run directory**: an unfinished run to resume, optional.

Every helper command prints one JSON result. When a result has `ok: false`, stop and report its `error` and `message`. Invoke the helper as:

```bash
node {harness_home_dir}/skills/assess-customer-insights/assess-customer-insights.mjs {command} {flags}
```

[The helper reference](../_data/customer-insights/helper.md) documents the helper's commands, flags, results, and file schemas. Every stage opens with `clock --stage {n} --event start` and closes with `clock --stage {n} --event end`.

## Process

### Resolve the run

1. **Ticket.** Resolve the ticket per [ticket source resolution](../_data/ticket-source-resolution.md), with its comments. Read `ticket_dir` from the manifest that `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs` prints; when it is null, resolve the ticket directory per {skill:save-artifact}.
2. **Resume.** When the invocation names a run directory, resume it, per [Resume](#resume). Otherwise run `locate-run --ticket-dir {ticket_dir}`: When `found` is true and `finished` is false, resume `runDir`; otherwise start a new run.
3. **New run.** The run directory is `{ticket_dir}/customer-insights/{run id}/`, with the run ID `{timestamp}_{slug}`, the timestamp from `date -u +%Y%m%d-%H%M%SZ`, and the slug a kebab-cased summary of the ticket's title in at most four words. Create it with `init-run --run-dir {run dir} --brief {absolute path of the brief}`.

### Stage 0: Reconcile the inputs

`clock` the start. Read each item of the brief's required-context checklist from the ticket's body and comments, and the sources that the ticket names, each with its domain and its kind per the brief's "Sources". The domain is what the source records: `application`, `billing`, or `support`. The kind is `file` when the skill can read the source on this machine, such as a database dump, and `relay` when only the developer can query it, such as a billing provider's agent. Never infer the kind from the domain. Read also each relay source's message length limit, and each deliverable of the ticket that is not a finding: something that the ticket asks the run to produce other than a customer pattern, such as an inventory of the plans on sale.

When the ticket does not state both the domain and the kind of any source, `inputs.md` cannot list a source, and `validate` refuses a file without one: Do not write it or run a helper command other than `clock` yet. Evaluate the research questions as below, show the checkpoint without the coverage and the dumps, and ask. Once the developer states the domain and the kind of a source, continue from here, and show the checkpoint again with the coverage.

Write `inputs.md` in the run directory before you ask the developer anything else:

- A fenced `yaml` block with `ticket` (the ticket's reference), `lenses`, `sampleThreshold` (the brief's default unless the ticket sets one), `sources`, `deliverables` (one entry per deliverable: a kebab-case `id` and a `description`), and `context`, one entry per checklist item with its `value` and `source`, and `openQuestion` for an item that only a source can settle. Quote any value that YAML would read as a number or a date. [Resume](#resume) parses this block.
  - **A source** has a kebab-case `id`, `kind`, `domain`, `name`, and `access`: the file's path for a file source, or how the developer queries a relay source. A file source also has `format`: `postgres-plain` for a `pg_dump` plain-SQL file, `postgres-archive` for a `pg_dump` archive, `intercom-conversations` for a directory of exported Intercom conversations, or `other`. A relay source also has `messageLimit`, the longest message that it accepts, in characters, or `null` when it does not have a limit; leave the key out while the limit is not known.
  - **An item that the ticket lacks** has `value: null` and `source: pending`.
  - **A source whose domain or kind the ticket does not state** stays out of `sources` until the developer states both. Never guess either.
- **Conflicts**: each item on which the developer's answer and the ticket disagree, with the side that won.

Run `validate --kind inputs --file {run dir}/inputs.md`. Its `pending` lists the context items and the relay sources that await an answer.

Evaluate the research questions. Read the profile of each source's domain, when `domains/` beside the brief contains one, and the `business-model` item. For each question, decide whether a source of the run can answer it, and whether it counts customers, users, or records. Draft a rewording of each question that the sources cannot answer as stated, or that counts records where the business model makes the customer or the user the unit. Draft a question for each topic that a profile lists among what its domain records, that serves the ticket's research, and that the ticket does not ask. Keep the drafts out of `inputs.md`: The `research-questions` item states the ticket's questions until the developer decides.

A database dump is a file source whose format is `postgres-plain` or `postgres-archive`, and a support source is a file source whose domain is `support` and whose format is `intercom-conversations`. For each database dump, run `profile --run-dir {run dir} --source {source}`. From each `file/{source}/profile.json`, propose the run's feature areas: the product's areas of use, each with a kebab-case `id`, a `name`, and the `tables` of the dump that record its use, such as the table of the records that the users create in that area. Write them into `inputs.md`'s YAML block as `featureAreas`. From the same profile, bind each test-account marker that the ticket states to the table and the column that holds it, and write the markers as `testAccounts`, per the helper doc. Take a marker's values only from the ticket or the developer, never from a guess. Run `validate --kind inputs` again, then `match-test-accounts --run-dir {run dir} --source {source}` for each dump that has markers.

For each support source, once the `window` item has a value, run `prepare-conversations --run-dir {run dir} --source {source} --from {date} --to {date}`, with the two dates of the `window` item, then `plan-coding --run-dir {run dir} --source {source}`. Do not pass a sample size, a seed, or a batch size: The helper's defaults apply. Never run `profile`, `match-test-accounts`, or `aggregate` for a support source, each of which refuses its format.

Run `coverage --run-dir {run dir} --brief {absolute path of the brief}`, and halt at the stage's one checkpoint, which shows:

- The items that the ticket settles, each with its value, and the deliverables.
- Each research question with what the evaluation found, each proposed rewording, and each proposed addition.
- The table of `coverage.md`, with its `covered`, `setAside`, and `uncovered` counts. Name each research question that depends on an entry which the run does not cover, and the kind of source that would answer it. Name each source that is not yet in `sources` as not yet routed.
- For each profiled dump: the absolute path of its `classification.json`, the fields that it proposes as `protected` and as `presence-only`, the user and account keys with the columns that reference each, and each token of `protectedFieldsIgnored` with the shapes that `protected-fields` accepts. While `protected-fields` is pending, say that the classification does not yet include the developer's protected fields.
- The proposed feature areas, each with its tables.
- For each support source: the `population`, `selected`, `method`, `leftOut`, `redactions`, and `truncated` of its `prepare-conversations` result. While `window` is pending, say that the export is not yet prepared.
- For each dump with markers: each marker's field, the count of accounts that it matched beside the number that the developer expects when one is stated, and each marker in `unmatched`. A `contains` value matches every account whose field contains it, so a count far above the expected one marks a value that is too short.

Ask in one action-items block, and only for what the ticket lacks:

- Each pending item, naming the brief's default when the brief has one.
- The domain and the kind of each source, and the format of each file source, that the ticket does not state.
- Each relay source's message length limit, in characters, or that the source does not have one.
- For each database dump whose test-account markers the ticket does not state: what identifies the product's own test accounts, such as a coupon reserved for them or a staff login alias, and how many test accounts the developer expects.
- Whether to adopt each proposed rewording and each proposed addition of a research question.
- A definition, which you propose, of each term that a research question names and that `metric-definitions` does not define, such as an active account. Never leave a definition for a later stage to choose.
- The corrections to the classification, the feature areas, and the markers, and the approval of each classification.

Write the answers into `inputs.md`:

- An answered item takes its value and `source: developer`. When the developer cannot settle an item that a source can, record it with `source: open-question` and the source and the question ID that will ask it at stage 1.
- A proposed definition that the developer accepts or corrects goes into `metric-definitions`.
- When the developer adopts a rewording or an addition, write the decided list as the value of `research-questions` with `source: developer`, and record under **Conflicts** the ticket's list and that the developer's decision replaced it. When the developer keeps the ticket's list, the item keeps `source: ticket`. Never replace a question without the developer's decision.
- A stated limit goes into its source's `messageLimit`, and a source with a stated domain and kind goes into `sources`.

Then run `validate --kind inputs`, and run again only what an answer changed:

- `profile` for each dump when `protected-fields` changed, which replaces a classification that is not confirmed, and for a new dump.
- `match-test-accounts` after a new or corrected marker, once you have bound it to its table and column, and after a correction to the account key.
- `prepare-conversations` and `plan-coding` for a new support source, and for each support source when `window` changed or received its value.
- `coverage` when the developer adds or corrects a source.

Apply each correction to `classification.json`, `featureAreas`, or `testAccounts`, and run `validate --kind classification` on the one and `validate --kind inputs` on the other. Show the checkpoint again with the parts that changed, and ask only for what is still open. Only on the developer's approval of a dump's classification, run `confirm-classification --run-dir {run dir} --source {source} --by "$(git config user.name)"`; never confirm one on your own judgment. `clock` the end on the go-ahead. When it refuses with `pending-inputs`, ask for what its message names, and do not start stage 1.

### Stage 1: Question plans

`clock` the start. For each relay source, and only for those, write `relay/{source}/round-01/plan.json`, per `schema --kind question-plan`. Read the profile of the source's domain, when `domains/` beside the brief contains one. For each entry whose `relay` list in `coverage.json` names the source, and only for those, compose the questions from its `**Ask a source:**` field, the profile, and `inputs.md`. Leave out the part of an entry's topics that the profile lists under what the domain does not record. Never ask a source about an entry that the coverage does not route to it, even when a research question concerns the entry:

- Write the plan's `terms` once: the fields of `protected-fields` that an answer must not contain, that each answer is an aggregate, the request that the source state the window, the definitions, and the filters of each answer, that each currency is a figure of its own, and that a question which splits customers into categories counts each customer once.
- Open the plan with the question `SRC-1-01`, with `lens: Source`, `entry: null`, and an empty `expected`: Ask the source which kinds of record it has, the period that they cover, and which of the plan's topics it cannot answer.
- Number the other questions `{lens prefix}-1-{nn}`, such as `RC-1-03`, and set each one's `entry` to its entry's ID, such as `RC01`. A question of round 1 has `follows: null` and `addresses: null`.
- Set each question's `window` from the `window` item, or, for a question that asks for a snapshot on one date, to that date as both `from` and `to`, and state in its `text` the window and the aggregates that it asks for. Do not repeat the terms in a `text`.
- List the figures that it expects, each with the `counts` that the entry states unless the question asks for another unit. A figure that sums money is an `amount` with the currency that the question asks for; ask for each currency in which the source bills as a figure of its own, never a conversion. A figure in a unit other than customers, users, conversations, or money, such as subscriptions or invoices, is `counts: other` with that `unit`.
- When a question splits customers into categories, such as accounts per plan, a customer with several records, such as several subscriptions, fits more than one category. Name in the question's `text` a category of its own for such a customer, and list a figure for that category in `expected`.
- Add a question for each `open-question` item that names this source, with the question ID that `inputs.md` gives it and `entry: null`.
- Add a question for each deliverable of `inputs.md` whose data the source's domain records, which you judge from the deliverable's description and the domain's profile. Number it `DLV-1-{nn}`, from `01`, with `lens: Deliverable`, `entry: null`, and a `text` that names the deliverable by its ID and its description.
- Declare a `reconcile` relation for each total that the plan's other figures split, such as accounts per plan against all paying accounts, with a tolerance in the figures' units. Include the figure for a customer in more than one category among the parts of a split of customers.

Run `validate --kind question-plan` on each plan, then `check-plan --run-dir {run dir} --source {source} --round 1`. Remove or correct each question in its `misrouted`, correct each relation reference in its `unresolved`, and add the `SRC` question when `asksSource` is false, until both lists are empty. Then run `render-plan --run-dir {run dir} --source {source} --round 1`, which writes `plan.md` beside the plan as messages within the source's limit. When it refuses with `message-too-long`, read which opening the refusal names: When it names the terms, shorten the terms or the question that it names; when it names the reminder, shorten that question or split it into two. Then validate the plan, run `check-plan`, and run `render-plan` again.

For each database dump that a `file` list in `coverage.json` names, write `file/{source}/plan.json`, per `schema --kind aggregate-plan`. Never write one for a support source. Read `domains/application.md` beside the brief, the source's `profile.json` and confirmed `classification.json`, and `inputs.md`. For each entry whose `file` list names the source, and only for those, compose one or more aggregates from its `**Ask a source:**` field:

- Number them `{lens prefix}-1-{nn}`, such as `FA-1-02`, set each one's `entry` to its entry's ID, and describe in its `text` what it counts.
- Set its `area` to the ID of a feature area whose `tables` include a table that it reads, its base table or a table that it joins; set `area` to `null` when it does not read a table of any feature area.
- Take its window from the `window` item, on a date field of the base table, and its filters from the `metric-definitions` item. Do not write a filter for test accounts: The helper excludes the accounts that the source's markers match from every aggregate.
- Filter the customers that it counts to those that `business-model` and `metric-definitions` define, and exclude the records that the dump keeps for another reason, such as a subscription to a free seat that adds a member to another customer's account.
- Add an aggregate for each deliverable of `inputs.md` whose data the dump records, which you judge from the deliverable's description and the profile. Number it `DLV-1-{nn}`, from `01`, with `lens: Deliverable`, `entry: null`, and a `text` that names the deliverable by its ID and its description.
- Count the users or the customers that the entry's `**Counts:**` states unless its topic asks for the other unit. State a figure about an absence, such as the accounts that did not use an area, as two aggregates whose difference gives it.

Run `validate --kind aggregate-plan` on each plan.

For each support source, dispatch one {subagent:customer-insights-codebook-drafter} with this block and nothing else composed into it:

```dispatch
guide: {absolute path of coding.md beside the brief}
inputs: {run dir}/inputs.md
pilot: {run dir}/file/{source}/coding/pilot.jsonl
run-dir: {run dir}
source: {source}
output: {run dir}/file/{source}/coding/codebook.json
```

Handle a reply without its `Phase:` line as at stage 3; when it still does not return, report it and halt. Then read `codebook.json` and halt at a checkpoint: Show every theme with its ID, name, kind, area, and definition, and ask the developer to correct the codebook. Apply each correction to `codebook.json` without changing its `version`, and run `check-codebook --run-dir {run dir} --source {source}` until it passes. A coder never starts before the developer's go-ahead on the codebook, and after it only the drafter's revision at stage 2 changes the codebook.

`clock` the end, on the go-ahead when the run has a support source.

### Stage 2: Collection

`clock` the start once. For each file source that has a `plan.json`, run `aggregate --run-dir {run dir} --source {source}`. When it refuses an aggregate, correct that aggregate in the plan as the refusal names, validate the plan, and run `aggregate` again. The profile does not show a field's values; therefore, when a filter names a value that `inputs.md` does not state, such as a status or a product code, add an aggregate that groups by that field's value, run `aggregate`, and correct the filter from its groups. Do not run `check-plan`, `ingest`, or `check-answers` for a file source: It does not have rounds or flags.

For each support source, run `coding-status --run-dir {run dir} --source {source}`, perform the step that its `step` names, and run it again, until `step` is `done`:

- **`first-pass` and `second-pass`**: Dispatch one {subagent:customer-insights-coder} per entry of `pending`, up to four in one message, each with `model` set to `opus` for an entry whose `coder` is `first` and to `fable` for an entry whose `coder` is `second`, and with this block and nothing else composed into it:

  ```dispatch
  guide: {absolute path of coding.md beside the brief}
  codebook: {run dir}/file/{source}/coding/codebook.json
  batch: {the entry's batchPath}
  run-dir: {run dir}
  source: {source}
  output: {the entry's codingsPath}
  ```

- **`collect`**: Run `collect-unthemed --run-dir {run dir} --source {source}`.
- **`revise`**: Dispatch the drafter with its stage 1 block, with `unthemed: {run dir}/file/{source}/coding/unthemed-v{nn}.jsonl` in place of `pilot`, where `{nn}` is the `codebookVersion` of the `coding-status` result, padded to two digits. Do not halt for the revised codebook: The developer sees it at this stage's checkpoint.
- **`tally`**: Run `tally-themes --run-dir {run dir} --source {source}`.

The two coders never run on one model, and a coder's model never follows the session's: The second coder's agreement with the first measures whether another reader applies the codebook in the same way, and a resumed run must not change a coder's reader. _(Enforced by `customer-insights-coding.unit.test.ts`.)_ Never pass one coder's codings, or anything learned from them, to another coder or to the drafter. Handle a reply without its `Phase:` line as at stage 3. When `coding-status` names the same step with the same `pending` twice in succession, dispatch those batches once more; when its next result is the same again, report the batches and halt, because `tally-themes` refuses an uncoded batch. A step of `prepare`, `plan`, or `draft` at this stage means that stage 0 or stage 1 did not finish for the source: Return to that stage's step.

For each round of each relay source:

1. Give the developer the absolute path of `plan.md`, the number of messages that `render-plan` reported, and the absolute path of `answers.md` in the same round directory. Ask the developer to send the messages to the source in order and to save the source's answers there, and halt. When the developer pastes the answers into the chat instead, write them to `answers.md` yourself, and run the steps below on that file.
2. Run `ingest --run-dir {run dir} --source {source} --round {n}`. When `ingested` is false, do not read `answers.md`: Name each hit by line and class, never by value, and offer in the action-items block to redact the file and run `ingest` again, which is recommended, or to accept the hits with `--accept-visible`. Never pass `--accept-visible` without the developer's word.
3. Read `answers.md` and transcribe it into `answers.json`, per `schema --kind answers`, one entry per question of the plan. Transcribe every figure that an answer states, not only the figures that the plan expects:
   - Transcribe each table of the answer whole as one item of `tables`, with the source's own row and column labels and `null` for a cell that the source left empty. Split a table whose columns have different units into one table per unit, each under a name of its own, and write a series as a table with one column.
   - Transcribe each figure outside a table as a named figure.
   - Record each figure that the plan expects as a named figure under its expected name, even when a table also contains it, because `check-answers` and the `reconcile` relations read only named figures.

   Quote the source's stated definitions and filters verbatim, and record its stated window and the stated `counts` of each figure and each table, with the currency of each amount. Record a stated unit other than customers, users, conversations, or an amount, such as subscriptions, as `counts: other` with its `unit`. For the `SRC` question, record the source's description as its `definitions`. When that description states that the source does not record what another question of the plan needs, record that question as `declined`. Record `null` for each of them that the source did not state: Never infer one from the question, from another answer, or from what the source probably meant. Run `validate --kind answers`.

4. Run `check-answers --run-dir {run dir} --source {source} --round {n}`. For each flag in its `flags`, other than the `unanswered` flag of a question that the source's `SRC` answer rules out, write a follow-up question into `relay/{source}/round-{n+1}/plan.json`, numbered `{lens prefix}-{n+1}-{nn}`, with `follows` naming the flagged question, `addresses` naming the flag's kind, and the same `entry`, that asks the source for exactly what the flag names. Give the follow-up plan the `terms` of the round's plan. Write one follow-up per flag: A follow-up closes only the flags of the kind that it addresses. For a `totals-do-not-reconcile` flag, ask for the corrected figures and declare a `reconcile` relation over them, because only a relation shows that they now add up. Then compare the round's figures with those of earlier rounds. For two figures that should agree or add up and that no `reconcile` relation covers, add a question with `follows: null`, `addresses: null`, and `entry: null` to the same plan, asking for the figure that would let a relation check them, and declare that relation. When an answer of the round shows that an entry's question missed a split on which a research question depends, such as a total that combines two plans whose difference the research question asks about, add a new question to the same plan: Number it like a follow-up, set `follows: null`, `addresses: null`, and `entry` to the entry's ID, and list the figures that it expects. Add a new question only for such a split, never to widen the research. Validate the plan, run `check-plan` on it, correct the plan until its `misrouted`, `unresolved`, and `unreconciled` are empty, and run `render-plan` on it as at stage 1.
5. Halt at the round's checkpoint: Show the flags and the open flags of earlier rounds. Under a heading of its own after the follow-ups, show each question in `check-plan`'s `newQuestions` as new, with its entry and its text. Offer another round with the follow-up plan, or proceeding to stage 3 with the open flags recorded. Recommend another round while a flag remains open on a figure that a research question depends on.

At the checkpoint, also show, for each support source, the `coded`, `notCustomer`, `customerConversations`, `withoutTheme`, and `themes` of its `tally-themes` result, the kappa of `customerConversation`, of `overall`, and of each theme under `agreement` in `themes.json`, and, when the codebook's version is above 1, every theme of the revised codebook, as at the stage 1 checkpoint, marking the themes that the drafter's reply lists as added or revised when this session has that reply. Show each dump's `aggregate` counts, its `excludedAccounts` and each marker in its `unmatchedMarkers`, its count of the customers that the run counts beside each such count that `inputs.md` states, and each declined aggregate by its ID and text, and offer to revise the plan and compute it again. A declined aggregate's groups were each below the helper's cell size; a revision that widens its window or drops a group-by may answer it.

`clock` the end when the developer proceeds. A follow-up plan of a round that the developer did not run stays in its directory without answers, and the report's question log shows its questions as not transcribed.

### Stage 3: Lens passes

`clock` the start. Dispatch one {subagent:customer-insights-assessor} per lens, all in one message, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
lens: {absolute path of the lens file}
inputs: {run dir}/inputs.md
answers: {run dir}/relay/
aggregates: {run dir}/file/
output: {run dir}/lenses/{lens slug}.json
```

`{lens slug}` is the lens file's basename without `.md`. Never pass one lens's findings, or anything learned from them, to another lens.

**A reply that lacks its `Phase:` line is a subagent stopped by its turn limit.** Resume it once, asking only for its output; on Claude Code, send it a message with `SendMessage`, addressed by the agent ID that its dispatch returned. When it still does not return, dispatch it again once, and otherwise report the lens as not reported and continue without it.

Run `check-lenses --run-dir {run dir}`. When its `untestable` is not empty, the lenses could not test those entries although the run routed each one to a source. Halt at a checkpoint that shows each entry with its lens and its `missing` text, and offer in the action-items block:

- **A return to collection**, recommended while an entry lacks a figure that a saved answer states or that another round can ask for. Delete every `lenses/*.json` and run `clock --stage 2 --event start`. For each round to transcribe again, delete its `answers.json` and `flags.json` and continue it at stage 2 step 3. For a figure that the saved answers do not state, write a new question per stage 2 step 4 and run another round. When the developer proceeds from collection, `clock` the end of stage 2 and the start of stage 3, and dispatch every lens again, not only the lenses that listed an entry, because each lens reads every answer.
- **Proceeding with the entries untested**, one decision that covers every listed entry. Pass `--accept-untestable` to the `merge` below; the report lists the entries among its limitations. Never pass `--accept-untestable` without the developer's word.

Run `merge --run-dir {run dir}`, adding `--join {ID},{ID}`, such as `--join RC-F01,FA-F02`, for each group of findings that report one insight, which you decide by the claim and the metric. When `merge` refuses a finding's theme evidence or one of its texts, correct that finding in its lens file as the refusal names, taking an excerpt only from the source's theme file, validate the file, and run `merge` again. `clock` the end.

### Stage 4: Refutation

`clock` the start. Run `refuter-input --run-dir {run dir}`, then dispatch one {subagent:customer-insights-refuter} with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
input: {run dir}/refuter-input.json
answers: {run dir}/relay/
aggregates: {run dir}/file/
output: {run dir}/refutation.json
```

Handle a reply without its `Phase:` line as at stage 3; when it still does not return, report it and halt, because `queue` refuses a finding without a refutation. Run `check-refutation --run-dir {run dir}`; when it refuses a second-source result, send the refusal to the refuter for a corrected file and run it again. `clock` the end.

### Stage 5: Human review

`clock` the start. Write `recommendations.json`, per `schema --kind recommendations`, with a recommended disposition and its reason for each finding. Weigh the refuter's verdict, evidence strength, and second-source result against the lens's: Recommend `changed` with the lower strength when a refutation test fails, with a restated `claim` when the evidence supports a narrower claim than the lens's, with a restated `meaning` when the lens's does not state the base of a figure or is not plain, and `rejected` when the claim does not survive it. A contradicting second source does not lower the strength, per the brief's "Second source": Recommend `changed` with the `claim` narrowed to what the finding's own source records, or `rejected` when the claim does not survive the contradiction. Restate the `meaning` with every `claim` that you restate, as the brief's "Finding schema" defines it. Never recommend `changed` without a strength, an impact, a claim, or a meaning that differs from the lens's. Run `validate --kind recommendations`, then `queue --run-dir {run dir}`.

When `queue` reports `excerpts` above 0, the findings quote customers' messages, which the brief's stage 5 has the developer review for a person's name. Read each excerpt in `queue.md` first, and list under `removeExcerpts` of `recommendations.json` each one that contains a person's name, or a word that may be one, by its finding, source, theme, and conversation. Then run `validate` and `queue` again.

Give the developer the absolute path of `queue.md`, and halt.

Take the developer's dispositions from the reply: "as recommended" accepts every recommendation that the reply does not override. When the reply restates a claim without its meaning, restate the meaning to fit the new claim, and show it to the developer before `report` runs. Write `dispositions.json`, per `schema --kind dispositions`, with `reviewer` from `git config user.name` and `asRecommended` on each entry.

Write its `excerptReview` only when the reply states that the developer read the excerpts, with each excerpt that the reply removes under `removed`. Never write it on your own judgment, on "as recommended" alone, or because you read the excerpts yourself: It records the developer's review, and `report` quotes the excerpts on its strength. When the queue lists excerpts and the reply does not state the review, write the dispositions without it, ask once for the review, and halt.

Run `validate --kind dispositions`, and `clock` the end.

### Stage 6: Report

`clock` the start, then:

1. Write `report-notes.json`, per `schema --kind report-notes`. Every text in it is client-facing, the `sections` included: Write it in plain language, and never put a finding ID in it. Name findings only through the ID lists, in which a finding is one that the developer confirmed or changed. Step 3's and step 4's `report` refuse a text that contains one of the run's finding IDs, and a list that names a rejected or unknown finding.
   - **Executive summary**: the study's result in a few sentences.
   - **Research questions**: one entry per question of the `research-questions` item, each with the question in plain words, its direct answer in a sentence or two, drawn from the confirmed and changed findings, and the findings that support the answer. When none supports an answer, keep the entry, say in the answer that the data could not answer the question, and leave the list empty. A finding may support more than one question, or none.
   - **Caveats**: one entry per confirmed or changed finding, with the limitation that weakens it, drawn from the refutation's argument, a contradicting second-source result, and the disposition's reason and restated for a client, or null when none does.
   - **Terms**: each definition on which a figure depends, from `metric-definitions` and the answers' `definitions`, as one plain sentence with the findings whose figures depend on it.
   - **Study limitations**: what the data could not show over the window, and what the report's limitations block lists (sources set aside, lenses that did not report, uncovered entries, open flags, and unsettled context), each in plain words. For each support source with a theme file, state in plain words that its figures count the conversations of a sample of the customers who contacted support, against the customer conversations of that sample, and that models, not people, coded them.
   - **Recommendations**: each with the findings that it rests on, or none for a recommendation that rests on a limitation.
   - **Open questions**: one per `open-question` item that collection did not answer, per research question that an entry without a source leaves unanswered, per definition of `metric-definitions` that a plan could not apply, such as a filter on a field that the classification makes presence-only, and per unknown on which a finding depends, each listing the findings that depend on it. Give each an addressee: `source` when a source's data could answer it, and `product-owner` when the answer is a decision, a definition, or a business fact. An unanswered `open-question` item is `source`, because the item names the source that can answer it; a research question that an entry without a source leaves unanswered is `product-owner`, because only the product owner can supply a source; a definition that a plan could not apply is `product-owner`; decide an unknown on which a finding depends by the rule.
   - **Sections**: only for a deliverable of the ticket that is not a finding, such as a comparison that the ticket asks for. Write its text under `sections`, with a kebab-case key. Copy each library template into the run directory, `report-templates/default.md` as `report-template.md` and `report-templates/client.md` as `client-report-template.md`, and add to each copy a heading and, on a line of its own, `<!-- report:section {key} -->` where the section belongs. Text that belongs in one report alone goes into that copy as prose, without a `sections` entry. [The helper reference](../_data/customer-insights/helper.md) states what `report` refuses about a section.
2. Run `validate --kind report-notes`.
3. Run `report --run-dir {run dir} --template {template} --brief {absolute path of the brief}`, which writes the internal report, `report.md`. `{template}` is `{run dir}/report-template.md` when step 1 wrote it, and otherwise the absolute path of `report-templates/default.md` beside the brief.
4. Run `report` again with `--template {run dir}/client-report-template.md` when step 1 wrote it, and otherwise with the absolute path of `report-templates/client.md` beside the brief, which writes the client report, `client-report.html`. When it refuses with `finding-id-in-text`, a finding's claim or meaning contains a finding ID: Report the finding to the developer, and render again once its disposition restates the text.

On `personal-data`, rewrite the text that the refusal names without the matched item, and run the step again; both reports apply the check. On `excerpts-unreviewed`, return to stage 5 for the developer's review of the excerpts.

`clock` the end. Give the developer the run directory, the path of each report, and one line of counts: findings confirmed or changed, findings rejected, and answer flags left open.

Then run {skill:review-skill-run} with `--skill assess-customer-insights --exclude "the product's customer data: its figures, answers, and findings"`.

## Resume

Read `run.json`. When its `briefVersion` differs from the `version` in the brief's frontmatter, tell the developer that the run followed another version of the brief, and start a new run rather than resume it.

When `inputs.md` does not exist, stage 0 halted before the ticket or the developer stated the domain and the kind of a source: Start stage 0 again. Otherwise, parse the YAML block of `inputs.md`, and continue at the first stage in `run.json`'s `stages` that does not have an `end`: A stage 0 without one runs `profile` for each database dump that lacks `profile.json`, `match-test-accounts` for each dump that has markers and lacks `test-accounts.json`, `prepare-conversations` or `plan-coding` for each support source whose `coding-status` step is `prepare` or `plan`, until its step is `draft`, and `coverage` when `coverage.json` does not exist, then returns to its checkpoint. A stage 1 without one writes each round-1 question plan and each aggregate plan that does not exist, as the stage states, dispatches the drafter for each support source whose step is `draft`, then returns to the codebook checkpoint. A stage 2 without one runs `aggregate` for each file source that has a `plan.json` and lacks `answers.json`, continues each support source at the step that `coding-status` names, and resumes, for each relay source, at its earliest round that has `answers.md` and lacks `answers.json` or `flags.json`, and otherwise at its newest round: at step 1 when `answers.md` does not exist, at step 2 when `ingest.json` does not record `ingested: true`, at step 3 when `answers.json` does not exist, at step 4 when `flags.json` does not exist, and otherwise at step 5. A stage 3 runs each lens whose output does not exist, then `check-lenses`, returns to the checkpoint of stage 3 when `untestable` is not empty, and otherwise runs `merge`. A stage 5 resumes at its first step whose output does not exist, among `recommendations.json`, `queue.md`, and `dispositions.json`.

<!-- include: ../_partials/action-items.md / -->
