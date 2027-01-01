---
name: assess-security
description: Run a security review of one scope of a codebase at one commit through every stage of the security-review brief -- reconcile the inputs, run local scanners, map the attack surface, read every file against the named lenses, refute the findings, put every item before a person, and render the report -- notifying the reviewer of each of the brief's notification triggers and continuing. Use when asked for a security review, a security audit, or an OWASP review of code.
user-invocable: true
publishes-branch: false
supported-harnesses: [claude]
dependencies:
  skills:
    - kb-add
---

# Assess security

Run the security-review procedure in [the brief](../_data/security-review/brief.md) from stage 0 to stage 6. The brief states what each stage produces, the notification triggers, and the human-review triggers; this skill states how you carry each one out. A bundled helper does every mechanical step, and you do the judgment: the reconciliation of the inputs, the split of the work, the merge of the map, the decisions of the merge, the recommendations, and the reviewer's dispositions. The {subagent:security-mapper}, {subagent:security-assessor}, {subagent:security-refuter}, {subagent:security-reading-guide}, and {subagent:security-challenger} subagents read the code, and the {subagent:security-deliverable-reviewer} subagent reads the deliverable.

The skill does not write anything remote other than the record of a review without an engagement, which it pushes to the store of assessment runs, and a ticket about this skill's own text, which the closing review files only on approval: Never post a finding to a ticket, close a ticket, or send anything to a client. It does not commit to the reviewed repository either. A finding is not final before the reviewer disposes of it at stage 5.

## Inputs

