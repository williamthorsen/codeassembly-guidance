---
name: assess-customer-insights
description: Study a product's customers through every stage of the customer-insights brief -- take the required context from a ticket and ask only for what it lacks, route each lens entry to the sources whose domain can answer it, write question plans for each relay source, check the answers that the developer relays, read them through independent lenses, refute the findings, put every finding before the developer, and render the report. Use when asked for customer research, customer insights, or an analysis of churn, retention, activation, feature adoption, pricing, or segments from billing, application, or support data.
user-invocable: true
supported-harnesses: [claude]
dependencies:
  skills:
    - review-skill-run
---

# Assess customer insights

Run the procedure in [the brief](../_data/customer-insights/brief.md) from stage 0 to stage 6. The brief states what each stage produces, the terms, the required-context checklist, and the scales; this skill states how you perform each stage. A bundled helper does every mechanical step and every check that a script can make, and you do the judgment: reading the context from the ticket, composing the questions, transcribing the answers, merging the findings, the recommendations, and the developer's dispositions. The {subagent:customer-insights-assessor} and {subagent:customer-insights-refuter} subagents read the evidence.

The skill does not write anything remote other than a ticket about this skill's own text, which the closing review files only on approval, and it does not commit. A finding is not final before the developer disposes of it at stage 5.

## Inputs

- **The ticket**: the issue that states the research. Required: Without one in the invocation or encoded by the branch, ask for its reference, and do not start without it.
- **Lenses**: lens files relative to the brief, by default the five that the brief lists.
- **Run directory**: an unfinished run to resume, optional.

Every helper command prints one JSON result. When a result has `ok: false`, stop and report its `error` and `message`. Invoke the helper as:

```bash
node {harness_home_dir}/skills/assess-customer-insights/assess-customer-insights.mjs {command} {flags}
```

The helper's commands, flags, results, and file schemas are documented in the guidance package's `docs/assess-customer-insights-helper.md`. Every stage opens with `clock --stage {n} --event start` and closes with `clock --stage {n} --event end`.

## Process

### Resolve the run

1. **Ticket.** Resolve the ticket per [ticket source resolution](../_data/ticket-source-resolution.md), with its comments. Read `ticket_dir` from the manifest that `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs` prints; when it is null, resolve the ticket directory per {skill:save-artifact}.
2. **Resume.** When the invocation names a run directory, resume it, per [Resume](#resume). Otherwise run `locate-run --ticket-dir {ticket_dir}`: When `found` is true and `finished` is false, resume `runDir`; otherwise start a new run.
3. **New run.** The run directory is `{ticket_dir}/customer-insights/{run id}/`, with the run ID `{timestamp}_{slug}`, the timestamp from `date -u +%Y%m%d-%H%M%SZ`, and the slug a kebab-cased summary of the ticket's title in at most four words. Create it with `init-run --run-dir {run dir} --brief {absolute path of the brief}`.

### Stage 0: Reconcile the inputs

`clock` the start. Read each item of the brief's required-context checklist from the ticket's body and comments, and the sources that the ticket names, each with its domain and its kind per the brief's "Sources". The domain is what the source records: `application`, `billing`, or `support`. The kind is `file` when the skill can read the source on this machine, such as a database dump, and `relay` when only the developer can query it, such as a billing provider's agent. Never infer the kind from the domain. When the ticket states research questions as broad topics, such as who the users are and how they use the product, record them as it states them: The run does not need a decision. Write `inputs.md` in the run directory:

- A fenced `yaml` block with `ticket` (the ticket's reference), `lenses`, `sampleThreshold` (the brief's default unless the ticket or the developer sets one), `sources` (one entry per source: a kebab-case `id`, `kind`, `domain`, `name`, and `access`, the file's path for a file source or how the developer queries a relay source), and `context`, one entry per checklist item with its `value` and `source`, and `openQuestion` for an item that only a source can settle. Quote any value that YAML would read as a number or a date. [Resume](#resume) parses this block.
- **Conflicts**: each item on which the developer's answer and the ticket disagree, with the side that won.

Halt at a checkpoint: Show the items that the ticket settles, each with its value. Ask in one action-items block for each item that the ticket lacks, and only for those, including the domain and the kind of each source that the ticket does not state, naming the brief's default when the brief has one. When the developer cannot settle an item that a source can, record it with `source: open-question` and the source and the question ID that will ask it at stage 1. Write the answers into `inputs.md` with `source: developer`, then run `validate --kind inputs --file {run dir}/inputs.md`.

Run `coverage --run-dir {run dir} --brief {absolute path of the brief}`, and show the developer the table of `coverage.md` with its `asked`, `setAside`, and `uncovered` counts. Name each research question that depends on an entry which the run cannot ask about, and the kind of source that would answer it. Halt for the developer's go-ahead: When the developer adds or corrects a source, write it into `inputs.md`, run `validate` and `coverage` again, and show the table again. `clock` the end on the go-ahead.

### Stage 1: Question plans

`clock` the start. For each relay source, and only for those, write `relay/{source}/round-01/plan.json`, per `schema --kind question-plan`. Read the profile of the source's domain, when `domains/` beside the brief contains one. For each entry whose `relay` list in `coverage.json` names the source, and only for those, compose the questions from its `**Ask a relay source:**` field, the profile, and `inputs.md`. Leave out the part of an entry's topics that the profile lists under what the domain does not record. Never ask a source about an entry that the coverage does not route to it, even when a research question concerns the entry:

- Open the plan with the question `SRC-1-01`, with `lens: Source`, `entry: null`, and an empty `expected`: Ask the source which kinds of record it has, the period that they cover, and which of the plan's topics it cannot answer.
- Number the other questions `{lens prefix}-1-{nn}`, such as `RC-1-03`, and set each one's `entry` to its entry's ID, such as `RC01`. A question of round 1 has `follows: null` and `addresses: null`.
- Set each question's `window` from the `window` item, or, for a question that asks for a snapshot on one date, to that date as both `from` and `to`, and state in its `text` the window, the aggregates that it asks for, the fields of `protected-fields` that the answer must not contain, and the request that the source state the definitions and the filters that it used.
- List the figures that it expects, each with the `counts` that the entry states unless the question asks for another unit. A figure that sums money is an `amount` with the currency that the question asks for; ask for each currency in which the source bills as a figure of its own, never a conversion.
- Add a question for each `open-question` item that names this source, with the question ID that `inputs.md` gives it and `entry: null`.
- Declare a `reconcile` relation for each total that the plan's other figures split, such as accounts per plan against all paying accounts, with a tolerance in the figures' units.

Run `validate --kind question-plan` on each plan, then `check-plan --run-dir {run dir} --source {source} --round 1`. Remove or correct each question in its `misrouted`, correct each relation reference in its `unresolved`, and add the `SRC` question when `asksSource` is false, until both lists are empty. Render `plan.md` beside it: the questions in order, each with its ID and text, written so that the developer can paste it into the source as it is. `clock` the end.

### Stage 2: Collection

`clock` the start once. For each round of each source:

1. Give the developer the absolute path of `plan.md` and the absolute path of `answers.md` in the same round directory, ask the developer to save the source's answers there, and halt. When the developer pastes the answers into the chat instead, write them to `answers.md` yourself, and run the steps below on that file.
2. Run `ingest --run-dir {run dir} --source {source} --round {n}`. When `ingested` is false, do not read `answers.md`: Name each hit by line and class, never by value, and offer in the action-items block to redact the file and run `ingest` again, which is recommended, or to accept the hits with `--accept-visible`. Never pass `--accept-visible` without the developer's word.
3. Read `answers.md` and transcribe it into `answers.json`, per `schema --kind answers`, one entry per question of the plan. Quote the source's stated definitions and filters verbatim, and record its stated window and each figure's stated `counts`, with the currency of each amount. For the `SRC` question, record the source's description as its `definitions`. When that description states that the source does not record what another question of the plan needs, record that question as `declined`. Record `null` for each of them that the source did not state: Never infer one from the question, from another answer, or from what the source probably meant. Run `validate --kind answers`.
4. Run `check-answers --run-dir {run dir} --source {source} --round {n}`. For each flag in its `flags`, other than the `unanswered` flag of a question that the source's `SRC` answer rules out, write a follow-up question into `relay/{source}/round-{n+1}/plan.json`, numbered `{lens prefix}-{n+1}-{nn}`, with `follows` naming the flagged question, `addresses` naming the flag's kind, and the same `entry`, that asks the source for exactly what the flag names. Write one follow-up per flag: A follow-up closes only the flags of the kind that it addresses. For a `totals-do-not-reconcile` flag, ask for the corrected figures and declare a `reconcile` relation over them, because only a relation shows that they now add up. Then compare the round's figures with those of earlier rounds. For two figures that should agree or add up and that no `reconcile` relation covers, add a question with `follows: null`, `addresses: null`, and `entry: null` to the same plan, asking for the figure that would let a relation check them, and declare that relation. Validate the plan, run `check-plan` on it, correct the plan until its `misrouted`, `unresolved`, and `unreconciled` are empty, and render its `plan.md`.
5. Halt at the round's checkpoint: Show the flags and the open flags of earlier rounds, and offer another round with the follow-up plan, or proceeding to stage 3 with the open flags recorded. Recommend another round while a flag remains open on a figure that a research question depends on.

`clock` the end when the developer proceeds. A follow-up plan of a round that the developer did not run stays in its directory without answers, and the report's question log shows its questions as not transcribed.

### Stage 3: Lens passes

`clock` the start. Dispatch one {subagent:customer-insights-assessor} per lens, all in one message, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
lens: {absolute path of the lens file}
inputs: {run dir}/inputs.md
answers: {run dir}/relay/
output: {run dir}/lenses/{lens slug}.json
```

`{lens slug}` is the lens file's basename without `.md`. Never pass one lens's findings, or anything learned from them, to another lens.

**A reply that lacks its `Phase:` line is a subagent stopped by its turn limit.** Resume it once, asking only for its output; on Claude Code, send it a message with `SendMessage`, addressed by the agent ID that its dispatch returned. When it still does not return, dispatch it again once, and otherwise report the lens as not reported and continue without it.

Run `merge --run-dir {run dir}`, adding `--join {ID},{ID}` for each group of findings that report one insight, which you decide by the claim and the metric. `clock` the end.

### Stage 4: Refutation

`clock` the start. Run `refuter-input --run-dir {run dir}`, then dispatch one {subagent:customer-insights-refuter} with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
input: {run dir}/refuter-input.json
answers: {run dir}/relay/
output: {run dir}/refutation.json
```

Handle a reply without its `Phase:` line as at stage 3; when it still does not return, report it and halt, because `queue` refuses a finding without a refutation. `clock` the end.

### Stage 5: Human review

`clock` the start. Write `recommendations.json`, per `schema --kind recommendations`, with a recommended disposition and its reason for each finding. Weigh the refuter's verdict and evidence strength against the lens's: Recommend `changed` with the lower strength when a refutation test fails, and `rejected` when the claim does not survive it. Run `validate --kind recommendations`, then `queue --run-dir {run dir}`, give the developer the absolute path of `queue.md`, and halt.

Take the developer's dispositions from the reply: "as recommended" accepts every recommendation that the reply does not override. Write `dispositions.json`, per `schema --kind dispositions`, with `reviewer` from `git config user.name` and `asRecommended` on each entry, run `validate --kind dispositions`, and `clock` the end.

### Stage 6: Report

`clock` the start, then:

1. Write `report-notes.json`, per `schema --kind report-notes`: the executive summary in plain language, the recommendations, and one open question per `open-question` item that collection did not answer, per research question that an entry without a source leaves unanswered, and per unknown on which a finding depends, each listing the findings that depend on it.
2. Run `validate --kind report-notes`.
3. Run `report --run-dir {run dir} --template {absolute path of report-templates/default.md beside the brief} --brief {absolute path of the brief}`.

`clock` the end. Give the developer the run directory, the report's path, and one line of counts: findings confirmed or changed, findings rejected, and answer flags left open.

Then run {skill:review-skill-run} with `--skill assess-customer-insights --exclude "the product's customer data: its figures, answers, and findings"`.

## Resume

Parse the YAML block of `inputs.md` and read `run.json`. Continue at the first stage in `run.json`'s `stages` that does not have an `end`: A stage 0 without one returns to its checkpoint. A stage 2 without one resumes, for each source, at its newest round: at step 1 when `answers.md` does not exist, at step 2 when `ingest.json` does not record `ingested: true`, at step 3 when `answers.json` does not exist, at step 4 when `flags.json` does not exist, and otherwise at step 5. A stage 3 runs each lens whose output does not exist, then `merge`. A stage 5 resumes at its first step whose output does not exist, among `recommendations.json`, `queue.md`, and `dispositions.json`.

<!-- include: ../_partials/action-items.md / -->