- **Purpose**: `review` or `rehearsal`, as the brief defines them. Required.
- **Scope**: the paths that the review covers, relative to the repository root, and the exclude globs. Required.
- **Commit**: the commit to review, `HEAD` by default.
- **Lenses**: in the brief's YAML shape, by default the three lenses that the brief lists, without limits.
- **Engagement**: the name of the engagement's knowledge base in the `kb.yaml` registry. The engagement's terms are that KB's notes, and the run directory goes into it.
- **Terms KB**: the name of a client's durable knowledge base in the registry, which states the agreement's terms when the engagement's KB does not, optional. The run only reads it.
- **Semgrep config**: the path of a local semgrep rule file or directory, optional. By default, the standing ruleset that the preflight finds.
- **Report template**: `default`, `interim`, or the path of a template of the run's own, as the brief's stage 6 describes them; `default` by default.
- **Earlier run**: in a retest, the directory of the finished run whose findings the retest follows up, as the brief's inputs describe it, optional.
- **Risk acceptances**: in a retest, the client's decisions on the risk of earlier findings, as the brief's inputs describe them, optional.
- **Run directory**: an unfinished run to resume, optional.
- **The ticket**, optional. Without one in session, {skill:save-artifact} resolves the ticket directory under the ticket ID that it generates. A ticket that schedules this skill takes the form that [assessment tickets](../_data/spike-conventions.md#assessment-tickets) states: Its unit is the paths of the scope, and its scope notes are `Purpose`, `Exclude globs`, `Commit`, `Lenses`, `Engagement`, `Terms KB`, `Semgrep config`, `Report template`, and, in a retest, `Earlier run` and `Risk acceptances`.

Every helper command prints one JSON result. When a result has `ok: false`, stop and report its `error` and `message`. Invoke the helper as:

```bash
node {harness_home_dir}/skills/assess-security/assess-security.mjs {command} {flags}
```

[The helper reference](../_data/security-review/helper.md) documents the helper's commands, flags, results, and file schemas, and every command takes `--help`, which prints its flags and an example. Every stage opens with `clock --stage {n} --event start` and closes with `clock --stage {n} --event end`. Each command that changes the run journals what it did; you journal your own actions per [Journal](#journal).

## Process

### Resolve the run

1. **Ticket directory.** Read `ticket_dir`, `ticket_url`, and `ticket_ref` from the manifest that `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs` prints. `ticket_dir` is null when the branch does not encode a ticket. Read `{repository root}`, wherever this skill names it, from `git rev-parse --show-toplevel`.
2. **Resume.** When the invocation names a run directory, run `locate-run --run-dir {run dir} --probe-write`, take the [grant step](#grant-step) when `writable` is false, then resume it, per [Resume](#resume). Otherwise, when `ticket_dir` is set, run `locate-run --ticket-dir {ticket_dir} --probe-write`: When `found` and `exists` are true and `finished` is false, take the [grant step](#grant-step) when `writable` is false, then resume `runDir`; when `exists` is false, report that the run directory no longer exists and that a new run is needed, and stop. Without a ticket, resume the newest run by name in the output location below whose `run.json` has no `report` section, and name that run when announcing the resume, because a KB's output location also holds the runs of other tickets.
3. **Engagement.** When the invocation names a KB, run `node {harness_home_dir}/skills/kb-add/kb-add.mjs --survey --kb {name}`. Take `kb.path` and `visibility` from its top level, and `readonly` from the `knowledgeBases` entry whose `path` matches `kb.path`. Refuse a read-only KB, and stop. When the invocation does not name a KB and the session is in a client's repository, as the `engagement-conduct` rulebook's presence shows, ask once which KB, as that rulebook states, and do not start without one. Resolve a terms KB with the same survey, and accept a read-only one.
4. **Output location.** With a KB, the run directory is `{kb.path}/content/security-reviews/{run id}/`. The KB lies outside the session's repository, and writing the run there from the ticket's worktree, such as a worktree of the client's durable KB repository, is the run's normal case, not work in another repository. Without a KB, the run directory is `{ticket_dir}/security/{run id}/`, and when `ticket_dir` is null, resolve the ticket directory per {skill:save-artifact}. The run ID is `{timestamp}_{scope slug}`, with the timestamp from `date -u +%Y%m%d-%H%M%SZ` and the slug the kebab-cased last segment of the first scope path. Create the run directory and its `run.json` with `init-run --run-dir {run dir} --brief {absolute path of the brief}`, adding `--ticket-dir {ticket_dir} --kb {name} --kb-path {kb.path}` when the run has a KB and `ticket_dir` is set, so that `locate-run` finds the run from the ticket. `merge`, `match`, `add`, `queue`, `report`, and `check-deliverable` read the brief that `run.json` records; a run whose `run.json` does not record `brief`, which an earlier helper started, passes `--brief {absolute path of the brief}` to each of them. On `run-dir-not-writable`, take the [grant step](#grant-step), then run `init-run` again.

#### Grant step

The sandbox refused a write to the run directory. Halt before the preflight with one action item that asks to add the result's `grant` to `sandbox.filesystem.allowWrite` in `{repository root}/.claude/settings.local.json`, the worktree's own settings, because the KB's path is machine-local. On approval, write the entry with the file tools, merging it into the file or creating the file, because a sandboxed command cannot write that file. The entry takes effect from the next command.

### Preflight

Run `preflight --root {repository root}`. When the run has an engagement KB or a terms KB, read the AI-tool terms with {skill:kb-retrieve}, first with `--kb` naming the engagement's KB and then with the terms KB for what the first does not state, querying model training, data retention, and AI tools. Judge from the notes whether the terms require the AI tool's training opt-out or its shortest retention: A note that limits either, or one whose reading supports both outcomes, requires them. Without either KB, skip the terms.

Continue to stage 0 when nothing below applies. Otherwise halt, with one action-items entry for each:

- **Missing ruleset**: Offer to run `stage-semgrep-rules`, which fetches the public semgrep-rules repository and sends nothing of the reviewed code. A machine stages it once.
- **Unavailable scanner**: Name the scanner and the reason that `preflight` reports; without it, stage 1 records the scan as not run.
- **Missing browser**: `pdfRenderer.status` is `unavailable`. Give the `reason`; without a Chrome-family browser, stage 6 writes the deliverable as HTML and does not print its PDF. Offer to continue without the PDF, or to take the browser's path as `--chrome` for this command and for stage 6's `report`.
- **Stopped runtime**: docker is installed but not running, and `neededBy` names a scanner. Ask the reviewer to start it, because a fetch that the engagement allows needs it.
- **Privacy terms**: Ask the reviewer to confirm in `/privacy-settings` that training is off and retention is the shortest, and warn that content sent through `/feedback`, `/bug`, or `/share` is retained whatever the settings, per Anthropic's [data usage](https://code.claude.com/docs/en/data-usage) page. The agent cannot open `/privacy-settings`.

Continue on the reviewer's go-ahead, and keep the preflight result for stage 0.

### Stage 0: Reconcile the inputs

`clock` the start. Read the engagement's terms with {skill:kb-retrieve} and `--kb {name}`, querying scope, exclusions, category limits, data egress, and the protected data, and read each note that it ranks as relevant. Then query the terms KB the same way for each term that the engagement's notes do not state; a term that both state comes from the engagement's KB. Reuse the AI-tool notes that the preflight read. When the engagement's notes do not state the agreement's terms and the invocation does not name a terms KB, ask once for one. Compare each term with the request, as the brief's stage 0 states. Include among the egress terms the agents' own reading of source code, which sends it to the model provider, the reading of the lines that the secret scan flags, which may hold a live secret, and the fetching of a missing scanner. Without an engagement, the protected data is every item of personal data in the scope.

Write `inputs.md` in the run directory:

- A fenced `yaml` block with `purpose`, `scope`, `exclude`, `commit`, `lenses`, `kb` (or null), `termsKb` (or null), `allowFetch` (true only when the engagement allows fetching a scanner), `revealFlagged` (true only when the engagement's egress terms allow source code, flagged lines included, to reach the model provider; false without an engagement), `semgrepConfig` (the invocation's, else the ruleset's path when the preflight found one, else null), `reportTemplate` (the invocation's **Report template**), `earlierRun` (the absolute path of the invocation's **Earlier run**, or null), `predecessor` (the run that the retest names as its predecessor: `earlierRun` when its directory contains `records.jsonl`, `{run dir}/earlier-run` when it does not, or null without an earlier run), and `protectedClasses` (the `pii-scan` classes that the protected data covers). [Resume](#resume) parses this block.
- **Conflicts**: each conflict, with the side that won and its source.
- **Document**: what the deliverable's cover states: the `client` (or none, for a review without one), the `system` under review by the name that the client uses for it, and the `classification`, each from the engagement's notes when they state it, and otherwise the repository's name as the system and `Confidential` as the classification.
- **Risk acceptances**: in a retest, each acceptance or withdrawal that the invocation states, with its finding, who decided, the date, and the severity accepted, or none.
- **Notes read**: each note of either KB, by path.
- **Preflight**: each scanner's status and route or reason, docker's state, the ruleset's path and commit, the browser that prints the deliverable's PDF, with the `--chrome` path when the reviewer gave one, or the reason that the machine has none, and each deletion path with its purpose.
- **Reading depth**: each best-effort term or deadline that the terms or the request state, with its source, or none.

When `predecessor` is `{run dir}/earlier-run`, the earlier run predates the records, so convert it, unless `{run dir}/earlier-run` already holds a sealed conversion from an earlier pass, which you reuse:

1. When the earlier run's directory contains files that state consolidations or approved client-facing text outside the library's shapes, translate them into `{run dir}/conversion/consolidations.json` and `{run dir}/conversion/finding-texts.json`, per `schema --kind consolidations` and `schema --kind finding-texts`, with `reviewer` the reviewer whom the earlier run's report section names, and `validate` each. Take a finding's approved locations, condition, and weakness from the file from which the delivered findings were rendered, and drop a location's note rather than invent a field for it. When an approved text lacks a field that the schema requires, such as an attack path that the delivered finding omitted, take that field from the finding's lens wording, and list the row and the field at the checkpoint so that the reviewer can change it. Never write into the earlier run's directory.
2. Run `convert --run-dir {earlierRun} --out {run dir}/earlier-run --brief {absolute path of the brief}`, with `--consolidations` and `--finding-texts` for each file that you translated. [The helper reference](../_data/security-review/helper.md#commands) states what it refuses.

Then run `status --run-dir {predecessor}`: When `convert` refuses, or `status` fails or reports `sealed: false`, the earlier run cannot be the retest's predecessor, so name it as a conflict at the checkpoint below and halt there.

Halt at a checkpoint: Show the reconciled inputs, the conflicts, and the **Document** entries, and, after a conversion, the count of entries of each translated file, each field taken from the lens wording, and the findings that `convert` minted. When `allowFetch` is false, list each scanner that the preflight reports as `fetch-only`: Stage 1 records it as not run unless the reviewer installs it first. When the KB's `visibility` is `shared`, ask for the opt-in to write the run into it. A refusal of the opt-in stops the run. When **Reading depth** lists a term that asks for a risk-based read, ask whether to record a risk-based [reading depth](../_data/security-review/brief.md#inputs), and on a yes, add the decision and the reviewer's reason to **Reading depth**. Never record one without the reviewer's word. On approval, `clock` the end.

### Stage 1: Baseline

`clock` the start. Create the scratch tree with `mktemp -d "${TMPDIR:-/tmp}/assess-security.XXXXXX"`, outside the run directory, the KB, and the artifact directory, and pass the path that it prints:

1. `export --run-dir {run dir} --root {repository root} --commit {commit} --out {tree}/tree --purpose {purpose}`, with a `--scope` per scope path, an `--exclude` per glob, `--predecessor {predecessor}` only when `predecessor` is not null, and `--reveal-flagged` only when `revealFlagged` is true. It records the run's manifest in `records.jsonl`.
   When `inputs.md`'s **Reading depth** records the reviewer's choice of a risk-based depth, then run `reading-depth --run-dir {run dir} --depth risk-based --reason {reason} --reviewer {git config user.name}`.
2. `baseline --run-dir {run dir}`, with `--allow-fetch` only when `allowFetch` is true and `--semgrep-config` when one is set.
3. `pii-scan --run-dir {run dir}`, with a `--class` per protected class.
4. Write `flagged.txt` in the run directory: the tree-relative path of every gitleaks result inside the tree and every personal-data result, one per line, without duplicates.

Read the saved results under `baseline/`. Each entry of `baseline`'s `secrets` is a [notification trigger](#notification-triggers), whatever its disposition: An `out-of-scope` hit stays out of `flagged.txt` and stage 3, and is still reported; a personal-data result in a protected class is a trigger, and one outside the protected data stays a lead. Dismiss a lead only with `dispose-lead` and its reason.

**Visibility checkpoint.** When `pii-scan` reports `counts.visible` above 0, halt before `clock`ing the end: `show` would leave those matches visible to the agents, which would send them to the model provider. Name each entry of its `visible` by file, line, and class, never by value, and offer the choice in the action-items block:

1. Start a new run whose `--exclude` covers the files named.
2. Continue, which sends the matches to the model provider.
3. Stop the run.

Recommend the first. Never choose the second without the reviewer's word. Journal the reviewer's choice as a `ruling`. On the first or the third, this run ends here, with stage 1 open.

`clock` the end.

### Stage 2: Map

`clock` the start. Split the tree by runtime role, such as the client, the server, and a batch or pipeline layer; a scope with one role is one layer. Dispatch one {subagent:security-mapper} per layer, all in one message, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
tree: {tree}/tree
flagged: {run dir}/flagged.txt
layer: {one line naming the layer and what it holds}
output: {run dir}/map/{layer slug}.md
```

Merge the layer files into `map.md` under the brief's stage 2 headings, in order. Join each item marked `(crosses to …)` with its other half into one line that names both. Each entry under a mapper's **Notifications** is a notification trigger. `clock` the end.

### Stage 3: Lens passes

`clock` the start. For each lens, list the exported files that [Coverage](../_data/security-review/brief.md#coverage) counts and split them into batches by directory, in path order, of at most 3,000 lines each; split a directory over the cap in path order. Write each batch's paths, one per line, to `batches/{lens slug}-{nn}.txt`, where `{lens slug}` is the lens file's basename without `.md` and `{nn}` counts from `01`. Dispatch the {subagent:security-assessor} subagents in waves of up to five, one per batch, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
tree: {tree}/tree
flagged: {run dir}/flagged.txt
lens: {absolute path of the lens file}
categories: {comma-separated IDs, or all}
passing: {comma-separated IDs, or none}
batch: {run dir}/batches/{lens slug}-{nn}.txt
map: {run dir}/map.md
leads: {run dir}/baseline/
libraries: {the repository's installed-dependency directory, such as node_modules/, or none}
output: {run dir}/lenses/{lens slug}-{nn}.json
```

Never pass one lens's report, or anything learned from it, to another lens.

**A reply that lacks its `Phase:` line is a subagent stopped by its turn limit.** Resume it once, asking only for its output; on Claude Code, send it a message with `SendMessage`, addressed by the agent ID that its dispatch returned. When it still does not return, dispatch its batch again once, and otherwise record the batch as not reported in `notifications.md`.

After each wave, act on each entry under each reply's **Notifications**, then run `coverage --run-dir {run dir}`. In a rehearsal, or when `coverage` reports `readingDepth: risk-based`, the unread groups go to the queue. Otherwise, once the planned waves are done and `complete` is false, dispatch one further round of batches for the unread groups and run `coverage` again.

**Coverage checkpoint.** In a review whose `coverage` still reports `complete: false` and `readingDepth: full`, halt before `merge`, because `merge` runs once and refuses such a review with `incomplete-coverage`. Name each unread group with its count, and offer the choice:

1. Read the unread groups: Dispatch another round of batches for them, run `coverage`, and return to this checkpoint while `complete` is false.
2. Record a risk-based reading depth, with the reviewer's reason: Run `reading-depth --run-dir {run dir} --depth risk-based --reason {reason} --reviewer {git config user.name}`.

Recommend from the terms in `inputs.md` and the unread groups. Never choose the second option without the reviewer's word. Journal the reviewer's choice as a `ruling`.

**Trace closure.** Run `trace-input --run-dir {run dir}`, which groups the closable untraced flows and records each group's `name`, `input`, `batch`, and `output` in `run.json`. For each group, read the lens path, `categories`, and `passing` from its `input`, and dispatch one {subagent:security-assessor} in waves of up to five with the stage's dispatch block, in which `lens` is that lens path, `categories` is the group's, or `all` when it is null, `passing` is the group's, or `none` when it is empty, `batch` and `output` are the group's under the run directory, and one line is added:

```dispatch
flows: {run dir}/{input}
```

Handle a reply without its `Phase:` line as above; record a group that still does not report in `notifications.md`. A run without any group goes straight to `merge`.

Then run `merge --run-dir {run dir}`, adding `--skip-trace {name}` for each group recorded as not reported. `merge` refuses with `missing-trace-closure`, naming the groups, while a group lacks its report. Before the first `merge`, read the lens reports for findings at different locations that share a lens entry and propose the same fix, decide each such group by the brief's one-root-cause, one-fix test, pass each group that it joins as a `--join`, and journal a `ruling` for each, naming its findings, with the reason for the join. While `merge` reports `undecided-overlaps`, decide each group: `--join` the findings that describe one flaw with one fix, and `--keep-apart` the rest, then run `merge` again, and journal a `ruling` for each group, naming its findings, with the reason for the join or the separation. In a retest, run `match-input --run-dir {run dir}`, which writes `{run dir}/match-input.json` with the merged items and each finding of the earlier runs, with its status and its evidence. Write `{run dir}/match.json`, per `schema --kind match`, covering every unresolved finding, and judge by the flaw and the code rather than by the location, because a fix changes the code and moves its lines: Link each item that reports a finding's flaw to the finding, carry each finding that no item reports and that has a location in the export, at every location of it that you find in the current code, the primary location first, scored under the lens entry that its label names, and list each finding whose every location is outside the export as outside it. One item may link several findings, such as two IDs that the earlier report gave one flaw. Run `validate --kind match --file {run dir}/match.json`, then `match --run-dir {run dir} --file {run dir}/match.json`, and journal a `ruling` for each link and carry, naming the finding and the item, with its reason. [The helper reference](../_data/security-review/helper.md#commands) states what `match` refuses. A merged item whose severity is critical is a notification trigger when one of its source findings gives an attack path from an entry point on the map with high confidence; a dependency advisory alone is not. `clock` the end.

### Stage 4: Refutation

`clock` the start. Run `refuter-input --run-dir {run dir}`, then dispatch one {subagent:security-refuter} with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
tree: {tree}/tree
flagged: {run dir}/flagged.txt
input: {run dir}/refuter-input.json
libraries: {the installed-dependency directory, or none}
output: {run dir}/refutation.json
```

`clock` the end.

### Stage 5: Human review

`clock` the start, and run `queue --run-dir {run dir}` with a `--sensitive` for each file that the map's **Authentication** and **Authorization** headings name or that handles cryptography or secrets, and, in a rehearsal or a review at a risk-based depth, an `--unread-reason {directory}={reason}` for each group that `coverage` reports. The reason states whether the files went unread for a property of the files or for a choice that the run made.

Run `reading-guide-input --run-dir {run dir}`, which batches the sensitive files as stage 3 batches a lens. For each batch that its result lists, where `{nn}` is the batch's number, dispatch one {subagent:security-reading-guide}, in waves of up to five, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
tree: {tree}/tree
flagged: {run dir}/flagged.txt
input: {run dir}/reading-guides/batch-{nn}.json
libraries: {the installed-dependency directory, or none}
output: {run dir}/reading-guides/guide-{nn}.json
```

Treat a reply that lacks its `Phase:` line as at stage 3: Resume it once, and when it still does not return, dispatch its batch again once. `queue` refuses a batch whose guide does not exist, so a batch that still does not report stops the run here: Report it to the reviewer, and halt.

<!-- include: ../../_partials/security-code-spans.md / -->

Write `recommendations.json` with a recommendation for each row of `queue.json` other than a sensitive-code row, each with its reason, and a reading note in its `reading` list for each sensitive-code row: what the lenses found in the row's files. The reading guide says which parts to read, so the note does not repeat it. Never recommend a disposition for a sensitive-code row, because only the reviewer can attest that its files were read. Recommend `consolidated` for a finding that reports the same flaw as another finding row, with `into` naming each row that absorbs it, rather than `rejected`, as [the helper reference](../_data/security-review/helper.md#commands) states. `validate --kind recommendations --file {run dir}/recommendations.json`. A recommendation that changes a severity states, in its `condition`, what the severity depends on in words, such as which victim makes the impact high. Run `queue` again with the same flags, so that `queue.json` contains the recommendations, then run `challenge-input --run-dir {run dir}`. For each batch that its result lists, where `{nn}` is the batch's number, dispatch one {subagent:security-challenger}, in waves of up to five, with this block and nothing else composed into it:

```dispatch
brief: {absolute path of the brief}
run-dir: {run dir}
tree: {tree}/tree
flagged: {run dir}/flagged.txt
input: {run dir}/challenges/batch-{nn}.json
libraries: {the installed-dependency directory, or none}
output: {run dir}/challenges/challenge-{nn}.json
```

Treat a reply that lacks its `Phase:` line as at stage 3: Resume it once, and when it still does not return, dispatch its batch again once. `queue` refuses a batch whose challenge does not exist, so a batch that still does not report stops the run here: Report it to the reviewer, and halt.

Then run `queue` again with the same flags, give the reviewer the absolute path of `{run dir}/queue.html`, the result's `html`, to open in a browser, name the files of the result's `sensitiveFiles` in its order and ask the reviewer to read them and to name each file or row read in the reply, as the page's sensitive-code section states, and halt. Never publish the page or upload it anywhere: It describes weaknesses in the reviewed code, so it stays on the machine. When the reviewer cannot open a browser on the machine, show `queue.md`, which contains the same view.

**Assisted pass.** In the same halt, offer the [assisted pass](../_data/security-review/brief.md#5-human-review) for each sensitive-code row, in the order of `sensitiveFiles`. For a row that the reviewer takes it for, read the row's files in `{tree}/tree`, starting from each `decisions` and `reliedOnBy` range of their reading guides, and read each library on which a security decision rests in the installed-dependency directory, after checking that its installed version is the one that the lockfile pins. When the versions differ, or the library is not installed, state the point as a limit rather than rest a sound point on what you recall of the library. Present the row as one table under the heading `{row id}: {path}`, with the columns `Lines | Class | Decision`: one line per range and per further point, the class written `matches {row id}`, `new candidate`, `limit`, or `sound`, and a sound line's decision `none`. Write the table to `{run dir}/assisted-reading/{row id}.md` as you present it, and halt for the reviewer's decisions. A decision on a `matches` line goes into that finding row's disposition, an accepted candidate into an addition round's `findings`, and an accepted limit into its `limits`, as the next paragraphs state. Take the row's `read` line once the reviewer has decided every line. A row that the reviewer declines the pass for is read by the reviewer alone.

Take the reviewer's dispositions from the reply: "as recommended" accepts every recommendation that the reply does not override, and attests no sensitive file. Take each override line, `{ID} {disposition}: {reason}`, into a disposition with that reason; a `changed to L{n}×I{n}` line sets `likelihood` and `impact`, and an `if {condition}` before its colon sets `condition`, which is null without one, and a `consolidated into {ID}` line sets `into`. A finding that the reply calls a duplicate of another finding row takes `consolidated` into that row, not `rejected`. Take each `read` line of the reply, which names one or more sensitive-code row IDs or exported files separated by commas, such as `read C01, app/auth/session.ts`, into `dispositions.json`'s `read` list, one entry per ID or file, and never write a disposition for a sensitive-code row. A sensitive file that the reply does not name stays unread, and the report states it as not yet reviewed by a person. In a retest, take each follow-up row's outcome into `dispositions.json`'s `followUps` list, as [the helper reference](../_data/security-review/helper.md#follow-up-rows) states its entries: "as recommended" accepts each prefilled outcome, and you write an entry for each one that the reply accepts, with the prefill's reason. Ask for the outcome of each row that the page tags as needing one, unless the reply names it. A rejected link allows `fixed` and `false-positive`, and only the reviewer tells them apart. When one item links several findings, propose `duplicate-of` the finding whose flaw the item describes for the rest. Also in a retest, take each of `inputs.md`'s **Risk acceptances**, and each one that the reply states, into `dispositions.json`'s `acceptances` list, as [the helper reference](../_data/security-review/helper.md#follow-up-rows) states its entries. When neither states one, ask the reviewer once whether the client accepted the risk of an earlier finding, or withdrew an acceptance, since the earlier run's report. Never write an entry that the reviewer did not state, because the decision is the client's. Write `dispositions.json` with `reviewer` from `git config user.name`, and `validate --kind dispositions --file {run dir}/dispositions.json`.

When the reply raises a finding that no finding row reports, and `run.json` has a `briefVersion` of 25 or later, or a limit of the review, and it has a `briefVersion` of 26 or later, run an addition round before `rule`. Write `{run dir}/additions-{nn}.json`, where `{nn}` is the round's number, per `schema --kind additions`, with `reviewer` from `git config user.name`, each finding under the lens entry that fits its flaw, with the reviewer's reason, and each limit with its subject, its reason, the row whose reading raised it, and the reviewer's question for the client, when the reviewer states one; ask for the severity or a location that the reply does not state. `validate --kind additions --file {that file}`, then run `add --run-dir {run dir} --file {that file}`, whose refusals [the helper reference](../_data/security-review/helper.md#added-findings) states. When the result's `refuterInput` is null, the round has only limits: Run `queue` again with the same flags, and continue. Otherwise, dispatch one {subagent:security-refuter} with stage 4's block, its `input` and `output` set to `{run dir}/` followed by the result's `refuterInput` and `refutation`. Add a recommendation for each row of the result's `items` to `recommendations.json` and validate it, run `queue` again with the same flags, then run `challenge-input --run-dir {run dir}`, which batches only the new rows, dispatch a challenger for each batch that its result lists as above, and run `queue` again. Give the reviewer the page again for the new rows, and take their dispositions into `dispositions.json`.

In a run that writes records, one whose `run.json` has a `briefVersion` of 15 or later, run `rule --run-dir {run dir}`, which records each finding row's disposition as the reviewer's ruling on its observation, each `followUps` entry as a follow-up, each `acceptances` entry as an acceptance, and each entry of `finding-texts.json`, when it exists, as the finding's approved text, then run `queue` again with the same flags. Its page then lists, under **Before the seal**, each observation without a ruling, each follow-up row whose follow-up is missing or contradicts its observation's ruling, and, from `briefVersion` 24, each finding row without approved client-facing text, which `queue.json`'s `gaps` contains as `unruled`, `contradicting`, `missing`, and `untexted`. Put each entry of the first three to the reviewer, update `dispositions.json` with the answers, and run `rule` and `queue` again, until only `untexted` entries remain; then write the finding texts as the next paragraph states, and once the list is empty, run `seal --run-dir {run dir}`. When the reviewer changes a disposition or an outcome before the seal, rewrite `dispositions.json` and run `rule` again. `clock` the end.

Draft a text for each finding row that `untexted` names, where the row `M{nn}` reports the observation `O{nn}`: a `title` of at most 120 characters that names the consequence, a `description` of the flaw and what it exposes, an `attackPath`, a `fix`, and, from `briefVersion` 27, a `weakness`: the CWE that classifies the flaw and its name, chosen from the CWEs that the row's category details in the queue list for its lens entry, or another when none of them fits. Write for the client's reader rather than for the reviewer: Lead with the consequence, use plain words, and leave out lens labels, row IDs, and any other identifier that the client cannot resolve. Start from the row's lens wording and any rewording that the reviewer gave during this stage, and, for a row whose observation an `open` follow-up cites, from that finding's `text` in `status --run-dir {run dir}`, which is the earlier run's until this run records one, so that the wording changes only where the flaw did. Write the drafts to `{run dir}/finding-texts.md`, one section per row headed by its row ID, show the reviewer that document as one, and halt for the reply. Apply the reviewer's edits to the document, and on approval write `finding-texts.json` from it, with `reviewer` from `git config user.name`, per `schema --kind finding-texts`. `validate --kind finding-texts --file {run dir}/finding-texts.json`, then run `rule` and `queue` again. To change an approved text before the seal, edit `finding-texts.json` and run `rule` again, which records the new text in place of the old one.

### Stage 6: Report

`clock` the start, then:

1. Write `report-notes.json` in the run directory, per `schema --kind report-notes`: the overall risk and the executive summary, in plain language; one open question per unknown on which a final finding's severity depends, listing every finding that depends on it, which covers each finding whose condition is not null; the rating rule, when there are questions; for each tool that `run.json`'s baseline records as not run, and each test not run, the engagement term that excluded it, from `inputs.md`'s **Conflicts** and the notes that it lists; the recommendations; from `briefVersion` 27, the `themes`, each a root cause, the final findings that it explains, and the fix that resolves them together, with every final finding in exactly one theme, and for each limit in `limitations.other` and, by its `L{nn}` ID in `limitations.recorded`, each limit that `queue.json`'s `limits` lists, the `area` of the system that it concerns, the `findings` whose verdict depends on it, and who can answer it (`answeredBy`), with the reason restated in the client's terms where the recorded one is not; when the engagement defines a deliverable format, one `sections` entry per item that it requires and that no block of the template provides, with the term that requires it; and, from `briefVersion` 28, the `document` of the deliverable's cover: the `client`, `system`, and `classification` from `inputs.md`'s **Document**, `preparedBy` from `git config user.name`, today's `date`, the `version`, and the `history`, which has one entry for a first issue and, in a later issue, the earlier notes' entries and one more. In a retest, take the findings from `status --run-dir {run dir}`: Rate the overall risk from those whose `status` is `open` or `not-retested` alone, whether or not the client accepted their risk, and name each finding in a question by its `finding` ID in that result, not by the queue row that reports it.
2. `validate --kind report-notes --file {run dir}/report-notes.json`.
3. Resolve the template: `report-templates/{name}.md` beside the brief for `default` or `interim`, as an absolute path, and otherwise the path that `inputs.md`'s `reportTemplate` names. When the engagement defines a deliverable format, write `report-template.md` in the run directory from that template, keeping its frontmatter: Apply the engagement's order, keep every directive unless the engagement excludes its section, and add a `<!-- report:section {key} -->` directive for each `sections` entry, directly after the section's heading line, which the deliverable takes as the section's heading. To meet a page budget, use each block's condensed form, `detailed-findings condensed` included, with the full `detailed-findings` after it in an appendix. Write fixed prose only for an item that needs no checking, such as the client's boilerplate. Of the template's fixed prose, the deliverable shows the disclaimer alone, so write an item that the client must receive as a `sections` entry. When the budget still cannot be met, keep every required item and tell the reviewer by how much the report exceeds it.
4. Run `report --run-dir {run dir} --template {template}`, with the derived template when step 3 wrote one. In a retest, it refuses with `unsealed-run` until stage 5's `seal` has run. From `briefVersion` 24, it refuses with `missing-finding-texts` while a finding that this run reports lacks its approved text: Return to stage 5's finding texts for the findings that it names. From `briefVersion` 27, it refuses with `invalid-input` a text without a weakness, notes without themes or with a final finding in none, and a limit without its client-facing fields, and from `briefVersion` 28, notes without a `document`: Return to stage 5's finding texts, or to step 1, for what the message names. Besides the report and its SARIF log, it writes the deliverable, `deliverable.html`, and prints it to `deliverable.pdf` with the machine's Chrome-family browser; pass `--chrome {path}` when the preflight took one. Run it outside the sandbox, which refuses the sockets that the browser creates at start: The print then fails, and `report` writes everything but the PDF.
5. Show the reviewer each block of the result's `omittedBlocks` with the engagement term that excluded it. When the reviewer wants a dropped section back, add its directive to `report-template.md` and run `report` again, which replaces the report and the deliverable.
6. When the engagement sets a page budget and the result's `deliverableFiles.pdf.pages` exceeds it, tell the reviewer by how many pages the PDF exceeds the budget. A block's condensed form shortens `report.md` and leaves the PDF as it is.
7. Run `check-deliverable --run-dir {run dir}`, unless the result's `deliverableFiles` has a `reason` in place of both files. For each entry of its `problems`, fix `report-notes.json`, or `report-template.md` for a block, and run `report` and `check-deliverable` again, or, when you judge the problem mistaken, such as a process word that names the client's own system, journal a `ruling` with the subject `deliverable:{kind}:{where}` and its reason, and put the problem to the reviewer at the approval below. [The helper reference](../_data/security-review/helper.md#deliverable-check) states each kind. Fix the cause of an `unreadable` problem rather than put it to the reviewer, and never put a problem that you have not judged mistaken.
8. **Deliverable review.** Once step 7 leaves no problem without a fix or a `ruling`, and when `deliverable-review/review.json` does not exist, write `{run dir}/deliverable-review/notes.txt` with one line per note of `inputs.md`'s **Notes read**, as an absolute path, resolving a relative path against the KB's `kb.path`, and empty for a run without a KB. Then dispatch one {subagent:security-deliverable-reviewer} with this block and nothing else composed into it:

   ```dispatch
   brief: {absolute path of the brief}
   run-dir: {run dir}
   tree: {tree}/tree
   flagged: {run dir}/flagged.txt
   text: {run dir}/deliverable-review/text.md
   check: {run dir}/deliverable-review/check.json
   notes: {run dir}/deliverable-review/notes.txt
   libraries: {the installed-dependency directory, or none}
   output: {run dir}/deliverable-review/review.json
   ```

   Treat a reply that lacks its `Phase:` line as at stage 3: Resume it once, and when it still does not return, dispatch it again once; when it still does not report, tell the reviewer, and halt. The subagent reviews the deliverable once per run: Never dispatch it for a run whose `review.json` exists, and never validate that file again, because a change below rewrites the text that its quotes come from.

   Take the reviewer through the report. Show each point that does not have a `ruling` of the subject `deliverable-review:{id}` in `journal.md`, in one list: its ID, its `quote`, or for a null one what it asks about, the field of `report-notes.json` or the block of `report-template.md` that the quote comes from, naming each field when it spans two, its `concern`, its `suggestion`, and the decision that it needs. Halt for the reviewer's answer to each point by its ID. For each answer, apply the change that the reviewer decided on, if any, then journal a `ruling` with the subject `deliverable-review:{id}` and a note that states the decision: kept, with the reason, or changed, with what changed. When an answer changed the notes or the template, run `report` again and return to step 7, which checks the deliverable again; a problem that the check then raises goes to the reviewer at the approval. When every point has a ruling, continue at the approval.

9. **Approval.** Give the reviewer the run directory, the paths of `deliverable.pdf` and `deliverable.html`, the deliverable that the client receives, with the PDF's page count, the report's path, the path of `report.sarif`, the SARIF log of the final findings, the path of `journal.md`, one line of counts (findings confirmed or changed, findings rejected, findings that the seal minted, sensitive files read of those queued, and other rows), each notification trigger of the run from `notifications.md`, and the deletion paths that `inputs.md`'s **Preflight** lists, which the end-of-engagement deletion covers. When the result's `deliverableFiles` has a `reason` in place of the PDF or of both files, give that reason. When the result's `sarif.provenance` is false, say that the SARIF log does not name the reviewed repository, because its `origin` remote could not be read. Give the check's `passed`, each `skipped` block, each problem that you put to the reviewer, with its `where` and `found`, and the count of the review's points with the decision on each, and halt for the reviewer's approval of the deliverable. Journal the reviewer's decision on each such problem as a `ruling` with the same subject; a decision to change the text returns to step 7. Do not offer a closing post or a ticket close.

On the reviewer's approval, `clock` the end. Then remove the scratch tree that stage 1 created, because the exported tree can contain the reviewed repository's secrets.

**Record the run.** When `inputs.md`'s `purpose` is `rehearsal`, or its `kb` is not null, do not record the run, and say why in one line: A rehearsal does not deliver its findings, and the store's remote lies outside an engagement's terms. Otherwise record the run in the store of assessment runs, once for each path of `inputs.md`'s `scope`, whatever its `exclude` globs removed from the path:

```bash
node {harness_home_dir}/scripts/assessment-runs.mjs record --kind security --repository {owner/name} \
  --scope {path} --commit {sha} --ticket {ticket} --findings {run dir}/report.md --findings-count {final findings}
```

- `--repository`: `nameWithOwner` from `gh repo view --json nameWithOwner`.
- `--scope`: the path, as one repository-relative path without a leading `./` or a trailing `/`, or `.` for the whole repository.
- `--commit`: the full SHA of `inputs.md`'s `commit`, from `git rev-parse {commit}`.
- `--ticket`: `ticket_url` from step 1, else `ticket_ref`, else the ticket ID that {skill:save-artifact} generated when `ticket_dir` was null.
- `--findings-count`: the count of `findings` in the last `report` result, the report's final findings.

<!-- include: ../_partials/assessment-record-failures.md / -->

Then run {skill:review-skill-run} with `--skill assess-security --exclude "the reviewed codebase: its names, paths, code, and findings"`.

## Journal

The helper journals each command that changes the run, in `journal.jsonl` and `journal.md` in the run directory. Journal each of your own actions as it happens, with `journal --run-dir {run dir} --type {type} --note {note}` and a `--subject` for each item ID, result ID, or `file:line` that it concerns:

- `ruling`: each judgment that decides an output, such as a stage 0 conflict and the side that won, a personal-data result judged inside or outside the protected data, a merge group, the reviewer's choice at the visibility checkpoint, and the reviewer's choice at the coverage checkpoint.
- `notice-sent`: each notice of a notification trigger, as step 2 below sends it.
- `notice-withdrawn`: a notice that a later stage shows to be mistaken, with the reason.
- `client-notified`: each notice to the client that the reviewer reports having sent.
- `correction`: each correction of an output that the run had written, such as `map.md` or `notifications.md`.

Name a secret or an item of personal data by its location in the subjects, and never write its value in the note. `journal` refuses a note that contains one with `sensitive-note`; restate the note by location.

## Notification triggers

A notification trigger is each case that the brief's "Notification triggers" section names, found at any stage. A trigger is a finding to report, never a reason to stop, pause, or end the review:

1. Append it to `notifications.md` in the run directory as `- stage {n}: {secret | credential | personal data | critical finding}, {file}:{line}, {class or item ID}`. For an entry of `secrets`, the ID is its result ID; omit `:{line}` when `startLine` is null. Follow the location of a history hit, one whose `detail` starts with `history`, with ` at {commit}`, or with ` at an unknown commit` when its `commit` is null; a tree hit, whose `detail` is `tree`, takes neither.
2. Notify the reviewer at once with `PushNotification`, naming the stage, the kind, and the location as the record states it; load the tool with ToolSearch when it is deferred. When the tool is not available, state the trigger in the chat.
3. Journal the notice as `notice-sent`, with the location and the ID as subjects.
4. Continue the run without waiting for a reply.

Never write the value, in `notifications.md`, the notice, the chat, or any other output. The run waits for the reviewer only where this skill names a checkpoint: the preflight, stage 0, stage 1's visibility checkpoint, stage 3's coverage checkpoint, stage 5, and stage 6's walk-through and approval.

## Resume

Parse the YAML block of `inputs.md`, in which a `termsKb` that an older run did not record is null, a `revealFlagged` that it did not record is false, a `reportTemplate` that it did not record is `default`, an `earlierRun` that it did not record is null, and a `predecessor` that it did not record is its `earlierRun`, and read `run.json`, `map.md`, and `notifications.md`, or `stops.md` in a run that began before notification triggers replaced stops. Continue at the first stage in `run.json`'s `stages` that does not have an `end`: A stage 0 without one returns to its checkpoint; a stage 1 without one, whose personal-data tool in `run.json` records `counts.visible` above 0, returns to the visibility checkpoint without running any stage 1 step again, reading the locations from the results in `baseline/personal-data.json` whose `detail` is `visible in show`; a stage 3 without one, in a review whose `run.json` has neither a `merge` nor a risk-based `readingDepth`, runs `coverage` and returns to the coverage checkpoint while `complete` is false; a stage 3 whose `run.json` has a `traceInput` and no `merge` dispatches each group whose `output` does not exist, then runs `merge`, and in a retest continues at `match-input`; in a retest, a stage 3 without one whose `run.json` has a `merge` and no `match` resumes at `match-input` when `run.json` has no `matchInput` section, at writing `match.json` when that file does not exist, and otherwise at `validate --kind match` and `match`; a stage 5 without one, other than one in a run that writes records and has `dispositions.json`, resumes at its first step whose output does not exist, among the `queue` section of `run.json`, its `readingGuideInput` section, each recorded batch's guide, `recommendations.json`, the `challengeInput` section, and each recorded batch's challenge, then runs `queue` again, gives the reviewer the path of `queue.html` as stage 5 does, and waits for the dispositions; and that other stage 5 resumes at `rule`, then follows stage 5's steps to the seal, when `status` reports `sealed: false`, returning to the finding texts, from `finding-texts.md` when it exists, once `queue.json`'s `gaps` lists only `untexted` entries, and only `clock`s the end when it reports `sealed: true`. A stage 5 whose `run.json` `additions` section names a round whose `refutation` is not null and does not exist resumes at that round's refuter, and one whose `queue.json` has a finding row with an `added` item and a null `challenge` resumes at its round's `challenge-input` when no recorded batch contains the row, and otherwise at that batch's challenger. A stage 6 without an `end` whose `run.json` has `report.deliverable.html` resumes at `check-deliverable` when `deliverable-review/check.json` does not exist or its `html.sha256` is not the SHA-256 of the current `deliverable.html`, at step 7's fixes when the check has a problem without a `ruling` of its subject in `journal.md`, at step 8's dispatch when `deliverable-review/review.json` does not exist, at step 8's walk-through when the review has a point without a `ruling` of its subject, running `report` again and returning to step 7 after it whether or not its answers change anything, and otherwise runs `report` and `check-deliverable` again, because a stop after a change and before `report` leaves `deliverable.html` behind the notes, and continues at step 7, putting each problem with a `ruling` to the reviewer again at the approval. When `run.json` names an export whose directory no longer exists, report that the run cannot resume and that a new run is needed. The journal continues from the resumed command; never journal an earlier action that it does not contain.

<!-- include: ../_partials/action-items.md / -->
