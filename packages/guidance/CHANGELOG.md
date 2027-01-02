# Changelog

All notable changes to this project will be documented in this file.

## 0.21.0 — 2027-01-02

### 🎉 Features

- Adds the `assessment-runs.mjs` helper, whose `record` subcommand writes an assessment run as a new JSON file in the git store named by the global preference `assessment_records.store`, then commits and pushes that file alone. (#692)
- Adds a step to `assess-code-health` that records the run through `assessment-runs.mjs record` and reports a failed or unpushed record in one line without stopping the skill. (#692)
- Adds the `rank` subcommand to `assessment-runs.mjs`, which scores each scope of the clones read from stdin by the highest ratio of a signal to its threshold and lists the scopes by how far each is past due, with never-assessed scopes first and a scope set apart when an open ticket already schedules its run or its last run's triage is still open. (#693)
- Adds an `assessment-policy.json` to the `assess-code-health` skill, which declares the `code-health` kind for `rank` with thresholds of 180 days for `age`, 0.25 of a scope's lines for `churn`, and 1 changed rulebook for `rulebook-versions`. (#693)
- Adds the `assessment_records.thresholds` global preference, which replaces a threshold declared by a kind's policy on one machine, as `{kind}.{signal}` set to a number above 0. (#693)
- Makes `assessment-runs rank` report a recorded scope that git renamed at the directory that received more than half of the scope's files, rather than as missing, with the table naming the earlier path as `(recorded at {path})` and with an open ticket for that path counted as pending. (#697)
- Adds a step to `assess-security` that records an approved review in the store of assessment runs, with one record for each scope path, and that skips a rehearsal and a review made for an engagement's KB. (#700)
- Adds a step to `assess-usability` that records each run in the store of assessment runs, with the assessed commit, the served targets, and the files that deliver the accessibility and visual-design rulebooks that its lenses read. (#700)
- Ships an `assessment-policy.json` in `assess-security` and in `assess-usability`, which `rank` uses to rank security reviews on age, churn, and changed watched files, and usability assessments on age, churn, and changed rulebook versions. (#700)
- Adds the `watched-files` signal to assessment policies, which counts the files inside a scope that its required `include` globs match and that changed since the assessed commit, and names the first five of them. (#700)
- Adds the `recorded` inventory to assessment policies, with which `rank` lists only the scopes that have records in the store rather than listing every unassessed repository as never assessed. (#700)
- Adds a `code` to every warning in `assessment-runs rank --json`, taken from a closed set that `rank --help` lists with each code's effect, which is `unsafe` when an entry that the warning concerns may be pending or gated, or `informational` otherwise. (#701)
- Adds a `skill` field to each entry of `assessment-runs rank --json`, copied from the policy of the entry's kind, which a ticket filer reads to write the `Run` line without looking up the policy. (#701)
- Adds the `revise-prose probe` command and a `prose` assessment policy that points `rank` at it, so that `rank` ranks a repository as due for a prose sweep when its `.agents/revise-prose.yaml` record lacks a versioned rule at that rule's current version or covers the rule under narrower roots than the record's widest ones. (#703)
- Moves the probe contract to version 2, in which each probed scope reports its `lastRun` (a time and an optional ticket) separately from an optional ledger `lastRecord`, and adds `lastRun` to each entry of `rank --json`, whose `lastRecord` is null when the entry's probe does not read the ledger. (#703)
- Adds a top-level `--help` to the `revise-prose` helper that lists its `detect`, `record`, and `probe` commands. (#703)
- Adds a `streamline` kind to the assessment ledger's `rank` command, which ranks each file that a `streamline-guidance` review recorded by how far its deployed bytes have grown since that review and treats 25% growth as due. (#704)

### 🐛 Bug fixes

- Fixes the issue that `rank --help` named the threshold override as `assessment_records.store.thresholds`, a key that the preferences do not read, instead of `assessment_records.thresholds`. (#697)
- Fixes the issue that `assessment-runs rank` failed with `EAGAIN` when it read its clone list from a pipe whose writer had not finished writing. (#698)

### ♻️ Refactoring

- Removes the type annotations that `@typescript-eslint/no-unnecessary-type-annotations` reports, each of which declared the type that TypeScript already infers. (#706)

## 0.20.0 — 2027-01-01

### 🎉 Features

- Adds a rule to the `williamthorsen-ticketing-preferences` rulebook that assigns a new package's or repository's design doc to its scaffold ticket when the design can already be written at filing time, so that reviewers can comment on the design in the scaffold's pull request before any of it is implemented. (#651)
- Extends `kb-retrieve` to return assertion candidates from the records of a memex-layout store, and resolves supersession in a memex store from the `supersedes` field of the successor record. (#660)
- Extends `kb-retrieve-events` to return event candidates from the observation records of either store layout, which take the summary from the record's title and `capturedAt` from its creation time. (#660)
- Adds store-health warnings to the `warnings` output of both skills, which name a store that could not be opened and a file in a store's records folders that is not a readable record. (#660)
- Lets the `lesson-clusters` and `curate-feedback` skill helpers and the `select-lede-exemplars` script read a knowledge store in `kb`'s `memex` layout as well as in the legacy layout, which they previously read by listing its `content/events/` directory. (#662)
- Extends `kb-curate`'s verification and supersede checks to memex-layout stores, reporting an assertion that the store's reader cannot read as `assertion.unreadable`. (#663)
- Extends `kb-add`'s survey to count the folders of a memex-layout store, and stops a legacy store's `targets`, `exclude`, and git-ignore settings from narrowing the count. (#663)
- Extends the ingestion status read by `ingest-correspondence` to memex-layout stores and adds a `problems` list of the assertion files that the store's reader could not read; while that list is not empty, the skill skips every `uncited` and `partial` message. (#663)
- Makes `capture-event`, `capture-lede-decision`, and `kb-update-events` write through `@williamthorsen/kb` in the layout of each store, under `records/observations/` in a memex store and under `content/events/` in a legacy store, for new captures, for `capture-event --amend`, and for the curatorial edits of `kb-update-events`. (#669)
- Names the memex record type and fields, such as `observation`, `title`, and `created-at`, in the instructions of the observation skills, such as `capture-event` and `kb-retrieve-events`, which keep the legacy terms only where they describe the legacy layout. (#669)
- Extends `kb-edit`'s single-note operations and `--add-addressed-by` to write a memex store through `kb`'s `updateAssertion`, and keeps the existing rewrite for a legacy store. (#672)
- Changes `kb-edit --supersede-with` in a memex store to set the new record's `supersedes` to the old record's filename stem and leave the old record unchanged. (#672)
- Changes the records in `kb-edit`'s JSON output to `kb`'s layout-independent model, which names the dates `createdAt`, `updatedAt`, and `verifiedAt` and puts `superseded-by` in `extra`. (#672)
- Adds tag canonicalization in a memex store to `kb-curate --apply`, which writes the canonical tags of each assertion and observation that has a tag-alias finding, and reports any other record as a fix with `ok: false` that it did not write. (#673)
- Makes the `kb-add` and `ingest-correspondence` skills write a new assertion in the layout of the target KB, which in a memex KB is a `<slug>--<ULID>.md` file under `records/assertions/` whose `sources` list cites other records as typed references. (#676)
- Changes the `record` that `kb-add` and `ingest-correspondence` return on success to `kb`'s layout-independent model, with fields such as `createdAt` and `verifiedAt` in place of `created` and `lastVerified`, and `path` relative to the KB's root. (#676)
- Moves the `create` and `close` commands of `manage-jira-ticket` from `acli` to `twg`, which passes the ticket's site with each call, so that filing or closing a work item on one Jira site no longer requires switching the active site that every other session on the machine shares. (#682)
- Changes `manage-jira-ticket check-site` to report whether the `twg` token reaches the ticket's site, and to name the command that fixes a missing sign-in, unrecorded consent, or a site that the token cannot reach. (#682)
- Makes `manage-jira-ticket close` turn the task lists in a closing comment into plain bullets before `twg` creates the comment, because `twg` creates the comment from Markdown and does not convert task lists. (#682)
- Adds the `update` and `comment` subcommands to `manage-jira-ticket.mjs`: `update` replaces a work item's description with ADF converted from a Markdown file, and `comment` posts a Markdown file as a comment unless an existing comment already opens with its first line. (#683)
- Switches `update-jira-ticket`, `create-jira-ticket`, the Jira platform document, and the other skills that call Jira from `acli` to `twg`, ranks `twg` ahead of the connected Jira tools, and replaces the `acli jira auth switch` warning with the `twg login --site {site}` step that the guidance names when the token does not reach a ticket's site. (#683)

### 🐛 Bug fixes

- Fixes the issue that `kb-retrieve` could not follow a legacy `superseded-by` reference written relative to the store root (`content/...`), which is the form that kb's own writers write. (#660)
- Fixes the issue that `kb-curate` reported both halves of a pair recorded by `kb`'s `supersedeAssertion` as `supersede.dangling`, because it resolved their store-relative references against the note's directory rather than the store root. (#663)
- Fixes the issue that `capture-event` and `kb-add` accepted a write into a memex store whose `store.yaml` declares it `shared` without `--shared`, because the guard read the visibility only from `.kb/config.yaml`. (#670)
- Fixes the issue that the `kb-add` survey and its list of knowledge bases reported a memex store's `scope` as undeclared and its `visibility` as `private`, by reading both from `store.yaml` while still reading `kind` and `repo` from `.kb/config.yaml`. (#670)
- Fixes the issue that `kb-retrieve` and `kb-retrieve-events` ignored the visibility declared in a memex store's `store.yaml` when they listed the private stores that a recall did not search. (#670)
- Fixes the issue that `kb-curate --apply` ran the legacy tag fix and the path-only wikilink rewrite in a memex store, whose wikilinks name filename stems rather than paths. (#673)
- Fixes the issue that `kb-retrieve` and `kb-retrieve-events` described recall as limited to the files that a store's `targets`/`exclude` select, whereas their helpers search every Markdown file outside `.kb/` and keep the hits that the store's reader lists as assertions or observations. (#677)
- Fixes the issue that `create-ticket` printed `Remote ticket created:` with the local fallback ID after the no-remote fallback, which reported a remote ticket that had never been created. (#684)

### 📦 Dependencies

- Upgrades `@williamthorsen/kb` from 0.18.0 to 0.20.0 in the bundled KB skill helpers and raises `engines.node` in both manifests, along with the Node prerequisite of the KB skills, to `>=24.16.0`, the floor that kb requires. (#656)
- Upgrades `@williamthorsen/kb` from 0.21.1 to 0.22.0 and moves the citation count of the `ingest-correspondence` skill to the typed `sources` field, counting only the sources that name a record, because with `extra.sources` the skill reports every cited message as uncited. (#675)

## 0.19.0 — 2026-12-28

### 🎉 Features

- Adds a docked mode to the demo band written by `index-prototypes.mjs band`, which in a window at least 64rem wide with a fine pointer shows the prototype in a frame beside a band panel that a splitter resizes and a Demo band toggle hides, and falls back to the band at the top of the page in other windows, with `?demo-band=top`, or when the framed copy does not answer within 3 seconds. (#633)
- Adds `?demo-band=frame`, which shows a prototype page without its band, and makes the `index-prototypes` skill take each screenshot and run the copy probe on that bare page, which keeps the band out of both. (#633)
- Directs the builder and the refiner of a prototype page to put the page's script, `window.demoHooks` included, at the end of `<body>`, because a docked page runs a script in `<head>`, deferred and module scripts included, in both the shell and the framed copy. (#633)
- Styles the band's Notes toggle as a disclosure control, with a chevron that points right when the notes are closed and down when they are open. (#633)
- Adds rules to the `testing-conventions` skill that a fake reads stdin only when the call under test pipes input, keyed on an argument such as `--body-file -`, and that a test whose subject reads stdin supplies that input itself rather than inheriting the test runner's stdin. (#637)
- Adds a "Running with stdin held open" section to the `testing-conventions` skill, which directs the agent to run the affected tests under a timeout with stdin open and empty, through a redirect such as `< <(sleep 120)` rather than a pipeline, before committing a change to a fake or to code that may read stdin. (#637)
- States in the `codeassembly-content-specification` rulebook that a required `{skill:<slug>}` or `{subagent:<slug>}` token in a support-entry section is an edge of each rulebook, skill, or subagent that links the section by fragment, which `sync` deploys with that host without a `dependencies:` entry. (#639)
- Adds a "Present what you recorded" rule to the `option-format` partial, which directs a report, a checkpoint, or a next-steps menu that refers to decisions recorded in an artifact to state each one in the conversation with its one-line reason, listing the decisions that await approval first. (#640)
- Extends the checkpoints and completion reports of the `plan`, `design-and-plan`, and `implement-plan` skills to direct the agent to state each decision that it took with its reason, rather than point to the plan artifact or a commit body. (#640)
- Adds a "Before production" section to `design-priorities.md`, which states that below `production` maturity the cost of a rename or a migration is at most a tiebreaker between correctness-equivalent options, that the design does not support state that only an unreleased version wrote, and that the cost counts again only for a dependent outside the change, such as a published API or a released command. (#646)
- Adds a "Change cost" check to the `plan-reviewer` subagent, which flags a task in a project below `production` maturity that keeps a name, a shape, or compatibility support against a better design without naming a dependent outside the change. (#646)
- Extends the sweep in the `action-items` partial and its doctrine to a defect, a gap, a skipped step, or follow-up work that a draft mentions, directing that each one take a fix made in the turn when the turn may change files, a proposed ticket, or an ask in the action-items block. (#648)

### 🐛 Bug fixes

- Fixes the issue that the script template and the `functions/` example in the `shell-conventions` rulebook marked `PROG` and `repo_dir` `readonly` in the same statement that assigns a command substitution, which masks the substitution's exit status and triggers shellcheck's SC2155 finding. (#645)
- Fixes the issue that the Handoffs section of `williamthorsen-collaboration-preferences`, the action-items sweep, and the plan template did not state that a step in a web page, a web form, or a web console, such as a screenshot, a console setup, or token creation, is the agent's to perform through a CLI, an API, or the debug browser, with at most the sign-in left as the ask. (#647)
- Fixes the issue that `williamthorsen-workflow-preferences`, the action-items rule, and `create-ticket` left an agent free to offer to implement work outside the session's own ticket, or to create or start its branch or worktree, rather than only to file its ticket and name `start-ticket`. (#649)

## 0.18.0 — 2026-12-26

### 🎉 Features

- Adds a client report to `assess-customer-insights`, whose stage 6 now also renders `client-report.html`, a static page that prints to PDF and answers each research question in plain words from the same findings and report notes as `report.md`. (#609)
- Requires a `meaning` on each finding of `assess-customer-insights`, a restatement of the claim in plain words with the base of each figure, which the review queue, the internal report, and the client report show first under the finding, and raises the customer-insights brief to version 6, under which the skill does not resume a run recorded under version 5. (#612)
- Adds `meaning` to the fields that a recommendation or a disposition of `assess-customer-insights` can change, and makes the helper refuse an entry that restates a claim without restating its meaning. (#612)
- Documents custom report sections in stage 6 of `assess-customer-insights`: the `sections` key of `report-notes.json`, the `<!-- report:section {key} -->` directive, and the run's own copies of the two report templates, for a deliverable that is not a finding. (#612)
- Adds the "Problems and needs" lens and the support domain profile to `assess-customer-insights`, with which a run reports the problems, tasks, and requests coded in a support source's theme file per feature area, as findings that count conversations and quote the theme's checked excerpts. (#611)
- Makes the `merge` and `report` commands of the `assess-customer-insights` helper protect customers' personal data: `report` refuses to quote an excerpt until `dispositions.json` records the developer's review of the excerpts for a person's name, and both commands refuse a text that matches a personal-data class. (#611)
- Adds a `coded-themes` block to the `assess-customer-insights` report, which states how each support source was sampled and coded, the customer conversations on which every count is based, and the agreement between the two model passes that coded them. (#611)
- Makes stage 0 of `assess-customer-insights` ask for every input that the ticket lacks at one checkpoint, which also shows the coverage, the classifications, the feature areas, and the test-account counts, and makes the helper's `clock --stage 0 --event end` refuse with `pending-inputs` while an input is unanswered. (#613)
- Adds an evaluation of the ticket's research questions to stage 0 of `assess-customer-insights`, which proposes a rewording of each question that the sources cannot answer or that counts records, and a question for each topic that a source can answer and the ticket does not ask, and changes a question only on the developer's decision. (#613)
- Adds `deliverables` to the `inputs.md` of `assess-customer-insights`, which lists what the ticket asks for other than findings, such as an inventory of the plans on sale, and makes stage 1 ask each source whose domain records a deliverable's data for it under the reserved `DLV` ID prefix. (#613)
- Adds `messageLimit` to each relay source in the `inputs.md` of `assess-customer-insights`, which records the longest message that the source accepts, in characters, or `null` for a source without a limit, and which stage 0 asks the developer to state. (#613)
- Adds tables to the answers of `assess-customer-insights`: Stage 2 transcribes each table of an answer whole, and a finding can cite a table, one of its rows or columns, or one cell. (#614)
- Accepts a unit other than customers, users, conversations, or an amount, such as `subscriptions`, as `counts: other` with a `unit` on a figure, a table, and a finding's metric, and makes `check-answers` flag a figure whose stated unit differs from the expected one. (#614)
- Permits a new question in a later round of `assess-customer-insights` when an answer shows that an entry's question missed a split on which a research question depends, and shows each such question as new at the round's checkpoint. (#614)
- Adds the `check-lenses` helper command, which lists the entries that a lens could not test although the run routed them to a source, and makes the skill halt before the merge until the developer returns to collection or accepts the entries as untested, which the report then lists among its limitations. (#614)
- Makes `merge` refuse evidence that names a figure, a table, a row, or a column absent from the cited answer. (#614)
- Extends the `assess-customer-insights` skill to code each support-conversation export, a file source whose format is `intercom-conversations`, into themes: The skill prepares the conversations, shows the drafted codebook to the developer for correction before coding starts, and dispatches two coders on different fixed models. (#617)
- Changes `assess-customer-insights` to render each relay-source question plan as messages within the source's recorded message limit, with the plan's shared terms stated once in the first message and a one-line reminder of them at the start of each later one. (#618)
- Narrows the `fix` work type in the `commit-conventions` and `checkout-conventions` rulebooks to a defect in the repository's own content, excluding a failure caused by the environment, such as a dependency or tool that a machine has not installed, and raises the rulebooks to versions 15 and 3. (#624)
- Adds rules and checklist lines to the `visual-design-conventions` rulebook for action rank, with at most one filled primary action per form and destructive actions set apart, a bounded container for each independent group of controls, a mark on every exceptional state and a neutral mark for a kind or a stage, one shape for every tag on a page, hover colours derived from each control's own colour, category hues that can be told apart, icon alignment with the first line of wrapping text, and capped or truncated text that leaves its container partly empty. (#625)
- Requires the browser checks in `accessibility-conventions` and `visual-design-conventions` to start from an inventory of what the view renders, adds screenshots at 1920 and 360 CSS pixels to the visual-design check, and makes each check end in a per-item record, without which a report counts the check as not run. (#625)
- Extends the `Input` rule of `accessibility-conventions` to offer a choice among more options than a row shows at a glance as a multi-select menu or a combobox rather than a row of chips. (#625)
- Adds a "Type weight" section to the `williamthorsen-visual-design-preferences` rulebook, which sets content in a regular weight with medium as the usual ceiling and shows emphasis through colour, a border, or an underline rather than a heavier weight. (#625)
- Makes `plan`, `design-and-plan`, `implement-plan`, `prepare-prototype-brief`, `review-branch`, and `review-criteria` ask for the rank of each action and the group of controls that contains it, and report the record that ends each browser check, or the views and elements that an unrun check would have covered. (#625)
- Declares an `interface-preferences` guidance hook in the skills and the `prototype-builder` subagent that plan, build, or review an interface, and adds hook delivery to `williamthorsen-visual-design-preferences`, so that a machine can bind that rulebook into them. (#625)
- Classifies a call to a live agent or model as spend rather than verification in the `williamthorsen-collaboration-preferences` rulebook and in the option-format, action-items, plan-template, and `implement-plan` guidance, which directs the agent to state the run count and get the developer's approval before the call and before each repeat or added run, while unit tests, lint, type checks, and stubbed runs stay free to run. (#626)
- Stops `review-branch` from recommending "Implement directly and commit" for a finding whose fix only sampling a live agent or model can verify, such as a change to a prompt's or a skill's behavior, and has `review-criteria` direct such a finding to name the check and its run count rather than run it. (#626)
- Adds a second-source comparison to the refutation stage of the `assess-customer-insights` skill, in which the refuter compares each finding with the sources that the finding does not cite, along a shared feature area, period, or plan, and records that a second source supports it, contradicts it, which disputes the finding, or cannot test it. (#627)
- Shows each finding's second-source result in the review queue, the internal report, and the client report of `assess-customer-insights`, and defines the client report's three phrases in its appendix, among them "Not tested against a second source", which does not mark a weaker finding. (#627)
- Declares the `derive-session-context` helper under `support:` in `codeassembly-content.yaml`, so that `codeassembly sync` delivers the helper that `resolve-frontmatter.sh` runs whatever content a machine deploys. (#631)
- Adds a "Support files" section to `codeassembly-content-specification`, which states which support files `sync` delivers and directs a content root to declare under `support:` any file that code reads or runs by a path that the code builds. (#631)

### 🐛 Bug fixes

- Fixes the issue that the work-type test in the `commit-conventions` and `checkout-conventions` rulebooks let an agent type a version-pin update as `fix` when the failure came from a machine that lacked an install, and let the agent cite a ticket's labels to support a type. (#598)
- Fixes the issue that `merge-pr` checked a parent ticket in another repository by reading the same number in the merged ticket's repository, which failed with a schema error that named neither the parent nor the cause, or offered to close an unrelated issue. (#600)
- Fixes the issue that `groom-backlog` assessed a ticket's parent in another repository by reading a same-numbered issue in the ticket's repository, and named a misplaced parent in its digest as `#<number>`, which points to that same-numbered issue. (#600)
- Fixes the issue that `pull-from-backlog` could treat a same-numbered issue in the current repository as the parent of a ticket whose parent is in another repository, when it ranks candidates and lists umbrella tickets. (#600)
- Fixes the issue that `groom-backlog.mjs parent-status --ticket` failed with a schema error that named neither the reference nor the cause when the ticket was a merged pull request, and read an open pull request as an issue, and makes the command report either one with a `not-an-issue` error that names its number or URL. (#601)
- Fixes the issue that the `all` collection's body called it "the fallback, not the expected declaration", which presented it as a lasting option rather than a bridge for consumers that are moving off the previous delivery mechanism, which deployed every file in a folder. (#605)
- Fixes the issue that `capture-event` said that `--store` resolves through a project's `.agents/kb.yaml`, and that `capture-lede-decision` and `kb-update-events` did not say which registries count, by stating in all three skills and in their `store-not-registered`, `no-default-store`, and `no-feedback-store` handling that the helpers read only `~/.agents/kb.yaml` and `~/.agents/kb.local.yaml`. (#606)
- Fixes the issue that the rule table in `kb-curate` omitted the `taxonomy.missing`, `config.*`, and `sources.*` findings that its helper reports, and that the skill stated that none of the `taxonomy.*` rules reports a store without a taxonomy. (#608)
- Fixes the issue that the `report` command of the `assess-customer-insights` helper dropped a `sections` entry of `report-notes.json` that the template does not place, which it now refuses with `invalid-input`. (#612)
- Fixes the issue that `assess-customer-insights` cited a helper reference under `docs/` that was not deployed with the skill, by moving the reference to `content/skills/_data/customer-insights/helper.md` and making each citation a link to it. (#612)
- Fixes the issue that the skills citing the helper references of `assess-security`, `assess-code-health`, `analyze-performance`, and `assess-usability`, and the `assess-usability` helper's `--help`, named `docs/` paths that a consuming project does not contain, by deploying those references and the security retest design with the skills under `_data/`. (#616)
- Fixes the issue that a question of `assess-customer-insights` that splits customers into categories counted a customer with several records, such as several subscriptions, under more than one category, which made the parts sum to more than the total. (#618)
- Fixes the issue that `merge-pr`, `ingest-correspondence`, the ticket-source-resolution data, and the scripts README cited a preferences reference that a consuming project did not contain, by deploying the reference with the skills as `_data/preferences.md` and linking each citation to it. (#619)

### 🏗️ Internal features

- Adds to the customer-insights helper the `coding-status` command, which reports the next coding step of a support source and the batches that the step has still to code, and which counts a stale, refused, or unparsable codings file as pending so that a resumed run codes that batch again. (#617)

### ♻️ Refactoring

- Removes the unused `projectDir` input of `resolveStoreByName`, so that a caller on the capture path cannot pass the resolver a project registry. (#606)
- Moves `renderMarkdown` from the security deliverable to `src/lib/render-markdown.ts`, and exports the usability report's page styles and a new `renderPrintStyles` from `page-styles.ts`, so that the client report imports them. (#609)
- Splits the oversized modules of the `assess-customer-insights`, `assess-security`, `assess-usability`, and `implementation-order` helpers into smaller modules with one responsibility each, which resolves the `max-lines` warnings that `nmr lint:check` reported. (#621)

### 🧪 Tests

- Adds `support-declarations.unit.test.ts`, which fails when a script under `content/scripts/` names a `skills/_sources/*/` file path that `support:` in `codeassembly-content.yaml` does not declare. (#631)

### ⚙️ Tooling

- Declares the `recommended` and `triage` collections in the `skill-replay` deploy and in the `sync --global` test, because `codeassembly` 0.26.0's `init --global` no longer declares any collection and both environments would otherwise lack global skills such as `create-commit`. (#624)

### 📦 Dependencies

- Upgrades `@williamthorsen/kb` from 0.16.0 to 0.18.0 in the helper bundles, so that `kb-curate` reports a `shared` store whose `.kb/taxonomy.yaml` is absent or does not declare any domains. (#608)
- Upgrades the workspace's dependencies, among them `codeassembly` from 0.24.0 to 0.26.0, `@williamthorsen/nmr` from 2.7.0 to 2.9.0, and `codeassembly-agent-logic` from 0.30.1 to 0.30.3, the version that the `convert-agent-prompt` skill runs. (#624)
- Upgrades `@williamthorsen/eslint-config-typescript` from 23.3.1 to 24.1.0 and `@williamthorsen/strict-lint` from 16.1.0 to 17.0.0, and adds `node:sqlite` and `path.matchesGlob` to the guidance package's ignores for `n/no-unsupported-features/node-builtins`, which reported both as experimental although every Node 24 release provides them without a flag. (#630)

## 0.17.0 — 2026-12-23

### 🎉 Features

- Adds a preflight step to the `assess-security` skill, which runs the helper's new `preflight` command before stage 0 and halts with one action item for each missing semgrep ruleset, unavailable scanner, stopped docker, or privacy setting that the engagement's AI-tool terms require. (#392)
- Adds the `stage-semgrep-rules` command to the `assess-security` helper, which writes the OWASP-tagged rules of `semgrep-rules` at a pinned commit into a ruleset directory on the machine, and makes that directory the default semgrep config of a review. (#392)
- Adds an optional `Terms KB` input to `assess-security`, which names a client's knowledge base from which the run reads each agreement term that the engagement's KB does not state. (#392)
- Adds to the closing message of `assess-security` the local Claude Code paths that the deletion at the end of an engagement must cover, such as the project's session transcripts and its lines in `history.jsonl`. (#392)
- Replaces the security-review brief's "Stops" section with "Notification triggers", so that `assess-security` appends each reachable critical finding, secret, credential, or item of protected data to `notifications.md`, notifies the reviewer with `PushNotification`, and continues the run instead of halting until the reviewer replies. (#398)
- Raises the security-review brief to version 3, which `assess-security` records for each new run, and lets the skill resume a run begun under version 2 by reading its `stops.md` in place of `notifications.md`. (#398)
- Adds a risk-based reading depth to `assess-security` reviews, which the reviewer records with the `reading-depth` command and a reason, and at which `queue` lists unread files as coverage rows and `report` keeps the report deliverable and states the depth and reason in its opening sentence. (#406)
- Adds a coverage checkpoint before stage 3's `merge` in the `assess-security` skill, which halts a full-depth review that still has unread files and offers to read them or to record a risk-based depth, because `merge` refuses such a review with `incomplete-coverage`. (#406)
- Presents the sensitive files in the `assess-security` review queue `queue.md` as a reading task directly after the findings, each file with its findings, the lens reports that read it, and the run's reading note, and has the skill name those files to the reviewer at the stage 5 halt. (#407)
- Adds a challenge step to stage 5 of `assess-security`, in which the new `security-challenger` subagent argues against each finding's recommendation using only the finding, the refutation, the recommendation's reason, and the code. (#409)
- Makes the `queue` command mark a finding as needing a ruling if a lens or a `changed` recommendation rates it high or critical, if the finding lacks a recommendation, or if its challenger disagrees, and list those findings first in `queue.md` together with their challenges. (#409)
- Adds a reading guide to each file of a sensitive-code row in the `assess-security` review queue, written by the new `security-reading-guide` subagent, which states what the file does, the line ranges that make its security decisions, and the checks in it on which findings in other files rely. (#410)
- Adds `queue.html`, a static reviewer page that the security review's `queue` command writes beside `queue.json` and `queue.md`, which lists the findings that need a ruling first, then the sensitive code to read, then every other row grouped by class in collapsed sections, with each severity in its own color, and directs `assess-security` to give the reviewer the page's path to open in a browser. (#412)
- Reorders `queue.md` to match the page, listing the findings that need a ruling and the sensitive code first, summarizing each remaining class of rows in one line with its count per recommended disposition and its exceptions, and listing those rows in an appendix. (#412)
- Adds `queue` to the kinds that the security review helper's `schema` and `validate` commands accept, which publishes the JSON Schema of `queue.json` for a renderer outside the helper. (#412)
- Tells the five security-review subagents and the `assess-security` skill to put each identifier, command, flag, path, `file:line` reference, and literal value in backticks in the text that they write for the run, which the queue page renders as code. (#412)
- Makes each `assess-security.mjs` command that changes a run append entries to the run's `journal.jsonl` and render `journal.md`, which list the scanner runs, findings, dismissed leads, and stage times with their timestamps, and makes a failed append report `journal-failed`. (#417)
- Adds the `journal` command to `assess-security.mjs` for the agent's own rulings, notices, client notices, and corrections, and has it refuse with `sensitive-note` a note that contains personal data, a generated-looking token, or a flagged secret value. (#417)
- Directs the `assess-security` skill to journal its rulings, the notices that it sends or withdraws, client notices, and corrections as they happen, and to give the reviewer the path of `journal.md` at the stage 6 handoff. (#417)
- Moves each count that the `assess-security` helper writes to `run.json` or reports in a command result into a `counts` object named for what it counts, such as `counts.readableFiles` and `counts.filesRead` in place of `readable` and `read`, and `counts.files` in place of the `export` result's `files`. (#419)
- Makes the `assess-security` helper upgrade a `run.json` written in the older shape when it reads the file and save it in the new shape on its next write, and reject a section that contains both a bare count and a `counts` object as `invalid-run-record`. (#419)
- Adds to each flagged line that the `assess-security` helper's `show` prints the IDs of the rules that flagged it and, for each value on the line, its length, its vendor key prefix and the kind of key that the prefix names, its entropy, and the placeholder pattern that it matches, so that the review's agents can judge the value without seeing it. (#421)
- Adds `export --reveal-flagged`, which makes `show` print flagged lines raw, and has the `assess-security` skill pass it only when the engagement's data-egress terms allow source code, flagged lines included, to reach the model provider. (#421)
- Masks public IPv4 and IPv6 addresses as `«ip»` in the output of `show`. (#421)
- Adds a visibility checkpoint to stage 1 of version 9 of the security-review brief, which halts the `assess-security` run when `pii-scan` reports personal data that `show` would leave visible, names each item by file, line, and class, and lets the reviewer start a new run that excludes those files, continue, or stop. (#421)
- Adds a grant step to `assess-security` that, when the sandbox refuses a write to the run directory, halts before the preflight and asks to add the path to `sandbox.filesystem.allowWrite` in the worktree's `.claude/settings.local.json`, which replaces the hand-written grant that each client knowledge base needed. (#423)
- Adds a trace-closure step to the `assess-security` security review, in which a `security-assessor` subagent reads the closing files that a lens report names for each closable untraced flow, and `merge` leaves each flow that the read closed out of the queue and gives each finding that depends on it the score from that read. (#429)
- Adds a "Closed traces" column to the finding table of `queue.html` and a "Traces closed in review" column to the findings tables of `report.md`, which list each closed trace on which a finding depended and what the closing read found, and adds a "Closing read" column to the queue's untraced-flow table for a read that left its flow open. (#429)
- Adds a "Width" section to the `visual-design-conventions` rulebook, which states that a surface that a person scans and operates, such as a queue, a table, or a dashboard, uses the available width of a wide screen, and that a line-length cap applies only to running text. (#440)
- Extends the layout-and-typography lens of `assess-usability` to 2560×1440 and 3440×1440 viewports, at which the lens reports a scanned and operated surface that is capped well short of the viewport's width while the page scrolls vertically. (#440)
- Gives each role lens of `assess-usability` a viewport, the developer's screen when the request names one and 1440×900 otherwise, which `usability-assessor` sets with `Emulation.setDeviceMetricsOverride` because a window resize is clamped to the physical display. (#440)
- Replaces the `confirmed` and `rejected` dispositions of an `assess-security` sensitive-code row with `read` reply lines, such as `read C01` or `read app/auth/session.ts`, that attest the files read, and makes `report` list them under "Sensitive code, as read" beside the files not yet reviewed by a person. (#443)
- Adds a **Report template** input to `assess-security`, which selects the library's `default` template for a client report, its `interim` template for a preliminary findings list delivered before a retest, or a template of the run's own. (#445)
- Changes the security-review report so that it states a condition shared by several findings' severities once, as an open question that lists the findings that depend on it, rather than repeating the condition on each finding. (#445)
- Makes `assess-security` build the report for an engagement that defines a deliverable format from the selected template, keeping each section that the engagement does not exclude, adding the sections that it requires, using condensed blocks to meet its page budget, and showing the reviewer each block that the report omits. (#445)
- Adds an Earlier run input to the `assess-security` skill, which makes a retest's report keep the IDs of the earlier run's final findings, matched by flaw and code rather than by line, and number each new finding after them, through the helper's `earlier-run` command and `merge --carry` option. (#447)
- Adds an `earlier-finding` row to the `assess-security` queue for each final finding of the earlier run that a retest does not report again, and lists these rows in `queue.md` and `queue.html` under "Earlier findings to recheck" for the reviewer to confirm as fixed or reject as still present. (#460)
- Adds an "Earlier findings, as rechecked" table to a retest's `assess-security` report, which lists each rechecked earlier finding with its disposition, the reason, and the reviewer, and makes `report` refuse a retest in which an earlier finding was left undisposed. (#460)
- Adds the `record` and `seal` commands to the `assess-security` helper: `record` validates a run's observations, rulings, and follow-ups and appends them to the run's `records.jsonl`, and `seal` makes them final and gives each new confirmed observation a finding ID numbered after the highest one in the chain of a review and its retests. (#469)
- Adds the `status` command to the `assess-security` helper, which reads the records of every run in the chain and reports each finding's status, its current and earlier severity, and whether it regressed. (#469)
- Makes `export` record the run's manifest in `records.jsonl` (the commit, the scope, the exclusions, and the predecessor run) for runs begun under brief 15, and adds a `--predecessor` option, which names the earlier run of a retest and which `export` checks before it exports anything. (#473)
- Makes `merge` record an observation in `records.jsonl` for each merged item in runs begun under brief 15, with the item's lens entry, attack path, fix, and references, and adds the `--brief` option, which such a run requires so that `merge` can read the lens files. (#473)
- Raises the security brief to version 15 and makes the `assess-security` skill halt a retest at its checkpoint when the earlier run is not sealed, because only a sealed run has final rulings. (#473)
- Adds the `rule` command to the `assess-security` helper, which records the reviewer's disposition of each finding row as an observation ruling in `records.jsonl` and supersedes an earlier ruling that the disposition changes. (#476)
- Makes stage 5 of the `assess-security` skill run `rule` and then `seal`, and when `seal` refuses with `missing-follow-ups` in a retest, ask the reviewer for the outcome of each listed earlier finding and record it before sealing again. (#476)
- Adds the `match-input` and `match` commands to the `assess-security` helper and a match step to the skill and brief (version 17), with which a retest links its merged items to the earlier run's findings and carries into the run, as items for the refuter and the challenger to review, the unresolved earlier findings whose files are in the export and that the lenses did not report again. (#477)
- Adds to each finding row of the retest queue the earlier findings that its item links or carries, with each one's status before the run, so that a link to a fixed finding shows as a possible regression. (#477)
- Adds a follow-up row to the `assess-security` queue of a retest for each earlier finding that is unresolved or linked to an observation of the run, showing the finding's evidence, the linked observation, and the outcomes that the evidence allows. (#478)
- Adds a `followUps` list to `dispositions.json`, from which `rule` records the reviewer's outcome for each follow-up row together with the rulings, and records none of them when any entry is invalid. (#478)
- Adds a **Before the seal** section to `queue.html` and `queue.md`, which lists each observation without a ruling and each follow-up that is missing or contradicts its observation's ruling, and changes the `assess-security` skill to resolve that list and rebuild the queue until the list is empty, rather than asking the reviewer after `seal` refuses. (#478)
- Moves the platform calls of `create-ticket` into the delegate skills `create-gh-ticket`, which deploys with `create-ticket`, and `create-jira-ticket`, which only the opt-in `atlassian` collection deploys, so `create-ticket` now stops and reports on a Jira project whose declaration does not include that collection. (#479)
- Documents delegate slots in the `codeassembly-content-specification` rulebook: A skill declares a slot line naming the platforms that the slot accepts, and `sync` replaces that line with an invocation of each platform's deployed delegate, or with an instruction to stop and report when the delegate for a platform isn't deployed. (#479)
- Extends the report of an `assess-security` retest to list every finding of the earlier runs with its status (open, not retested, fixed, false positive, or duplicate), a regression label, and its earlier and current severity, and to count only the open and the not-retested findings as current risk. (#480)
- Numbers each new `assess-security` finding after its queue row, `M{nn}` for the observation `O{nn}`, so that the queue, the report, and every later retest name a finding by one ID. (#480)
- Makes the `report` command of the `assess-security` helper refuse a retest with `unsealed-run` until `seal` has run, because a finding's status is final only after the seal. (#480)
- Adds the `create-gh-ticket.mjs` helper and has the `create-gh-ticket` skill invoke it for its create, relate, and comment steps, which the helper performs by running the `gh` call and printing the outcome as JSON, after the public-reference check for a title, a body, or a comment. (#481)
- Adds an optional risk-acceptances input to an `assess-security` retest, from which `rule` records, through the `acceptances` list of `dispositions.json`, each decision of the client to accept the risk of a finding that the earlier run left open or not retested, or to withdraw an acceptance. (#482)
- Adds the "risk accepted" status to a retest's report for a finding whose risk the client accepted at its current severity, and a "risk acceptance stale" mark for a finding whose severity has changed since, with the severity accepted, who decided, and when in either finding's detailed entry. (#482)
- Directs `assess-security`, in version 21 of the security-review brief, to join findings at different locations that share one root cause and one fix into one item, and to have the refuter argue against that flaw at each of its locations. (#486)
- Lets the `confirmed` disposition apply to a finding that has more than one lens severity, and makes the report state that finding at the highest of them. (#486)
- Adds the rule to the `assess-security` brief and the `security-assessor` subagent that a finding states one flaw, the one that one fix removes, so that the merge of findings can join or keep apart two flaws met at one place rather than confirm or reject them together. (#488)
- Adds the `consolidated` disposition, with an `into` list naming the finding rows that absorb a duplicate finding, to the recommendations, challenges, and dispositions of the `assess-security` review queue, whose views show it as `consolidated into {rows}: {reason}`. (#490)
- Changes the `assess-security` report to list a consolidated finding's locations under each finding that absorbs it, to raise an absorbing finding to the consolidated finding's severity when its own is lower, and to leave the consolidated finding out of the findings and out of the rows rejected in review. (#490)
- Makes sealing an `assess-security` run copy a consolidated finding's locations into each finding that it mints for an absorber, and makes a later retest's match input add them to an earlier finding that an absorber's follow-up cites, so that a later retest of that finding reports them. (#490)
- Directs the `assess-security` skill and the `security-challenger` subagent to recommend `consolidated`, rather than `rejected`, for a finding that duplicates another, and moves the security-review brief to version 23. (#490)
- Adds a reviewer-approved finding text to `assess-security`, a title, description, attack path, and fix that `rule` records from `finding-texts.json` and that the report shows in place of the lens wording, in this run and in later retests of the finding. (#491)
- Requires an approved text for each finding that a run begun under brief version 24 reports, which `seal` and `report` enforce by refusing with `missing-finding-texts`, and leaves runs begun under an earlier brief unchecked. (#491)
- Adds the `assess-security convert` command, which writes a run directory containing only `records.jsonl` from a finished review that predates the records, and has the `assess-security` skill run it at a retest's stage 0 to make that review the retest's predecessor. (#498)
- Lets a finding text state the locations and the weakness (a CWE and its name) that the client was given, which the follow-up rows, the match input, and the reports show in place of the locations and CWEs from the lenses' evidence. (#498)
- Requires the brief written by `prepare-prototype-brief` to survey four or five comparable products, with a screenshot of each saved under the set's `survey/` directory, and to settle the shared conventions, the role of each element, and the visual direction in a new "Interface" section, which leaves the lenses to vary only the elements that the brief lists as contested. (#501)
- Adds a design review to `prepare-prototype-brief`, which opens each prototype in a browser after the builders reply, fixes each breach of the brief's "Interface" section and of the visual-design and accessibility conventions in at most two rounds, and lists the fixes and the remaining failures in a "Design review" section of the comparison. (#501)
- Adds a "Disclosure" rule to the `accessibility-conventions` rulebook, which requires that a form appear only after the user presses the action that opens it, except a form that is the view's purpose, such as a sign-in page, and adds that check to the rulebook's browser check. (#501)
- Adds two rules to the `visual-design-conventions` rulebook: A button is as wide as its label unless the platform's convention calls for full width, and a tag takes a modest corner radius, such as 4px, rather than a pill's rounded ends. (#501)
- Adds to the `williamthorsen-visual-design-preferences` rulebook that a quiet colour scheme still has one saturated accent colour, kept for the primary action and the product's identity and never used to fill a selected state. (#501)
- Adds `--help` and `-h` to the security-review helper `assess-security.mjs`, which prints the list of commands when given alone and, after a command name, that command's purpose, usage, flags, and an example, exiting 0 before it checks any other argument. (#503)
- Makes each command of `assess-security.mjs` fail with `invalid-args` on a flag that the command does not take, instead of accepting the flag and ignoring it. (#503)
- Adds the `assess-usability.mjs` helper, whose `validate` command checks a usability report file and reports every failing field, and whose `render` command writes the report at a chosen stage as one self-contained HTML page that ranks the findings and filters and groups them without any external request. (#504)
- Adds a rule to the `visual-design-conventions` rulebook that an app produced by a build shows, from its first deployed iteration, an About view that is reachable from its settings or main menu and that states the version, the short commit, the build time, and the environment, and adds the same item to the rulebook's browser check. (#502)
- Adds a "Time values" section to the naming conventions to which the `williamthorsen-code-layout-preferences` rulebook points, which directs that a time value's name end in a suffix stating its representation (`At` for a `Date`, `EpochMs` or `EpochSec` for a count since the Unix epoch, and `IsoDateTime` or `IsoDate` for an ISO 8601 string) in code, database columns, and JSON fields alike. (#507)
- Adds a `--form <detailed|client>` option to `assess-usability.mjs render`, whose `client` form writes a printable client report with the findings, an effect filter, and one card per change with its latest solution, taking its summary, scope, and limits from the report file's new optional `client` section. (#509)
- Adds `--form drawer` to the `assess-usability` helper's `render` command, which writes one self-contained script that a prototype page loads to list the client report's changes and findings in a side panel and to mark each change on the element whose `data-ur-demo` attribute names the change's demo. (#510)
- Adds the `assess-customer-insights` skill, which takes the research context from a ticket, sends each question only to the sources whose domain (application, billing, or support) can answer it, checks the relayed answers for unstated definitions or filters and for a mismatched window, unit, currency, or total, and reports the findings of five research lenses, such as retention and churn, after a refuter has challenged them and the developer has disposed of each one. (#511)
- Extends the Assessment route of `start-ticket` to resume an unfinished `assess-customer-insights` run and to report the `report.md` of a finished one. (#511)
- Adds the `create-linear-ticket` delegate and the opt-in `linear` collection that deploys it, so that `create-ticket` creates a Linear issue with its labels, parent, blocking relationships, and plan comment, and reports as skipped each label or relationship that Linear rejects. (#449)
- Makes `derive-session-context` name a bare-number branch's ticket `{team}-{number}` when Linear is the only enabled integration, so that `create-ticket`, `get-ticket-id`, and the ticket's artifact directory use the Linear identifier. (#449)
- Makes `get-ticket-id` read the ticket ID through a `ticket-id` subcommand of `derive-session-context`, so that it returns the same ID as the session context. (#449)
- Adds a `profile` command to the `assess-customer-insights` helper, which streams the dump of a file source whose new `format` field in `inputs.md` is `postgres-plain` or `postgres-archive`, and writes a profile of counts, null rates, date ranges, and length buckets, and a classification that proposes a class (`readable`, `presence-only`, or `protected`) for each field and the user and account join keys. (#515)
- Adds a `confirm-classification` command, which validates a source's edited classification and records who confirmed it and when, so that a later `profile` run keeps the confirmed classification rather than replacing it. (#515)
- Adds the `aggregate` command to the `assess-customer-insights` helper, which computes each aggregate of a dump source's `aggregate-plan` from the dump under its confirmed classification and writes the figures to `file/{source}/answers.json`. (#524)
- Has the `assess-usability` skill fill the report file `usability/report.json` from its lens reports by stated rules and render the detailed page and a client report from it with the helper's `render` command, in place of a findings document and a page that the agent composed in each run. (#525)
- Adds an `init` command to the `assess-usability` helper, which writes a report-file skeleton containing the standard vocabulary of effects, kinds, and reach, and fails with `file-exists` rather than overwrite an existing file. (#525)
- Has `triage-spike-findings` read a usability assessment's findings from the report file that the `usability-findings` record names, and still read them from an earlier `usability-findings` artifact that does not name one. (#525)
- Adds a "Recording relationships" section to the `williamthorsen-ticketing-preferences` rulebook, which states that a blocker names the ticket whose merged work is needed rather than an umbrella, an epic, or an iteration, and that a ticket is not the child of a parent whose outcome is met without it. (#527)
- Adds a rule to the product-development stages of `williamthorsen-workflow-preferences` that directs a ticket that extends or refines an iteration's feature into a later iteration, or leaves it without a parent until one is scheduled, rather than under the iteration that introduces the feature. (#527)
- Requires `create-ticket` to name, for each relationship that it infers, the ticket that the dependency concerns: An inferred blocker is never a ticket that has children, and an inferred parent must pass the parent test. (#527)
- Extends the umbrella criterion convention in `create-ticket`, `design-and-plan`, and `align-ticket-with-implementation` to require a child for the umbrella's core piece, so that "Every child is closed" cannot hold while the core piece remains open. (#527)
- Directs the ticket-split step of the planning skills and `implement-plan` to block a piece that depends on work outside the split on the ticket that does that work, never on that work's umbrella. (#527)
- Has `triage-spike-findings` record as an item's blocker the child that does the needed work, never an outside issue that has children. (#527)
- Adds a `blocked-by-umbrella` warning to `pull-from-backlog`, which lists each open ticket that is blocked by an open ticket that has sub-issues, together with those blockers. (#527)
- Has `groom-backlog` report a ticket whose parent's outcome is met without it, which shows the parent and the reason in the digest instead of keeping the ticket silently, and leaves moving the parent to the user. (#527)
- Directs in the `visual-design-conventions` rulebook that an app's About view opens from a Help button in the header, which is shown and behaves the same at every screen size, rather than from the settings or a main menu. (#531)
- Adds a rule to the `visual-design-conventions` rulebook that the Help button opens a popover for content that is glanced at and dismissed and a side drawer for content that is read beside the work or navigated, such as release notes. (#531)
- Adds a rule to the `visual-design-conventions` rulebook that a view for a signed-out person, such as a sign-in page, shows the build label, because a person who cannot sign in cannot use the Help button of the signed-in views. (#531)
- Extends `triage-spike-findings` so that, when a `usability-findings` artifact names a report file, it appends to that file a `disposition` record for each triaged item that names a report subject and a `solution` record for each `ticket` or `merge` item, and then renders the report's pages again. (#533)
- Adds a `record` command to the `assess-usability` helper, which appends stage records from a JSON array file to a usability report file, skips any record that the report already contains, and leaves the file unchanged when the result does not validate. (#533)
- Allows a usability report record to name a finding outside every grouping as its subject, and the report pages then show that finding's own status, while a record that names a finding inside a grouping fails validation. (#533)
- Extends the Placement rule of the `accessibility-conventions` rulebook to require that an affordance that changes what a page renders, such as a search, filters, sorting, or a view or column choice, appears above that content and above any summary of it, such as a result count, in both visual order and DOM order, and adds a step that confirms this order to the rulebook's browser check. (#535)
- Adds the order of each affordance and the content that it affects to the key decisions that `plan` and `design-and-plan` write for a task that builds or styles an interface. (#535)
- Moves the pointer to `@williamthorsen/build-info` and `@williamthorsen/build-info-react` from the Identity rule of `visual-design-conventions` to a new "Build identity" section of `williamthorsen-visual-design-preferences`, which links each package to its npm page. (#536)
- Revises the `williamthorsen-ticketing-preferences` rulebook and the umbrella criterion convention to state that an umbrella ticket does not contain any work independent of its children, that its only acceptance criterion is "Every child is closed", and that work which it describes and which its children do not cover is a missing child to file. (#537)
- Changes `merge-pr` to offer to file a child through `create-ticket`, instead of offering to close the parent, when a parent's children are all closed and its own acceptance criteria are still unchecked. (#537)
- Makes `groom-backlog` escalate a ticket that has children and an unchecked criterion other than "Every child is closed", rather than keep it silently, by recording each such criterion as `uncoveredWork` and listing it in the digest with a prompt to file a child. (#537)
- Adds the `--page` option to `assess-usability render --form drawer`, which inlines the drawer script into an existing prototype page and replaces a drawer that an earlier run inserted, rather than writing the script to a separate file. (#538)
- Extends the close of `refine-prototype` to record each usability report subject named by the ticket as prototyped, render `report.html` and `client-report.html` again, and inline the drawer into the final page, and requires the deliverable in `prepare-prototype-brief` to mark each subject's change with `data-ur-demo` so that the drawer can locate it. (#538)
- Adds a step to `merge-pr` that, for each report file named by a `Usability report:` line in the merged ticket, appends a `solution` record at stage `developed` with the pull request and the changed files, renders `report.html` and `client-report.html` again, and republishes the findings page when its artifact names a URL. (#539)
- Replaces each table row of the "Other findings" class of the `assess-security` review queue, in `queue.html` and `queue.md`, with a finding card that contains the fields of a ruling card, which adds the flaw, the confidence, the refuter's verdict, and the challenge to what the row showed. (#540)
- Replaces the file count of each group of unread files in the coverage table of the `assess-security` review queue with the names of the files in that group. (#540)
- Links each row ID that `queue.html` cites, in guides, card fields, a class's exceptions, and free text, to that row, and moves each collapsed class's exceptions out of the disclosure summary so that a screen reader can reach them as links. (#542)
- Marks the card or table row that a link or a URL fragment reaches on `queue.html` with an outline or a bar in the focus color and a tint. (#542)
- Adds a sentence under the findings that need a ruling, in `queue.html` and `queue.md`, that states how many findings do not need a ruling and that they are under "Other findings", with a link to that class on the page. (#542)
- Removes the fixed maximum width of the `assess-security` review queue page and places each run of cards in a grid that adds a column as the screen width allows, while running text and each table cell keep a line-length cap. (#546)
- Adds the `message-content-conventions` rulebook to the recommended collection, which directs a message from a program to a person, such as CLI output, a desktop notification, or a chat message from an unattended job, to include each detail that helps the reader act, unless that detail adds noise, exceeds a limit of the surface, or exposes something private, and lists the producer, the input and output, the failure and its remedy, the log, the next attempt, and glyphs as the standard details. (#548)
- Points the error-message rules of `cli-conventions` and `ui-copy-conventions` to `message-content-conventions` for what an error contains. (#548)
- Adds a step picker beside Reset in the demo band that `index-prototypes` writes into every prototype page, which lists the scene's start and every step by number and caption, followed by the step total, and replays the scene to the step chosen. (#549)
- Adds the `prepare-conversations` command to the `assess-customer-insights` helper, which reads a file source of the new `intercom-conversations` format, samples the conversations of a date window by calendar month with a repeatable `--seed`, replaces personal data and author names and emails with placeholders, and writes the result to `conversations.jsonl` alongside a `preparation.json` record that contains only counts and the seed. (#552)
- Adds database dumps as a source that the `assess-customer-insights` skill reads at every stage: The helper profiles each dump, the developer confirms the classification of its fields and the product's feature areas, and the helper computes the aggregates in an aggregate plan, refusing an aggregate that the coverage does not route to the dump or whose feature area disagrees with the tables that it reads. (#555)
- Adds an optional `claim` to a `changed` disposition in `assess-customer-insights`, which lets the developer restate a finding's claim rather than only change its evidence strength or impact; the report shows the restated claim in the summary row and the heading, with the lens's claim beneath it. (#555)
- Adds reviewer-added findings to stage 5 of `assess-security`: The helper's new `add` command records each round of them from an `additions` file as the reviewer's observations, a later `challenge-input` run batches only the rows that earlier batches do not contain, and `queue` and `rule` refuse a round that lacks its refutation or an added finding that lacks its challenge. (#558)
- Shows a reviewer-added finding's origin in the security-review queue, naming the reviewer, the round, and the reason, and in the report's detailed entry as "Raised in review by {reviewer}". (#558)
- Adds an assisted pass over each sensitive-code item to the security-review brief and the `assess-security` skill, in which the agent reads the item's files and the libraries on which its security decisions rest, and presents one table that classifies each point as a match with a finding, a new candidate, a limit, or sound, together with the decision that the point asks of the reviewer. (#559)
- Lets the reviewer record a limit of a security review from the queue, with the row whose reading raised it and an optional question for the client, through a `limits` list in the `add` command's additions file, and lists each limit in the queue and in the report's limitations section. (#559)
- Makes each finding's category label on the `assess-security` queue page include the category's name and open a panel with what the category covers, its CWEs, and its lens sources, and has `queue.md` list the same details, which `queue` reads from the lens files through its new required `--brief` flag. (#560)
- Adds to the `assess-security` queue page and `queue.md` a header that names the reviewed repository, the scope, and the count of each kind of row, a legend that defines the lens, the refuter, the challenger, "(from memory)", and the `L{likelihood}×I{impact}` score scale, and a complete set of reply rules with a sample reply. (#560)
- Orders the findings that need a ruling by highest severity first, states in one sentence why each one needs a ruling, and marks a `rejected`, `changed`, or `consolidated` recommendation so that it stands apart from a `confirmed` one. (#560)
- Directs the `assess-security` skill to record a reply's `if {condition}` as the disposition's `condition` and a `consolidated into {ID}` line as its `into`. (#560)
- Makes `--brief` required on the `assess-security` helper's `init-run` command, which records the brief's absolute path as `brief` in the run's `run.json`. (#562)
- Changes `merge`, `match`, `add`, `queue`, and `report` to read the brief from the run record when `--brief` is omitted, and to refuse with `missing-brief` when neither the flag nor the record names a brief file that exists. (#562)
- Adds "Decision" and "Relied on by" to the legend of the `assess-security` queue page and `queue.md`, defining a decision as a range of lines at which a file makes a security decision and a "Relied on by" item as a check in the file on which findings in other files depend. (#567)
- Sets file paths and the sample reply lines on the `assess-security` queue page at 14px rather than 13px, which matches the body text, and keeps the likelihood-and-impact score at 13px. (#568)
- Replaces the implementation-order tree, which `list-implementation-order` and the split launch prompts print, with a flat list that numbers each ticket's stage, states each dependency and priority reason on a note under the ticket, and offers to record a judged dependency as a native blocker on GitHub or Jira. (#569)
- Adds an "Assessment tickets" section to `spike-conventions.md`, which defines the opening line ``Run `{skill}` on {unit}.`` for any ticket that schedules an assessment and allows scope notes in the form `{Name}: {value}` after it, each of which presets an input or a brief value that the skill shows at its checkpoint and does not ask for again. (#576)
- States in the ticket input of `analyze-performance`, `assess-code-health`, `assess-customer-insights`, `assess-security`, and `assess-usability` what the ticket's unit names and which scope notes each skill reads, such as `Window` and `Proposal caps` for `assess-code-health`, and directs each skill to list any other note at its checkpoint as unread. (#576)
- Folds the step picker, the view jumps, the option groups, and the Notes toggle of the `index-prototypes` demo band behind a More toggle on viewports narrower than 40rem, and starts the band's notes closed on those viewports. (#577)
- Adds a `testAccounts` list to the `assess-customer-insights` inputs, each marker naming a dump field and the values that mark a test account, and makes `aggregate` exclude the matched accounts from every aggregate, report their count as `excludedAccounts`, and list each marker without a match in `unmatchedMarkers`. (#574)
- Adds the helper command `match-test-accounts`, which counts the accounts that each test-account marker matches in a dump, so that the developer can check the markers at the classification checkpoint. (#574)
- Extends the `report-notes.json` of an `assess-customer-insights` run with the answer to each research question, a caveat per confirmed or changed finding, the study's terms and limitations, an addressee on each open question, and the findings on which each recommendation rests, and renders them in the default report, which gains an "Answers to the research questions" section and lists open questions separately for the product owner and for a source. (#583)
- Makes the `report` command of the `assess-customer-insights` helper refuse report notes that name a finding that is not confirmed or changed (`unknown-finding`), omit the caveat of a confirmed or changed finding (`missing-caveat`), or contain one of the run's finding IDs in client-facing text (`finding-id-in-text`). (#583)
- Adds the `plan-coding`, `check-codebook`, `check-codings`, and `collect-unthemed` commands to the `assess-customer-insights` helper, which together split a prepared support source into a pilot, coder batches, and a shared subset, refuse a codebook or a coding that breaks the coding rules without printing any customer text, and collect the customer conversations that the first coder left without a theme. (#584)
- Adds the `tally-themes` helper command, which writes the run's theme file: each theme's count and share of the customer conversations with up to 10 excerpts, the second coder's percent agreement and Cohen's kappa on the customer-conversation judgment and on each theme, and the number of shared conversations that went into the codebook's revision. (#584)
- Adds the `customer-insights-codebook-drafter` and `customer-insights-coder` subagents and the coding guide that both follow, which defines a customer conversation, the `problem`, `task`, and `request` theme kinds, the rules for choosing an excerpt, and the round that revises the codebook. (#584)
- Extends the brief's impact scale to rate a loss of availability, from a brief delay or a degraded non-essential function (low) to the service unavailable to many users (high). (#586)
- Requires each finding text in a brief-27 run to state its weakness, the CWE that classifies the flaw, which the run drafts from the finding's lens entry for the reviewer to approve, and which `rule` and `report` refuse a text without. (#586)
- Adds themes to the security report's notes, each naming one root cause, the final findings that it explains, and their shared fix, and adds a block after the executive summary that lists each theme with the highest severity among its findings. (#586)
- Adds the client-facing fields `area`, `findings`, and `answeredBy` to each limit in the report notes, including each limit that the reviewer recorded, and changes the report's limitations block to group its limits by area. (#586)
- Adds `report.sarif` to the run directory that the `assess-security` `report` command writes: a SARIF 2.1.0 log of the report's final findings, in the standard JSON format for static-analysis results that a client's code-scanning tools ingest. (#588)
- Adds the deliverable, the document that the client receives, to an `assess-security` review, which writes it at stage 6 as the print-styled `deliverable.html` and prints it to `deliverable.pdf` with the machine's Chrome-family browser, from a cover that brief version 28 requires the report notes to record as `document`. (#589)
- Adds the `--chrome` option and a browser check to the `assess-security` preflight, which reports the browser that prints the PDF or the reason that the machine lacks one, in which case the review writes the HTML alone. (#589)
- Adds the `check-deliverable` command to the `assess-security` helper, which compares the deliverable's severity counts, themes, summary rows, and finding cards with the run's findings, reports any count, finding ID, internal identifier, or review-process word in the client-facing prose of the report notes that the deliverable should not contain, and writes its result to `deliverable-review/check.json`. (#591)
- Adds a step to stage 6 of the `assess-security` skill that runs `check-deliverable` before the reviewer approves the deliverable, in which the run fixes each reported problem or puts one that it judges mistaken to the reviewer. (#591)
- Adds the `start_ticket.directive_skills` preference, which names the repository's own skills that `start-ticket` invokes without asking when a ticket directs one of them as its work, in addition to the assessment skills. (#592)
- Adds a deliverable review to stage 6 of `assess-security`, in which the new `security-deliverable-reviewer` subagent reports the claims, theme fixes, limits, scope statements, cited terms, and process wording outside the finding cards that a client's engineering lead would question, and the reviewer decides each point before approving the deliverable. (#594)
- Adds the `publishes-branch` skill frontmatter key and makes `start-ticket` route a ticket's directive without asking to any deployed skill that declares `publishes-branch: false`, by which the skill's author states that the skill never pushes the branch, opens a pull request for it, or merges it. (#595)
- Keeps `start-ticket` from routing a directive to a skill name that is deployed in more than one scope unless every copy declares `publishes-branch: false`, because the harness, not `start-ticket`, decides which copy runs. (#595)

### 🪦 Removed

- Removes the `earlier-run` command with its `--earlier` flag, the `--carry` option of `merge`, and the earlier-finding queue row from the `assess-security` helper. (#477)
- Removes support in the `assess-security` helper for a review queue that lacks a finding's `challenge` or `ruling` or a sensitive-code row's `byFile`, `reading`, or `guide`, and makes the helper report such a `queue.json` as `invalid-input`. (#570)

### 🐛 Bug fixes

- Fixes the issue that the rule ID of each semgrep result from `assess-security` began with the dotted path of the local rule configuration, which contained the machine's home directory and username. (#392)
- Fixes the issue that `assess-security` did not notify the reviewer of a secret that the gitleaks history scan found outside the review's scope or in an excluded path, which version 4 of the security-review brief makes a notification trigger wherever the secret appears. (#400)
- Fixes the issue that a reviewer's "as recommended" in `assess-security` confirmed each sensitive-code row of the review queue that the run recommended confirming, attesting that its files were read when nobody had read them. (#407)
- Fixes the issue that `assess-security` reported each gitleaks history hit without its commit when the user's global git config set `format.pretty`, by running the history scan on a host route without the global and system git config. (#413)
- Fixes the issue that `assess-security` assigned the wrong commit to a gitleaks history hit after its lines had moved, by removing the `git log -L` fallback that `assess-security` ran for a hit that gitleaks reported without a commit. (#413)
- Fixes the issue that `assess-security`, when given an engagement knowledge base without a run directory to resume, resumed the newest unfinished run in the knowledge base even when that run belonged to another ticket, by resuming the run that the ticket's own pointer names instead. (#423)
- Fixes the issue that `start-ticket` did not recognize a security review whose run is kept in an engagement's knowledge base and offered an ambiguous choice of routes, by following the run pointer in the ticket's `security/` directory to resume the run, report a finished run's `report.md`, or report a run whose directory no longer exists. (#423)
- Fixes the issue that the sensitive-code section of the `assess-security` review queue contradicted the reply line in its header, referred to a phrase that the page does not show, and listed lens-report IDs, such as `owasp-top-10-17`, as the readers of each file. (#443)
- Fixes the issue that the next-steps menu of `plan`, `design-and-plan`, `refine-plan`, and `save-plan` recommended Implement for a ticket with an open blocker, including a blocker filed by a split in the same turn, by adding a Start the blocker option that the menu recommends whenever the ticket has one. (#461)
- Fixes the issue that a skill given a Jira ticket URL skipped the platform-specific fetch in `ticket-source-resolution.md`, and with it the `check-site` comparison of `acli`'s active site, and reported a ticket on another site as missing. (#485)
- Fixes the issue that `assess-security` kept only the first location of a flaw reported at several places, which dropped the other locations from the refuter's input, the review queue, the report, and the recorded observation, and left a retest to follow up only one of them. (#486)
- Fixes the issue that `assess-security` could not resume a run begun under version 19 of the security-review brief. (#486)
- Fixes the issue that `manage-jira-ticket record-repo` recorded a Jira work item under the last path segment of the `origin` URL, which left the item out of `thor-jira issue list` in a clone that the repo registry lists under another name. (#506)
- Fixes the issue that each table region on the detailed usability report page took its section's heading as its name, which gave the region and its section the same landmark name. (#509)
- Fixes the issue that each table under "Other rows" on the `assess-security` queue page was wider than a screen narrower than 600px, which pushed the Recommendation column out of view without any sign that the table scrolled sideways, by stacking each row into labelled lines at that width and showing a scroll shadow on a wider table that overflows. (#543)
- Fixes the issue that a row ID on the `assess-security` queue page, such as `gitleaks-02`, broke across two lines at every width, and that a location in a table cell broke after a slash into two pieces. (#543)
- Fixes the issue that a screen reader found the `assess-security` queue page's class tables without a name and did not announce a row's ID when moving down a column, by giving each table a caption, making each row's ID its row header, and naming its scroll region, which now shows the page's focus ring. (#543)
- Fixes the issue that the `command-output-conventions` rulebook directed agents to schedule a wake-up after starting any background work, including a subagent or a background command whose end the harness already reports through a completion notification. (#545)
- Fixes the issue that a caption that wrapped in the demo band made the controls row taller and moved Previous, Next, and the other controls, by placing the caption on a line of its own below every control. (#549)
- Fixes the issue that the demo band showed a step caption's backticks literally, by rendering each matched pair as code, as the band's notes already do. (#549)
- Fixes the issue that a `changed` recommendation or disposition that kept the lens's evidence strength, impact, and claim was accepted, which the helper's `queue` and `report` commands now refuse with `unchanged-finding`. (#555)
- Fixes the issue that the `assess-customer-insights` report read as complete when a lens had not written any findings file, by listing each such lens under a "Lenses that did not report" limitation. (#555)
- Fixes the issue that the report and the review queue joined a finding's impact to its research question with "for", which rendered as "impact: high, for Which feature areas...", by labeling the research question. (#555)
- Fixes the issue that a later stage of `assess-customer-insights` chose its own definition for a research-question term that `metric-definitions` left undefined, such as an active account, by having the developer settle each such term at stage 0. (#555)
- Fixes the issue that the customer-insights brief did not state that the sample threshold applies to the population over which a share or a rate is computed, which let a small share of a large group read as a small sample. (#555)
- Fixes the issue that the `assess-customer-insights` report omitted a definition of `metric-definitions` that a plan could not apply, by listing each such definition among the report's open questions. (#555)
- Fixes the issue that `list-implementation-order` printed the tickets in the order in which the conversation mentioned them and presented that order as the recommended one, by directing the agent to judge the order and the hard dependencies from each ticket's body and comments. (#569)
- Fixes the issue that an `assess-customer-insights` finding and a lens entry used the same ID format, such as `FA03`, by giving findings the format `{prefix}-F{NN}`, such as `FA-F03`, which the helper's schema validation now requires and which version 3 of the customer-insights brief defines. (#572)
- Gives the demo band's buttons and selects a 44px touch target when the device's primary pointer is coarse, such as a finger on a touchscreen. (#577)
- Fixes the issue that `revise-prose detect` reported a file that the record already covered under every rule that another file in its batch still needed, by batching together only files that need the same rules. (#582)

### 🏗️ Internal features

- Removes the unreleased `start_ticket.directive_skills` repository preference and the `directive_skills` field of the session-context manifest, which the `publishes-branch` declaration replaces. (#595)

### ♻️ Refactoring

- Replaces the local pluralization helpers in the `curate-feedback`, `triage-feedback`, and `feedback-memories` renderers with `pluralize` and `pluralizeWithCount` from `@williamthorsen/toolbelt.strings`. (#418)
- Moves each platform's fetch, open-blocker read, and write from `ticket-source-resolution.md` into `ticket-platform-github.md`, `ticket-platform-jira.md`, and `ticket-platform-linear.md`, and adds a content test that fails when platform text returns to the core document or a platform document lacks one of the three parts. (#485)
- Splits the security-review helper's oversized modules, among them `schemas.ts`, `input-schemas.ts`, `report.ts`, `cli.ts`, and `queue-view.ts`, and its oversized unit tests into smaller files, so that each one stays under the `max-lines` limit that `nmr lint:check` enforces, and points `assess-security-helper.md` at the modules that now define each symbol. (#508)
- Moves the report-notes schema, the question-log renderer, and the shared table-cell helper of the customer-insights helper out of `schemas.ts` and `report.ts` into modules of their own. (#583)

### 🧪 Tests

- Adds a test that fails when an `assess-security.mjs` invocation in the `assess-security` skill, the security subagents, or the security-review data files passes a flag that its command does not take. (#503)

### 📦 Dependencies

- Upgrade lint packages to their latest versions (#597)

  Upgrades `@williamthorsen/eslint-config-typescript` to 23.3.0 and `typescript-eslint` to 8.77.0, and edits the guidance helpers and their tests to satisfy the `eslint-plugin-unicorn` 81 rules that the upgrade enables.

## 0.16.0 — 2026-12-17

### 🎉 Features

- Adds the `ingest-correspondence` skill, which reads the email feeds that a repository declares under `correspondence.feeds` in `.agents/preferences.yaml`, records each message as a verbatim source record in the feed's knowledge base, and derives one assertion per contract term, requirement, or instruction that quotes the message and cites its record. (#357)
- Makes `merge-pr` transition the merged ticket to `integrations.jira.done_status` when the ticket reference is a Jira key, naming the transition in the merge proposal and in its approval, and reporting a failed transition below the merge summary without stopping the run. (#358)
- Adds a `done-status` subcommand to `manage-jira-ticket.mjs`, which prints the status to which `close` transitions a work item as `{"doneStatus": ...}` without calling `acli`. (#358)
- Adds the `engagement-conduct` rulebook, which directs an agent in a client's repository to change the client's systems only at the developer's request in the session, to read the client's `AGENTS.md` or `CLAUDE.md` as evidence rather than authority, to announce commands that run the project's code, to record findings for the developer rather than send them to the client, to record secrets and personal data by location, and to recommend read-only credentials. (#361)
- Adds the opt-in `client-engagement` collection, which deploys `engagement-conduct`, with a README section that shows how to declare it in a clone's machine-local `.agents/codeassembly.local.yaml` and which paths to add to `.git/info/exclude` so that the client's tracked files stay unchanged. (#361)
- Widens the `opt-in` collection disposition in `codeassembly-content-specification` from one vendor ecosystem to one context of use, such as a vendor ecosystem or a kind of engagement. (#361)
- Adds the `prepare-client-clone` skill, which audits a client's clone from outside it and, after a confirmation checkpoint, writes untracked Claude Code deny rules for pushes, package publishing, tracker writes, and each entry point classed as risky, along with a sandbox grant, the `client-engagement` collection and its content source, and a knowledge-base binding. (#363)
- Adds the security-review procedure brief, `security-review/brief.md`, which sets six stages from a local scanner baseline to a report, a finding schema, a likelihood-by-impact severity scale, and the conditions under which a run stops or queues an item for a person to review. (#368)
- Adds three lens files for a review to apply, covering the OWASP Top 10:2025, the OWASP Top 10 for LLM Applications 2026, and supplementary checks drawn from ASVS 5.0.0 and the CWE Top 25 2025, each of which assigns its categories stable IDs, such as `A01`, for findings to cite. (#368)
- Adds a section to `bitbucket-pr-access.md` that directs a skill to find a pull request's builds through `bitbucketPipeline` by `target.pullrequest.id`, to wait for them, including on a draft, and never to start a run by hand, and links that section from the draft step of `create-bitbucket-pr`. (#372)
- Adds a `start-ticket` route that stops on a ticket whose work runs in a session in another repository, rather than sending it to `/plan`, and reports the repository, the prompt that the ticket gives, and, once that session's artifact exists, the step that the ticket states for after it. (#373)
- Directs a session that prepares a prompt, a scope, or a choice of tool for work in a client's clone to take the agreement's terms from the engagement's records in its knowledge base, through a new section of `williamthorsen-workflow-preferences` and a new "Agreement" rule in `engagement-conduct` that makes the stricter terms win. (#373)
- Adds messaging a running peer session through the harness (on Claude Code, `ListAgents`, then `SendMessage`) to the routes that `williamthorsen-tooling-preferences` directs an agent to try before it asks the developer to paste a prompt into that session or relay a lesson to it. (#373)
- Extends the under-load rule in `testing-conventions` to tests whose cost scales with CPU, and asks for a run under load when such a test's idle duration exceeds one tenth of the timeout that the project sets for its tier. (#374)
- Adds a rule to `testing-conventions` that treats a test nearing its timeout under load as a design defect, to be fixed by reducing the test's work rather than by raising the timeout. (#374)
- Adds a step to `testing-conventions` for diagnosing a failing file from its first failure, and states in `typescript-testing-conventions` that Vitest leaves a timed-out test's body running unless the body passes the context's `signal` to the work that it awaits. (#374)
- Adds to `typescript-testing-conventions` the `vitest run <file> --reporter=verbose` command for reading each test's duration, which the default reporter prints only for a test slower than `slowTestThreshold`. (#374)
- Adds four inputs to the `security-review` brief (the run's purpose, the engagement constraints, the commit's tree exported with `git archive`, which every stage reads in place of the working directory, and a lens's `passing:` list), together with a stage 0 that compares the engagement constraints with the run request and lets the engagement constraints win a conflict. (#378)
- Keeps the baseline scan within the engagement's data limits by redacting every saved result, auditing dependencies with `osv-scanner` against its offline database, running `semgrep` only on a local ruleset, and recording each hit outside the scope as out of scope rather than as a lead. (#378)
- Gives the attack-surface map nine headings in a fixed order, with authentication and authorization under separate headings, and lets a run split the map among several agents by layer. (#378)
- Splits each lens pass into batches by directory, with one read-only subagent per batch, counts a file as read only when an agent read it through, and makes coverage a gate in a `review` run and a grouped queue item in a `rehearsal` run, one that does not deliver its findings. (#378)
- Merges the findings that report one flaw at one location before refutation, and defines the refuter's input, the row types of the review queue, and the headings of the report. (#378)
- Limits the brief's critical-finding stop to a finding that a lens shows to be reachable, and its personal-data stop to the protected data that the engagement defines, which is every item of personal data in the scope when a run does not have an engagement. (#378)
- Extends the LLM02 entry of `lenses/owasp-llm-top-10.md` to record, for each model provider, the region in which it processes prompt data, how long it keeps the data, and whether it may train on the data. (#378)
- Adds the `integrations.linear` preference, with which the skills that read a ticket resolve a ticket ID such as `ABC-123` or a bare issue number as a Linear issue and read its body, comments, and open blockers through the Linear MCP tools, and with which `create-ticket` stops with a report because it cannot create a Linear issue. (#362)
- Adds the `assess-security` helper, whose commands export the reviewed tree at a commit, run gitleaks, osv-scanner, semgrep, and hadolint over it, scan it for personal data, show its source with secrets and personal data masked, and record each stage's times and results in `run.json`. (#380)
- Adds the `schema` and `validate` commands to the assess-security helper, which print the JSON Schema of a lens report or a refutation and check a file written by an agent against it. (#382)
- Adds the `coverage` command, which lists by directory the exported text files absent from every lens report's `filesRead` list, and which can rerun after each further batch of lenses. (#382)
- Adds the `merge` command, which joins the lens findings that report one flaw at one location into `merged.json` and refuses with `undecided-overlaps` until `--join` or `--keep-apart` decides every pair of findings at overlapping locations. (#382)
- Adds the `refuter-input` command, which writes each merged item's ID, label, severities, location, and flaw to `refuter-input.json` and leaves out its sources, so that the refuter argues against the flaw without knowing which lenses reported it. (#382)
- Makes the `export` command require `--purpose review` or `--purpose rehearsal`, which it records in the run record and reports in its result. (#382)
- Adds the `queue` command to the `assess-security` helper, which builds a security review's stage 5 review queue with one row per human-review trigger, shows any recommendation from `recommendations.json`, and writes the queue to `queue.json` and `queue.md`. (#383)
- Adds the `report` command to the `assess-security` helper, which refuses while any queue row lacks a disposition in `dispositions.json`, records each disposition in `run.json`, and renders the stage 6 report to `report.md` and as JSON. (#383)
- Adds the `recommendations` and `dispositions` kinds to the helper's `schema` and `validate` commands, for the files in which the run recommends and the reviewer records whether each queue row is confirmed, rejected, or changed. (#383)
- Requires each untraced flow in a lens report to state `closableByRead`, whether reading files that the lens did not read would let the trace continue, and copies the value into `merged.json` and the queue. (#383)
- Adds the Claude Code skill `assess-security`, which runs stages 0 to 6 of the security-review brief through the bundled helper and the `security-mapper`, `security-assessor`, and `security-refuter` subagents, halts at each of the brief's stops and before the reviewer's dispositions, and writes nothing remote. (#385)
- Extends `start-ticket` to route a ticket to `assess-security` when the ticket's directory contains a `security/` run directory or its body directs that skill, resuming the newest run when that run lacks a report and otherwise stopping with a pointer to the run's `report.md`. (#385)
- Adds the `checkout-conventions` rulebook, which states the commit-title format, scope, work types, commit body, pull-request body, and writing rules for an agent that has only a repository checkout, without any link, skill, helper, or deployed path that such an agent cannot follow. (#388)
- Replaces the tier summary in the `commit-conventions` rulebook with the full list of work types, each with its description, emoji, and label, generated from the `@williamthorsen/change-grammar` taxonomy. (#388)
- Adds the `review-skill-run` skill, which lists the problems of a finished skill run that the developer did not correct, such as a missing input, an ambiguous step, a guess, or a failed command, and for each one proposes a fix to the skill's own text or records feedback. (#389)
- Ends `assess-security` with a run of `review-skill-run` that keeps the reviewed codebase's names, paths, code, and findings out of every lesson, and makes one exception to the skill's ban on remote writes: a ticket about the skill's own text, which the review files only on approval. (#389)

### 🐛 Bug fixes

- Fixes the issue that the "A test asserts what its subject owns" section of `testing-conventions` stated the rule only from a parent's side, without the default that a component's tests render that component directly and without limiting a render helper that mounts the app root to journeys and to tests of the root's own wiring. (#348)
- Fixes the issue that `resolve-merge` raised a `pr-title-divergence` notice for a correct pull-request title whenever `pr.title_format` omits a field, by comparing `scope` only when the template names `{scope}`, `type` only when it names `{type}`, and `breaking` only when it names `{breaking}` or `{type}`. (#356)
- Fixes the issue that `review-pr` chose the pull-request host from the tracker integrations in `.agents/preferences.yaml` rather than from the repository's `scm` setting, which could select a tracker such as Jira that does not host pull requests. (#362)
- Fixes the issue that `validate-preferences` reported `integrations.jira.done_status` as an unrecognized key, which `--strict` treats as a failure. (#362)
- Fixes the issue that the security-review helper `assess-security.mjs` wrote the absolute path of its scratch directory into the reference of a gitleaks finding in the scanned tree. (#385)

### ♻️ Refactoring

- Moves the commit-title, scope, work-type precedence, commit-body, and pull-request body text out of `commit-conventions`, `summarize-change`, and the title reference files into partials, which lets `checkout-conventions` include the same text. (#388)

### 🧪 Tests

- Replaces the test that required the `codeassembly-agent-logic` version in the `convert-agent-prompt` skill to equal the version that `package.json` declares with `agent-logic-contract.tool.test.ts`, which runs the installed CLI and fails when a release drops or changes a command, the `--problems-file` option, an exit code, a cited `rules` section, or an output field that the skill's report reads. (#387)
- Adds `checkout-rulebook-links.unit.test.ts`, which fails when a rulebook that `tracked-guidance` in `.agents/codeassembly.yaml` names contains a Markdown link, a skill or rulebook token, or a path into a harness directory. (#388)

### ⚙️ Tooling

- Adds `scripts/sync-pinned-versions.ts`, which rewrites each `<package>@<version>` pin in the content's Markdown to the version that `package.json` declares, and runs it from `build`, from an `upgrade:post` hook after `nmr upgrade`, and from `check:content` with `--check`, in which a stale pin fails `nmr check:strict`. (#387)
- Generates the `work-type-list.md` partial from the change-grammar taxonomy during the build, and makes `check:content` fail on a stale copy. (#388)

### 📦 Dependencies

- Upgrades `codeassembly-agent-logic` from 0.25.0 to 0.29.0 and sets the `pnpm dlx` commands in the `convert-agent-prompt` skill to the same version. (#351)

## 0.15.0 — 2026-12-14

### 🎉 Features

- Adds a "Device forms" rule to `accessibility-conventions` that directs the agent to branch on the `pointer` and `hover` media features and on responsive breakpoints when the desktop and the touch form need different things, rather than degrade either form to suit the other. (#339)
- Adds a "Device verbs" rule to `ui-copy-conventions` that requires "Click" under `pointer: fine` and "Tap" under `pointer: coarse`, in place of a device-neutral verb chosen only to avoid the choice. (#339)
- Allows the explanation of an undoable action under the "Consequence at the control" rule of `accessibility-conventions` to be a tooltip on a device that hovers and a toggletip or a helper line on one that does not, while the explanation of an action that cannot be undone stays visible at rest on every device. (#339)
- Adds a closing next-steps menu to the `upgrade-dependencies` skill, which recommends `create-pr` for a change that contains only version bumps and their mechanical edits after a passing forced clean run of the quality gate, and `review-branch` for a change that contains a hand edit, a rule decision, or a package swap. (#345)

### 🐛 Bug fixes

- Fixes the issue that `refine-guidance` reported a failed push on every run under Claude Code, by pushing without `--set-upstream`, which wrote the tracking branch into `.git/config`, a file that Claude Code does not let the agent write. (#341)

### ♻️ Refactoring

- Moves `runAcli` from the `manage-jira-ticket` CLI into `effects.ts`, formerly `record-repo-effects.ts`, where it shares one exec-result helper, `runCommand`, with `runThorJira`, and brings `cli.ts` under the `max-lines` lint limit. (#337)

### 📦 Dependencies

- Upgrades `@williamthorsen/nmr` from 2.6.0 to 2.6.1 and `codeassembly-agent-logic` from 0.24.0 to 0.25.0, and updates the `convert-agent-prompt` skill's commands to run `codeassembly-agent-logic` 0.25.0. (#344)

## 0.14.0 — 2026-12-13

### 🎉 Features

- Adds a "Portable code" section to the `williamthorsen-code-layout-preferences` rulebook, which directs an agent to run `thor-repo portable search` before writing generic code, names the repository that receives extracted code for each runtime, and limits a unit of `portable/` to a top-level entry with a doc-described main export that imports only packages and sibling units. (#317)
- Adds a section to the `command-output-conventions` rulebook that directs an agent to give each long-running command a deadline, write its output straight to a file, schedule its own check on background work, and stop a stalled operation rather than wait for a completion notification that the harness never sends. (#320)
- Adds a section to the `testing-conventions` skill stating that a test of a composing component asserts the wiring, routing, and state that the component owns, and neither a behavior covered by a child's own tests nor a lower layer's representation, such as the raw value that a storage module writes. (#321)
- Adds a test-data rule to `testing-conventions` that directs a test to paste or set a value rather than type it key by key, unless keystroke handling is the subject of the test, because each keystroke reruns its handlers and spends the test's time budget. (#321)
- Adds a "Test scope" section to the `review-criteria` skill, which classifies an added or modified test that repeats its children's assertions as a Warning, directs the reviewer to read the children's tests to find the overlap, and directs a reviewer asked whether such a test is worth keeping to name the scope rule rather than propose a shorter journey through the children. (#321)
- Makes the KB skills, such as `capture-event`, `capture-feedback`, and `kb-retrieve`, resolve stores through `~/.agents/kb.local.yaml` merged over `~/.agents/kb.yaml` by bundling `@williamthorsen/kb` 0.15.0 in place of 0.14.0, and names that file in the skills as a place to set `feedback_kb` for one machine. (#323)
- Updates the `convert-agent-prompt` skill to run its `rules`, `check-coverage`, and `convert` commands with version 0.23.0 of `codeassembly-agent-logic` rather than 0.1.0. (#326)
- Adds a defect check to the draft check of `convert-agent-prompt`, which asks six questions of each guard, each action that states a condition, and each rule, such as whether it lacks a default or overlaps another rule without a stated winner, and records each hit as an `inferred-resolution` or `unhandled-case` finding. (#330)
- Extends the final report of `convert-agent-prompt` to list each `always` transition whose `meta.inferred` is true, and to state that the chart orders those steps although the prompt does not. (#330)
- Adds an instruction to run `convert-agent-prompt` in a context that does not contain the results of testing the agent, such as a fresh session or a subagent, because a converter that knows those results finds the defects that they name and stops there. (#330)
- Adds an Assessment route to the entry points of `start-ticket`, which sends a ticket to `analyze-performance`, `assess-code-health`, `assess-usability`, or `triage-spike-findings` when the ticket directory contains an assessment brief or findings artifact or the ticket body directs one of those skills, and which asks instead when the ticket directs more than one skill or a skill outside that set. (#331)
- Makes each assessment batch ticket, and each follow-up triage ticket that `triage-spike-findings` creates, open its body with a directive line such as ``Run `{skill}` on {unit}.``, which `start-ticket` routes to the named skill. (#331)
- Adds a check to `convert-agent-prompt` that moves the conditional actions of a state into a rule table (rules with an optional default and overrides) when the prompt orders them or states which of them apply, and runs `codeassembly-agent-logic` 0.24.0, the release that adds rule tables. (#333)
- Extends the final report of `convert-agent-prompt` with the number of rule tables and the name of each state whose conditional actions can be true at once, because the chart does not show the precedence among them. (#333)
- Adds a layout-and-typography lens to the `browser` brief that `assess-usability` writes, which checks alignment, spacing, and type hierarchy at 1440×900, 768×1024, and 390×844 and checks at 390×844 that the page and its table views stay fixed horizontally during a vertical swipe under touch emulation. (#334)
- Adds a heading that does not differ visibly in size or weight from its text, and a page or table view that moves sideways during a vertical scroll, to the problems that the `usability-assessor` subagent looks for on each screen. (#334)
- Adds the limit of Chromium emulation to the residual unknowns that the `assess-usability` findings document lists, for a request that reports a problem on a browser with another engine, such as Safari on an iPhone. (#334)
- Adds a `record-repo` subcommand to `manage-jira-ticket.mjs`, which records a Jira work item's repo in `thor-jira`'s ledger under the name derived from the `origin` remote, and reports a skip when `thor-jira` is not installed or `origin` is absent. (#335)
- Makes `create-ticket` record the repo of each new Jira work item through `record-repo`, so that `thor-jira issue list` shows and filters the item by repo, and report the recorded repo, the skip reason, or the `thor-jira` error without stopping the run. (#335)

### 🐛 Bug fixes

- Fixes the issue that the `pnpm dlx` commands of `convert-agent-prompt` could not find the draft and the coverage map under a sandbox, in which `$TMPDIR` names a different directory for those commands; the skill now writes both files to the output file's directory. (#330)

### 🧪 Tests

- Adds a test that fails when the `SKILL.md` of `convert-agent-prompt` names a `codeassembly-agent-logic` version other than the one that the guidance package declares as a dev dependency, which ties the skill's version to the dependency that the repository's upgrade tooling updates. (#326)

### 📦 Dependencies

- Upgrade lint packages (#316)

  Upgrades the repository's lint packages, `@williamthorsen/eslint-config-typescript` to 23.2.0 and `@williamthorsen/strict-lint` to 16.1.0, and fixes the violations that the new rules report across the repository. The fixes include replacing zod's deprecated `message` refine parameter with `error` in the `write-progress-report` schemas, which also changes that helper's rebuilt bundle.

## 0.13.0 — 2026-12-07

### 🎉 Features

- Adds an exception to the branches-and-pull-requests rule in the `williamthorsen-workflow-preferences` rulebook, which lets a repository's own guidance name a class of commit and the checks that must pass locally before such a commit goes straight to the default branch, and which forbids inferring the exemption from the kind of change. (#306)
- Adds a publish target to a prototype set's manifest, which `register` sets from `--target` on the set's first registration and defaults to `claude-artifact`, and lets `register` record a prototype without `--url`. (#310)
- Adds the `record-verdicts` and `verdicts` commands to the `index-prototypes` helper, which merge the index page's verdict rows into the set's `verdicts.json` and report the winner, the ranking, the rejections, and the stale verdicts from that file, in place of the prose rules from which the skill worked them out. (#310)
- Adds the `local` publish target to the `index-prototypes`, `prepare-prototype-brief`, and `refine-prototype` skills and the `prototype-builder` subagent, which choose `local` when the Artifact tool is not loaded, register each prototype without publishing it, and stop on a set whose recorded target the session cannot reach. (#312)
- Adds the `serve` command to the `index-prototypes` helper, which serves a `local` set's index page and files on 127.0.0.1 and merges each verdict saved on the page into the set's `verdicts.json`, refusing any request whose `Host` header names another host. (#312)
- Adds the `prototype-publishing` guidance hook to `index-prototypes`, to which a machine binds a rulebook that names a host and states how to publish a page to it, and which the prototype skills rank ahead of `claude-artifact` and `local` when they choose a set's publish target. (#313)
- Makes the `index-prototypes` helper's `render` command write a static index page for a set whose publish target is neither `claude-artifact` nor `local`, which embeds the set's recorded verdicts and shows them read-only, and makes it fail with `invalid-verdicts` when it cannot parse the verdict file. (#313)

### 🐛 Bug fixes

- Fixes the issue that `williamthorsen-workflow-preferences` left work without a ticket, and a follow-up found after the current ticket's pull request merged, outside the rule that limits a session's work on another ticket to filing that ticket. (#305)

## 0.12.1 — 2026-12-04

### 🐛 Bug fixes

- Fixes the issue that `derive-session-context` set `project_slug` to the working directory's name when the preferences set neither `project.slug` nor `repository.slug`, so that a linked worktree named after its ticket filed artifacts under the ticket number; the fallback is now the name of the repository's main checkout, a submodule's own checkout, or a bare repository's directory without its `.git` suffix. (#302)

## 0.12.0 — 2026-12-04

### 🎉 Features

- Adds a product-idea mode to `create-ticket`, which writes the ticket from the new product-idea template when a request describes an idea to explore through a round of competing prototypes. (#299)
- Makes `start-ticket` route a ticket that contains the product-idea template's `## Idea` section to the prototype round, whether or not the ticket's wording calls for competing prototypes. (#299)
- Lets `prepare-prototype-brief` take what is settled, what is out of scope, the lenses, the deliverable kind, and the write allowance from the optional sections of a product-idea ticket. (#299)
- Adds a step to `prepare-prototype-brief` that runs when neither the ticket nor the developer's ask states a decision about the product, writing the idea back to the developer, dispatching the new `idea-evaluator` subagent once per role, and settling intent and scope before any lenses are proposed, with the result recorded in an `ideation` artifact and, on the developer's approval, in the ticket's `## Settled` and `## Out of scope` sections. (#300)
- Points the Idea and Opinions stages of product development in the `williamthorsen-workflow-preferences` rulebook to the ideation step of `prepare-prototype-brief`, and adds the `ideation` artifact to those that the end vision cites. (#300)

## 0.11.1 — 2026-12-04

### Notes

- Forced version bump.

## 0.11.0 — 2026-12-01

### 🎉 Features

- Adds a "Records are evidence" section to the ticket-evaluation guidance read by `design-and-plan`, which directs the agent to judge a proposal on the user need that it serves and on the design's merits, and to propose revising a record when its judgment disagrees with it. (#261)
- Adds a principle to `assess-ticket` and the `ticket-assessor` subagent that a record's statement or silence alone never decides a relevance or advisability verdict. (#261)
- Adds an instruction to the product-development section of the `williamthorsen-workflow-preferences` rulebook to weigh the design doc as evidence rather than authority within an iteration as well as at its end. (#261)
- Adds rules to `accessibility-conventions` that require a field to offer its valid values and to report an invalid value before the action runs, a long action to show its elapsed time, and a mode outside the product, such as test data, to be controlled in a separate affordance with a notice on every view, and extends its "Consequence at the control" rule to cover what an action costs, including a cost that stays when the action fails or is cancelled. (#263)
- Adds six rules to `visual-design-conventions`: marks explained where they are drawn, fixed meanings for danger, warning, and information styles, proximity that places revealed fields inside their choice, centred SVG icons, group headings set apart from their labels, and matching controls side by side. (#263)
- Adds a vocabulary rule and a closing copy check to `ui-copy-conventions`, and tightens its label rule to require a unique noun that reads without its surroundings and its error rule to require text that the page writes and a statement of what a failed or cancelled attempt changed or cost. (#263)
- Extends the interface guidance in the plan template used by `plan` and `design-and-plan`, and in `review-criteria`, to name the new input, progress, modes, proximity, hierarchy, severity, and vocabulary rules and to include the copy check of `ui-copy-conventions`. (#263)
- Renames the output of the `convert-agent-prompt` skill to a prompt-logic file and changes its default output path from `<base>.agent-logic.json` to `<base>.prompt-logic.json`, the name that the `codeassembly-agent-logic` package uses. (#264)
- Adds a section titled "The developer's focus" to the `williamthorsen-collaboration-preferences` rulebook, which forbids an agent to bring a debug browser to the front of the developer's screen and directs it to open pages with `Target.createTarget` and `background: true` and to move the current tab with `browser_navigate` rather than call `/json/new`, `Target.activateTarget`, `Page.bringToFront`, or the `new` and `select` actions of `browser_tabs`. (#266)
- Adds a "Facts about the developer" section to the shared agent instructions, which directs an agent to treat the facts in a deployed `developer-profile` rulebook as premises of its evaluations and recommendations, to keep them out of public repositories and external requests, and to ask once for a missing fact. (#267)
- Adds a rule to `williamthorsen-collaboration-preferences` that directs an agent to hand a command that prompts for input, such as `sudo` or a browser login, to the developer's own terminal rather than through Claude Code's `!` prefix, overriding the harness prompt's suggestion of `! <command>` for an interactive login. (#273)
- Adds a selected-state rule to the `visual-design-conventions` rulebook, which states that a toggle's, a radio's, a segmented control's, or a list's selected state never takes the primary action's fill, and adds that condition to the rulebook's browser check and to the screen checks of the `usability-assessor` subagent. (#278)
- Adds a rule to the `williamthorsen-collaboration-preferences` rulebook that directs an agent to keep its work independent of the developer's use of the machine, such as through a headless browser or input sent by the DevTools protocol, and limits a step that needs exclusive use of the machine or an application to one ask made before the step starts. (#279)
- Adds a standard demo band for prototype pages, with a controls row that stays at the top of the viewport (the `{id} {title}` line, Previous, Next, Reset, the step caption, the view jumps, the option groups, and a Notes toggle), which the new `band` command of the `index-prototypes` helper writes into a page from a `.band.json` data file and the page's `window.demoHooks`. (#283)
- Adds the `band-data` and `band-example` commands to the `index-prototypes` helper, which read the band data back out of a page and print a sample of the data with a skeleton of `window.demoHooks` for a builder to adapt. (#283)
- Directs `prepare-prototype-brief`, `prototype-builder`, and `refine-prototype` to write each page's band with `band` and keep its data beside the page, in place of a band that the builder writes by hand. (#283)
- Extends `register` to check a page's demo band as well as its `<title>`, reporting `legacy-band` for a hand-written `data-demo` element, `band-missing` for a page without a band, and `band-mismatch` for a band whose data is unreadable, whose first line is not the prototype's `{id} {title}`, or whose markup differs from the rendering of its own data. (#283)
- Makes desktop the primary viewport of the page that `prepare-prototype-brief` specifies, replacing the phone-width constraint with a usability floor of 360 CSS pixels and a requirement that a layout rule serving a narrow viewport never narrows, hides, or degrades the desktop layout. (#283)
- Adds a rule to the `command-output-conventions` rulebook that directs an agent to read another tool's structured output, such as `--json` or `--porcelain`, when the tool offers one, and to confirm from the tool's help or a read-only probe that the subcommand emits that form rather than only accepting the flag. (#284)
- Adds a rule to the title voice in `title-voice.md` that forbids a ticket or change title from naming a person, and directs a name that the work needs to the ticket's body. (#289)
- Adds a "People's names" rule to the `commit-conventions` rulebook that forbids a commit title or body, the merge commit's included, from naming a person, except in an attribution trailer such as `Co-authored-by` or in a change whose subject is the name, such as a `CODEOWNERS` entry. (#289)
- Adds who did the work, asked for it, or raised it to the facts that the `entry-drafter` subagent leaves out of the lede and entries of a pull-request description. (#289)
- Adds a "Workspace packages" section to `naming-conventions.md` that caps a workspace package's directory name at 20 characters, not counting a prefix that every package shares, and directs the author to drop each word that the package's contents or the repository already imply, because the directory name is the `{scope}` of every commit title and the package name prefixes every release tag. (#292)
- Adds a `--sources` flag to the `kb-add` helper, which takes one URL or reference per use, keeps commas inside a value, drops duplicates, and writes the values to the note's frontmatter `sources` list. (#294)
- Updates the `kb-add` skill to have the agent choose the note's sources, show them in the proposal, and include them in the check that it makes before passing `--shared`. (#294)
- Directs `kb-add` to choose a note's knowledge base by the `scope` and `kind` declared in each KB's `.kb/config.yaml`, to redirect the write with `--kb` when another KB's scope fits the note better than the discovered KB's, and never to infer a scope from a KB's name, its registry `description`, or its being `default_kb`. (#295)
- Adds a `knowledgeBases` list to the `kb-add --survey` output and to the details of the `missing-destination`, `no-default`, and `no-kb-resolvable` failures, which reports every registered KB with its declared `scope`, `kind`, `repo`, and `readonly` flag, and adds the surveyed KB's own declaration to the survey. (#295)

### 🐛 Bug fixes

- Fixes the issue that the Handoffs section of `williamthorsen-collaboration-preferences` did not treat as a handoff a move that substitutes for one, such as deferring a step to a fresh session or hand-building a substitute for a missing tool, or a step that an earlier handoff or plan had assigned to the developer. (#272)
- Fixes the issue that the action-items sweep inlined by turn-closing skills did not check the draft for a step handed to the developer, such as "this one's yours" or a deferral to a fresh session that does not name the invocation that the session runs. (#272)
- Fixes the issue that the proposed-change gate in `review-criteria` and the finding scheme let a review finding make the author's action conditional on a check that the reviewer could run, such as reading a dependency's documentation. (#272)
- Fixes the issue that the blocked-step menu in `review-branch` suggested running a login command through the `!` prefix, which fails when the command prompts for input. (#273)
- Fixes the issue that the `option-format` partial did not exclude a release wait, a publish cycle, time in review, or a new branch, worktree, or session from an option's pros and cons, by adding a "Merits, not logistics" test that admits a delay only when the bullet names its effect on the code or the total effort. (#274)
- Fixes the issue that an agent answered a developer's question and then kept working in the same turn, by adding a "Questions end the turn" section to the `collaborate` skill that directs the agent to stop after the answer and states that a proposal, a correction, agreement with one premise, or a request to plan does not authorize the work. (#275)
- Fixes the issue that the `option-format` partial let an agent treat an ask that the developer was still questioning or commenting on as decided, by stating that the gate decides a field only when the agent raises it. (#275)
- Fixes the issue that `prototype-builder` skipped its browser check without reporting it when its `prototype-browser` MCP server was not loaded, such as under settings that load only an allowlist of MCP servers, by directing the builder to attach to a headless debug browser of its own with `playwright-core` and to name in its reply each check that did not run, or to reply `Artifact tool unavailable: {output}` when it cannot publish the page. (#286)
- Fixes the issue that `prepare-prototype-brief` dispatched a builder a second time, into the same limit, when the Artifact tool was not available to that builder, by directing the skill to publish the builder's page from its own session and to leave the lens out of the round only when that publish fails too. (#286)
- Fixes the issue that the focus rule in `williamthorsen-collaboration-preferences` let an agent skip a check that needed the debug browser, by stating that the rule never justifies skipping a step and by directing the agent to launch the browser with `thor-chrome`, or to ask once for the launch when `thor-chrome` refuses it. (#287)

### 📚 Documentation

- Adds a "Developer profile" section to the `codeassembly-guidance` README, which explains with an example that each user writes the `developer-profile` rulebook in a private content source and selects it under `rulebooks.use`. (#267)

## 0.10.0 — 2026-11-24

### 🎉 Features

- Adds a "Public repositories" section to the shared `AGENTS.md`, which directs an agent to check a repository's visibility with `gh repo view` before writing a reference to it, or a fact learned from it, into an issue, a pull request, a comment, a commit message, or a tracked file of a public repository, and to describe a private repository or one that it cannot check without naming it. (#254)
- Directs each skill that writes a title, a body, or a comment to GitHub to run `check-public-references.mjs` on the same title, body file, and `--repo` before the `gh` call, and to stop when the helper refuses a reference to a private repository in a write to a public one. (#255)
- Directs `merge-gh-pr` to run `check-public-references.mjs` on the merge title and body files before it merges, and to refuse the merge when the helper reports a private reference, because a squash merge onto a protected default branch publishes a commit message that cannot be amended. (#255)
- Adds the `codeassembly-guidance/skills/convert-agent-prompt/SKILL.md` subpath export, which resolves under Node and Vite to the self-contained `convert-agent-prompt` skill file, while every other file under `content/` stays unexported. (#258)

### 🏗️ Internal features

- Adds the `check-public-references.mjs` helper, which refuses a title or body for a public GitHub repository when the text references a repository that GitHub does not report as public, and exits 1 on that refusal. (#254)
- Removes the names of private repositories from tracked files, replacing them in a code comment, a skill-data example, and test fixtures with public or neutral names. (#254)

## 0.9.0 — 2026-11-22

### 🎉 Features

- Adds a rule to the `testing-conventions` skill that weighs an expensive test's cost on every run against the impact and likelihood of the defect that it catches, at the project's declared stage, and holds a regression test for a fix to the same check. (#243)
- Rules out in `testing-conventions` a test that runs the project's own build to inspect its output, directing that check to the build step that CI runs, and limits the smoke example to entry points that the repository authors, which excludes a build or an export pipeline. (#243)
- Adds a Warning to the `review-criteria` skill for an expensive test whose cost outweighs its defect or that runs the build to inspect its output, a finding that an explanation of why a cheaper tier cannot observe the case does not clear. (#243)
- Names, in the `testing-conventions` skill, the change's plan or its pull-request description's `## Notes for reviewers` as the place to state which rule ruled out each candidate test and what risk is left uncaught when a change merges without a test. (#243)
- Makes `start-ticket` ask which skill opens the work, rather than invoke one, when the ticket directory contains both spike and prototype artifacts, when a feature plan is newer than the artifacts of the matched spike or prototype route, or when a route's judgment by reading supports both outcomes. (#249)
- Ends the reports of `triage-feedback`, `triage-spike-findings`, `wrap-up`, and `pull-from-backlog` with a line that names `start-ticket` as the command that starts each ticket in its own worktree. (#249)
- Has `create-ticket` close with an offer to invoke `start-ticket` when the developer invoked `create-ticket` directly in an interactive session and the new ticket is the branch's own. (#249)
- Adds a rule to the `williamthorsen-workflow-preferences` rulebook that directs the agent to name `start-ticket`, and not another entry skill, when it tells the developer how to start or resume a ticket in a fresh session. (#249)
- Reduces each launch prompt of a plan-time split to the `start-ticket` invocation alone, and directs the agent to write a constraint that a piece's session needs into the "## Dependencies" section of that piece's plan, or into the ticket's "## Context" when the piece does not have a plan. (#249)
- Adds the `record-external-operation` skill to the `recommended` collection, which keeps one `docs/operations/{service}.md` per hosted service with each resource's current state, its credentials by name and location, the steps to recreate and remove it, and a history list, and which checks those documents with a `scan` command that exits 1 on a secret-shaped value. (#250)
- Adds an "Operations on hosted services" section to the shared agent instructions, which directs an agent to read `docs/operations/{service}.md` before it creates, changes, or deletes a resource, a setting, a variable, or a credential on a hosted service, and to record the operation with `record-external-operation` after it succeeds. (#250)
- Adds routes to `start-ticket` for the stages after implementation, which invoke `respond-to-review` when the newest review has findings without a response, report an open pull request's state and the step that remains rather than treating the ticket as done, review a split piece against its stored diff base, and ask which skill comes next for a branch that has commits. (#251)
- Adds `--set-diff-base` and `--clear-diff-base` to `derive-session-context`, which store and remove a branch's diff base in its git config, and adds the stored value to the manifest as `diff_base`. (#251)
- Adds a `state` subcommand to `resolve-review-run`, which reports whether the active review run contains a review, the run's newest review or response, and the newest review's count of actionable findings. (#251)
- Changes the split that `implement-plan` makes after implementation to store each piece's diff base and to give each piece a launch prompt that invokes only `start-ticket`, moving the facts that the prompt listed into the piece's ticket. (#251)

### 🐛 Bug fixes

- Fixes the issue that every prototype in a `prepare-prototype-brief` round used the brief's own words on its buttons and counts, by requiring each user-facing word in the brief to be the conventional word of comparable products or to be listed under a new "Working terms" section, for which each builder chooses its own wording. (#242)
- Fixes the issue that the publish gate printed by `list-implementation-order` read `📦 publish {package}, upgrade in {prefixes}`, which implied an existing dependency and named repositories rather than tickets, by naming the tickets that wait for the release instead, as in `📦 publish tank, needed by wo.1000, cs.75`. (#252)

## 0.8.1 — 2026-11-21

### 🐛 Bug fixes

- Fixes the issue that the `ui-copy-conventions` rulebook covered tours, onboarding decks, and walkthroughs, which introduce the product to a first-time reader, with rules written for a person who returns to the page. (#235)
- Fixes the issue that agents created an authorized worktree with `git worktree add`, which skips the repository's setup hooks, by directing them in the `williamthorsen-workflow-preferences` rulebook to run `wt switch --create <branch>` or `wt switch <branch>` without a path or `--yes`. (#237)
- Fixes the issue that the `typescript-testing-conventions` skill taught importing `silenceConsole` and `captureStdio` from the `/candidate` subpaths, from which `@williamthorsen/toolbelt.vitest` 0.14.0 and `@williamthorsen/toolbelt.testing` 0.9.0 no longer export them. (#239)

## 0.8.0 — 2026-11-20

### 🎉 Features

- Changes `review-branch` to reflow each comment line that the diff adds or modifies and that exceeds the `max_line_length` set by `.editorconfig`, commit the reflow with `create-commit`, and list it in a new "Applied reflows" section of the review, rather than report it as a finding; a review of a pull request, or of a file with uncommitted changes, still reports the line as a finding. (#196)
- Adds a width item to the diff-audit checklist used by `implement-plan`, `respond-to-review`, and `revise-comments`, which directs the agent to reflow each comment line in its own hunks that exceeds the `.editorconfig` `max_line_length`, changing only whitespace. (#196)
- Adds to the `recommended` collection the `cross-repo-migration-conventions` rulebook, which covers the umbrella ticket and its one child per repository, shared runtimes moved before the repositories that use them, contract changes decided before any child acts, and a comment on the umbrella that each child posts before merge. (#197)
- Adds to `williamthorsen-ticketing-preferences` a reference to `cross-repo-migration-conventions` for a change that migrates many repositories to a new version or convention. (#197)
- Adds a requirement to the `williamthorsen-ticketing-preferences` rulebook to estimate the layers, subsystems, and approximate source and test lines of work that spans several layers or adds a new subsystem before its ticket count is decided, and to recommend the split when each piece can be merged and verified on its own, and has the `design-and-plan` ticket checkpoint present that split as the recommended option of a menu. (#202)
- Directs `list-implementation-order` to pass the repository in which a ticket outside GitHub is implemented, through the helper's new `--external "[REPOSITORY:]KEY=Title"` form, which the helper uses to label that ticket with the repository's prefix, such as `mc.MAC-7`. (#206)
- Lower-cases the repository prefixes in the implementation-order list, such as `cg.12` in place of `CG.12`, to set them apart from an upper-case Jira key. (#206)
- Adds a durability check to `summarize-change` that rejects a lede, entry, or migration stating the change's delivery state in a main or subordinate clause, and adds a step that the change needs in order to take effect, such as a deploy or a sync, to the facts that `## Notes for reviewers` contains. (#207)
- Adds a convention to `create-ticket`, `design-and-plan`, and `align-ticket-with-implementation` that limits a code ticket's acceptance criteria to those that its pull request's tests, checks, or review can show to hold or fail at merge, and directs the agent to move a criterion that depends on elapsed time, deployed state, or a run against shared data to the ticket that consumes the change. (#208)
- Adds a criterion-settleability facet to the ticket evaluation used by `design-and-plan` and by the advisability dimension of `assess-ticket`, which reports each acceptance criterion of a code ticket that its pull request cannot show to hold or fail at merge, together with the ticket to which the criterion moves. (#208)
- Adds the `write-progress-report` skill, which writes a customer-facing progress report from a tracker or an `--items` file, with one section per workstream that states its health and lists the items that need the customer's input, are done, are in progress, or are planned. (#213)
- Adds `list-gh-progress-items`, which `write-progress-report` calls for `--source github` to read a repository's GitHub issues as report items, treating each parent issue as a workstream and each issue labeled `needs-input` as an ask of the customer. (#213)
- Adds `confluence` to the values of the `write-progress-report` skill's `--format` argument, which renders the report in Confluence storage format (the XML that Confluence stores as a page body), with health and statuses as status lozenges and dates as date elements that Confluence shows in the reader's locale. (#215)
- Adds `project_artifact_dir` (`{artifact_base_dir}/projects/{project_slug}`) and `ticket_dir` (`{project_artifact_dir}/tickets/{ticket_id}`, or `null` when the branch does not name a ticket) to the session-context manifest that `derive-session-context` emits. (#219)
- Changes `save-artifact` and every other skill that saves or reads artifacts to take the artifact directories from the manifest, with `save-artifact` stating the fallback for a `null` `ticket_dir`, which generates a ticket ID and saves under `{project_artifact_dir}/tickets/{generated id}`. (#219)
- Adds to the `recommended` collection the `visual-design-conventions` rulebook, which states the visual-design rules that hold whatever the style: padding inside a bordered or filled container, alignment with another block, marks only on the exception, colour as a way to tell kinds and states apart, an appearance that follows each element's role, the product's own name and favicon, and a browser check of each changed view. (#220)
- Adds to the `williamthorsen` collection the `williamthorsen-visual-design-preferences` rulebook, which prefers a quiet colour scheme, with muted hues on neutral surfaces that each encode a kind or a state, to a monochrome one. (#220)
- Adds `visual-design-conventions` beside `accessibility-conventions` to the floor that the planning, building, assessment, and review skills and the `usability-assessor` subagent set for an interface, including the rulebook's browser check of each changed view. (#220)
- Adds the "Consequence at the control" rule to `accessibility-conventions`, which requires the explanation of an action that cannot be undone to be visible at rest, allows a toggletip for one that can be undone, and never accepts a hover-only tooltip as the only explanation. (#221)
- Opens `accessibility-conventions` with a statement that its rules are floors, and directs agents to aim beyond them by following an established model, as the named-model rule describes. (#221)
- Extends the helper-text rule of `ui-copy-conventions` to say what an action's consequence explanation states, and counts that explanation toward the copy budget's one line of helper text. (#221)
- Adds the consequence-at-the-control rule to the skills and the subagent that list the accessibility rules that they apply, among them `review-criteria`, `prepare-prototype-brief`, and the `usability-assessor` per-screen checklist. (#221)
- Adds a `close` subcommand to `manage-jira-ticket.mjs`, which posts a Markdown body as a comment unless an existing comment opens with the body's first line, then transitions the work item to the status that the new `integrations.jira.done_status` preference names (default `Done`) unless its status category is already done. (#225)
- Extends the closing post of the spike skills and the close of the triage ticket in `triage-spike-findings` to Jira tickets through `manage-jira-ticket.mjs close`; the guidance previously named only `gh issue close`, which does not close a Jira ticket. (#225)
- Extends `triage-spike-findings` to run on Jira as well as GitHub, adding a `platform` field to the dispositions record so that the record accepts work item keys such as `PROJ-123`, and creating each Jira ticket under the triage ticket's parent in place of an umbrella. (#227)
- Makes `analyze-performance`, `assess-code-health`, `assess-usability`, and `investigate-spike` name `triage-spike-findings` as the next step only for a ticket on GitHub or Jira, and name the findings left for disposal by hand for a ticket on any other platform. (#227)
- Adds a rule to the `williamthorsen-ticketing-preferences` rulebook that splits adding a package to a monorepo into two tickets: an empty scaffold with its documentation and package references that passes the repository's checks on its own, and the package's functionality, blocked by the scaffold. (#229)
- Changes `create-commit` to record a scaffold that passes the repository's checks and is fully wired as a commit of its own, while a scaffold that a later change fills in still goes into that change. (#229)
- Requires in the `visual-design-conventions` rulebook that text and elements within a block be start-aligned and a column of numbers end-aligned, limits centring to a viewport-centred dialog, a single-line label in a button or a tag, and an icon in a square control, and adds a matching item to the rulebook's browser check. (#231)
- Adds the `--umbrella` flag to `create-ticket`, which on Jira creates the ticket at the issue type that the new `integrations.jira.umbrella_issue_type` preference sets, `Epic` by default, so that Jira accepts it as the parent of its child tickets. (#232)

### 🐛 Bug fixes

- Fixes the issue that `assess-ticket` prescribed a plain numbered list of next-step actions, which the ambient option format overrode on every run, by including the shared option format and marking each action at the strength that the evidence behind its verdict supports. (#193)
- Fixes the issue that `condense-branch` left uncommitted changes in a stash shared by every worktree of the repository, or folded them into the condensed commit through `git add --all` when the stash was skipped. (#195)
- Fixes the issue that `review-pr` passed its session-context values only to `review-branch`'s steps 4–9, which left out the step that saves the review. (#196)
- Fixes the issue that `list-implementation-order` listed an umbrella ticket, one that has sub-issues, as a ticket to implement, although its children do its work. (#199)
- Fixes the issue that `entry-drafter` could write a change's delivery state, such as "takes effect once deployed", into the lede or an entry, which the merge commit keeps after the statement becomes false. (#207)
- Fixes the issue that `williamthorsen-workflow-preferences` did not stop a session from creating a branch, a worktree, or commits in a repository or ticket other than its own, and that its cross-repo sequencing rule told the session to make the upstream change itself. (#214)
- Fixes the issue that `create-ticket` reversed a Jira blocked-by link by putting the blocker in the `--out` option of `acli jira workitem link create`, when `--in` is the option that names the blocker. (#227)
- Fixes the issue that `triage-spike-findings` did not create an umbrella on Jira and parented each new ticket to the triage ticket's parent, by having it create the umbrella on Jira as on GitHub and parent each child ticket to it. (#232)
- Fixes the issue that `create-ticket` gave a Jira child of a level-0 parent, such as a `Task`, the child's own issue type, which Jira rejects under that parent, and makes `create-ticket` create the child as a subtask at the type that the new `integrations.jira.subtask_issue_type` setting declares (`Subtask` by default). (#233)

### ⚡ Performance

- Cuts about 110 words from the shared `AGENTS.md` and the plain-speech partial, both loaded into every session, by removing a redundant example, a sentence of rationale, a repeated repair, and three sentences that describe skills or tickets without directing the agent. (#190)
- Cuts the prompt-formatting rules that the option-format and action-items guidance already states from the ambient `williamthorsen-collaboration-preferences` rulebook, which shrinks from 11,919 to 6,031 bytes in every session that loads it. (#191)
- Removes the note "(Reinforces the rule in `AGENTS.md`: intentional redundancy.)" from the option-format directive in the skills that link to the option format, because the rulebook no longer states that rule. (#191)
- Cuts the `williamthorsen-writing-preferences` rulebook from 9,234 to 7,246 bytes by moving three rarely needed reduced-object-relative cases into `skills/_data/reduced-object-relatives.md`, which the rule links to, and by removing passages that the remaining rules already direct. (#192)

### ♻️ Refactoring

- Replaces the inline `error instanceof Error ? error.message : String(error)` expression in the guidance helpers with `describeError` from `@williamthorsen/toolbelt.errors`, and moves the error report of the `codeassembly-validate-preferences` bin into a new `runValidatePreferencesCommand` function, which the bin and the helper's entry point both call. (#201)

### ⚙️ Tooling

- Regenerates the tracked `revise-prose.mjs` bundle from its current source, a rebuild that changes only identifiers renamed by the minifier. (#219)

## 0.7.0 — 2026-11-14

### 🎉 Features

- Makes `prepare-prototype-brief` post the approved brief on the ticket as a comment without asking a second time, with a summary line that names the lenses and the brief artifact and the full brief in a collapsed `<details>` block, and skips the post when an earlier run already posted it. (#145)
- Adds the `merge.approval` preference, whose value `auto` makes `merge-pr` merge without its approval gate when the pull request is on GitHub and not breaking, its merge state is `CLEAN` or `HAS_HOOKS`, and the run neither reports a notice nor makes a decision of its own. (#147)
- Adds the `--confirm` option to `merge-pr`, which shows the approval gate for one run when `merge.approval` is `auto`. (#147)
- Adds the `project.stages` key to `.agents/preferences.yaml`, which declares the maturity, sensitivity, or audience of one subdirectory, and which `derive-session-context` reports as `project_stages` with each inherited value filled in, so that `plan` and `design-and-plan` apply the stage of the subdirectory that contains the work. (#150)
- Adds `exploration` as a `project.maturity` value, below `hobby`, for work whose output is still taking shape and that nothing depends on yet. (#150)
- Directs `plan` and `design-and-plan` to verify unsettled output, such as output at the `exploration` maturity or from a prototype, through a round in which the developer reads it on real inputs, and to plan golden references, answer keys, and evals only as tasks that follow the developer's approval of an output. (#150)
- Adds an optional `## Notes for reviewers` section to the change summary written by `summarize-change`, along with a reader test that each line of that section, `## Why`, and `## How to test` must pass by changing what a reviewer who hasn't read the ticket checks or decides. (#151)
- Directs `create-pr` to include `## Notes for reviewers` in the pull-request body and not to add a section, a note, or a test plan of its own. (#151)
- Narrows the instruction in the shared `AGENTS.md`, `align-ticket-with-implementation`, and `review-branch` that had an agent report every divergence from the ticket's proposal in the pull-request description: It now names `## Notes for reviewers` and applies only to a divergence that changes what a reviewer checks. (#151)
- Replaces the key-value completion lines at the end of `merge-pr`, `merge-gh-pr`, and `merge-bb-pr` replies with an outcome summary under a heading that states whether the PR was merged. (#158)
- Adds a `summary` field to the JSON that `merge-gh-pr.mjs` prints after a confirmed merge, and changes the script to print a JSON object containing only `summary` on stdout when the merge is refused, fails, or cannot be confirmed. (#158)
- Adds the ticket's close to the closing-post offer that ends a spike, so that one consent from the developer posts the conclusion and closes the ticket as completed, and a rerun skips whichever of the two writes is already done. (#159)
- Makes `merge-pr` take its merge strategy and branch deletion from the `merge.strategy` (`squash`, `merge`, or `rebase`) and `merge.deletion_strategy` (`both`, `remote`, or `none`) preferences, which `derive-session-context` reports as `merge_strategy` and `merge_deletion_strategy` and which the `--strategy` and `--delete` flags override for one run. (#160)
- Makes `derive-session-context` name the preferences file that contains an invalid value when it rejects one, in addition to the key and the accepted values. (#160)
- Adds the `list-implementation-order` skill, which prints the conversation's open tickets as a tree in implementation order for a narrow column, with each ticket indented under its blocker, the blockers that the indent does not show, and a line for each change that must be published and upgraded in a consuming repository before a blocked ticket can start. (#163)
- Changes the merged summary of `merge-gh-pr` and `merge-bb-pr` to a heading that names the target branch, the strategy, and the short merge commit hash, followed by labelled lines for the commit title, the PR link, and the remote branch deletion, with `merge-gh-pr` reading the commit title from GitHub after the merge and falling back to the submitted title, or to `unavailable`, when the read fails. (#164)
- Changes the refusal summary of `merge-pr`, `merge-gh-pr`, and `merge-bb-pr` to a `## ❌ Not merged` heading followed by `PR:` and `Reason:` lines, and gives the unconfirmed-merge summary of `merge-gh-pr` the same layout under `## ⚠️ Merge not confirmed`. (#164)
- Adds the implementation-order list, which shows the order, the blockers, and the publish gates of the tickets, to the output of a split's launch prompts and of the `triage-spike-findings`, `triage-feedback`, and `wrap-up` reports whenever the run creates two or more tickets. (#165)
- Adds each `kb.yaml` registry entry that declares `in_default_scope: true` to the default scope of `kb-retrieve` and `kb-retrieve-events`, which previously searched only the discovered `.kb/` and the registry's `default_kb` unless `--all-kbs` was passed. (#172)
- Makes `kb-add` refuse a write into a KB whose `visibility` is `shared` with a `shared-kb` error unless the invocation passes the new `--shared` flag, refuse a write with `invalid-config` when the KB's `.kb/config.yaml` is malformed, and report the KB's `visibility` in the `--survey` result. (#173)
- Makes `capture-event` refuse a fresh capture into a store whose `visibility` is `shared` with a `shared-store` error unless the invocation passes the new `--shared` flag, and with `invalid-config` when the store's `.kb/config.yaml` is malformed, while leaving `--amend` exempt. (#173)
- Adds a rule to the `capture-feedback` and `migrate-feedback-memories` skills that permits `--shared` only on a retry after a `shared-store` refusal and only for a record that contains nothing unfit for the store's collaborators, and that leaves any other record uncaptured rather than redirected to another store. (#173)
- Adds `unsearchedPrivateStores` to the output of the `kb-retrieve` and `kb-retrieve-events` helpers, listing each registered store whose visibility is `private` and that the recall did not search, and directs the agent in both skills to report such a recall as partial and to name, for each store, the `--store` or `--all-kbs` flag that would include it, or that its path needs fixing. (#174)
- Adds a rule to the `williamthorsen-ticketing-preferences` rulebook that limits a ticket to work in one repository and directs that a change needing two or more repositories get one ticket per repository, with the merge order, upstream first, recorded as blocked-by relations. (#179)
- Makes `triage-spike-findings`, on a run given a batch, close the follow-up triage ticket as completed without a closing post once it posts the dispositions comment, and lists that close in the run's single confirmation and in its report. (#180)

### 🐛 Bug fixes

- Fixes the issue that the `live-worktree-policy` rulebook's example of the `{path}.live` naming gave `~/repos/projects/codeassembly` paths, when the repository is cloned under `~/repos/oss/`. (#157)
- Fixes the issue that `--store` in `kb-retrieve` and `kb-retrieve-events` resolved a name against the user-level `kb.yaml` alone and did not find a store registered only in the project's `kb.yaml`. (#174)
- Fixes the issue that the Split rule in the `next-steps-after-plan` partial never recommended splitting a small plan that touches two or more repositories, because the rule required every plan to be too large for one implement-and-review pass. (#179)

### ♻️ Refactoring

- Moves the implementation-order helper out of the `list-implementation-order` skill's directory into its own `skills/implementation-order/` directory as `implementation-order.mjs`, so that each skill that prints the implementation-order list runs it from one shared path. (#165)

### 🧪 Tests

- Moves the URL-construction tests from `compose-manifest.unit.test.ts` into a new `compose-manifest.urls.unit.test.ts`, which brings the original file under the 500-line limit set by the `max-lines` rule. (#149)
- Rewrites the skill-name regex in `entry-points.unit.test.ts` as a `String.raw` template, as the `prefer-string-raw` rule requires, without changing the resulting regex. (#149)

## 0.6.0 — 2026-11-09

### 🎉 Features

- Adds the `analyze-performance` skill, which measures each page of a site for mobile and desktop through the PageSpeed Insights API or the Lighthouse CLI, reports field data from real users apart from lab data, and writes a `performance-findings` artifact that ranks improvements by expected effect, with the evidence, the metric, and the effort of each. (#5)
- Lets `triage-spike-findings` take a `performance-findings` artifact as input, so that it can create tickets for the improvements that `analyze-performance` ranks. (#5)
- Adds the `dead-code`, `duplication`, and `dependency-graph` sensors to `assess-code-health`'s `sense` command, which runs knip, jscpd, and dependency-cruiser on every invocation and limits their rows to the unit's tracked, non-excluded files. (#92)
- Adds an `importers` count to each hotspot row in the sense document, taken from the dependency graph and null when the graph does not list the file. (#92)
- Adds an "Unexpected crashes" section to the `cli-conventions` rulebook, which directs a tool to report a crash as `<bin>: internal error: <message>` followed by the stack frames, printed without a debug flag, and to exit 1, so that a reader can tell a bug in the tool from a handled error. (#94)
- Adds the `machine-readable-output-conventions` rulebook, delivered as the `consult-machine-readable-output-conventions` skill, which requires a result shown to a person to be available as structured data rendered from the same object and states rules for canonical values, data embedded in a page, redaction of sensitive fields, and a journal of domain events. (#103)
- Adds `machine-readable-output-conventions` to the `recommended` collection, which deploys it to every project that declares the collection. (#103)
- Adds a "Time-driven behavior" section to the `testing-conventions` skill, which directs a test author to fake the clock and advance it explicitly, to wait on a condition with a deadline when the timer runs in another process, and to run a changed test repeatedly under CPU load before committing it. (#107)
- Adds a matching "Time-driven behavior" section to `typescript-testing-conventions`, which shows a fake-timer Vitest test that moves time with `vi.advanceTimersByTimeAsync` and describes how to run several copies of `vitest run <file> --repeats <n>` at once to put the machine under CPU load. (#107)
- Adds a "Findings batches" section to `spike-conventions.md`, which caps a triage batch at 10 items, gives each batch a ticket of its own, and shapes an assessment of several units as an umbrella with one child per unit, each blocked by the one before it. (#108)
- Limits `triage-spike-findings` to one batch per triage ticket and has it create a follow-up triage ticket for each later batch, each blocked by the one before it and linked back to the triage ticket, so that every item still receives a disposition. (#108)
- Lowers the default per-lens proposal cap of `assess-code-health` from 10 to 2, so that its five lenses produce at most 10 proposals for one unit. (#108)
- Directs `plan`, `design-and-plan`, and `create-ticket` to scope a ticket or task that schedules an assessment or a triage of findings to one batch. (#108)
- Changes the grade definitions shared by `triage-spike-findings` and `disposition-challenger` to grade an item from `assess-code-health` by the code that the change leaves, so that the one-time cost of the change no longer lowers the item's confidence or value. (#109)
- Adds a working-directory argument to `create-commit`, which runs every git call, the ticket-ref lookup, and the title rendering against that worktree. (#110)
- Adds a rule to `williamthorsen-workflow-preferences` that directs a session working in a worktree other than its cwd to pass that worktree to every skill that takes a working directory, or to commit inline with `git -C`. (#110)
- Adds a "TypeScript packages" section to the `machine-readable-output-conventions` rulebook that names `@williamthorsen/readout`, `@williamthorsen/readout-journal`, and `@williamthorsen/readout-react` and the rules that each one implements, and states that the rules remain the contract whether or not an implementation uses them. (#113)
- Adds a "Machine-readable results" section to the `williamthorsen-typescript-preferences` rulebook that directs an agent to build a result or a journal on the readout packages rather than by hand. (#113)
- Adds a `--resweep` flag to `revise-prose`, which dispatches every versioned rule to every file whatever coverage `.agents/revise-prose.yaml` records, while recorded rejections still suppress their sites. (#114)
- Adds the optional `provenance.parent` field to plan provenance, which `refine-plan` sets on every revised plan to the file name, without its directory, of the plan that it revised. (#117)
- Adds rules to `accessibility-conventions` that have an agent follow the established model that a feature resembles, place a control that opens or closes a region at that region's edge or in a persistent toolbar, and give a toggle a visible on state, an `aria-expanded` or `aria-pressed` attribute, and one label for both states, and adds toggling each toggle to the rulebook's browser check. (#118)
- Exempts a toggle from the `ui-copy-conventions` rule that buttons are verbs, since a toggle's label names what it governs and stays the same in both states. (#118)
- Has `design-and-plan`, `prepare-prototype-brief`, `refine-prototype`, and the shared plan template apply the new control rules when a design is chosen or a control is added or moved, with any departure from the named model recorded together with its reason. (#118)
- Adds a "Glanceable state" section to the `accessibility-conventions` rulebook, which requires that a state for which a reader scans a list or table be marked by colour with a second cue, a symbol, grouping, or sort order rather than by text alone, and which states that a restraint on colour never excuses hiding such a state. (#120)
- Adds a rule to `accessibility-conventions` that a button outside a toolbar has a border or fill at rest that meets 3:1 contrast against its surface, and extends the rulebook's browser check to cover this rule and the glanceable-state rule. (#120)
- Names both rules in `prepare-prototype-brief`, `refine-prototype`, and the `usability-assessor` subagent, names the glanceable-state rule in `review-criteria` and the plan template's interface guidance, and adds a criterion to the judging section of every prototype brief that treats a list whose items must each be read to find a scanned state as a defect. (#120)
- Adds the `prototype-builder` subagent, which builds one prototype for one lens of a brief and checks its page in a headless Playwright browser apart from the dispatching session's, and makes `prepare-prototype-brief` and `index-prototypes` dispatch it for each prototype that a subagent builds. (#126)
- Adds the `index-prototypes probe-targets --endpoint <url>` command, which closes each page target of a browser's DevTools endpoint that does not answer a probe within 5 seconds, and directs `index-prototypes` to run it when a Playwright call times out and to report each closed page's prototype as defective. (#126)
- Makes the brief composed by `prepare-prototype-brief` require every iterative loop in a prototype, such as an animation or a retry, to stop after a fixed number of iterations or a time limit, because a loop that does not end hangs the page's renderer. (#126)
- Sets the browser title of the index page to `{set title} - Prototypes` and directs `prototype-builder` and `/refine-prototype` to title each prototype page `{set title} - {id} {title}`, so that a developer judging a round can tell its tabs apart. (#130)
- Makes the `index-prototypes` helper's `register` command fail with `title-mismatch` when the `--source` page's `<title>` is missing or differs from `{set title} - {id} {title}`, and with `source-not-found` when the source is not a readable file. (#130)
- Adds the `investigate-spike` skill, which works a spike plan's investigation steps within its timebox, saves the answers and recommendations as a `spike-findings` artifact that `triage-spike-findings` accepts, and offers the closing post on the ticket. (#132)
- Changes the post-plan menu's 🔬 Investigate option, which previously left the agent to work a spike plan without a skill, to invoke `investigate-spike` with the plan and the ticket. (#132)
- Adds the `start-ticket` skill, which chooses the skill that opens the work in a ticket's worktree (such as `design-and-plan`, `plan`, `refine-plan`, `implement-plan`, `investigate-spike`, or `triage-spike-findings`) from the ticket's state, its pull request, and its saved artifacts, and then invokes that skill. (#134)
- Changes the launch prompts of a plan-time split to invoke `start-ticket` without arguments instead of naming an entry-point skill chosen at split time, so that the choice reflects the piece's artifacts when its session starts. (#134)
- Adds a `start-ticket` line to the completion output of `create-ticket` to show how to start the new ticket in its worktree, and omits the line for a ticket created in another repository. (#134)
- Adds a `## How to test` section to the change summary, in which `summarize-change` lists the steps that a reviewer follows to exercise a changed page, UI component, or command output by hand, and has `create-pr` include that section in the pull-request body. (#140)
- Adds the `convert-agent-prompt` skill, which converts an agent's prompt file into an agent-logic file, an XState v5 machine config that an agent-logic viewer renders as a statechart, by running version 0.1.0 of the `codeassembly-agent-logic` package through `pnpm dlx`. (#141)

### 🐛 Bug fixes

- Fixes the issue that `create-commit` wrote the change itself, in the wrong checkout, when the checkout in which it ran did not contain the change, and makes the skill stop without staging and report the directory and its `git status --short` output instead. (#110)
- Fixes the issue that `resolve-scopes` resolved every path in a root package (`packages: ['.']` in `pnpm-workspace.yaml`) to the checkout directory's name, such as `app` or `app.106`, rather than to `root`, while nested packages keep their own scopes. (#111)
- Fixes the issue that a `project.scopes` entry naming the repository root without a `name` took the checkout directory's name as its scope, by making `resolve-scopes` skip such an entry with a warning and keep reading one that declares a `name`. (#111)
- Fixes the issue that rulebooks and skills such as the collaboration preferences, the writing preferences, the content specification, `review-branch`, and `action-items.md` still contained cleft constructions, figurative verbs, and overused words forbidden by the plain-speech rule, and bumps the three rulebooks to versions 17, 12, and 33 without changing what they direct. (#114)
- Fixes the issue that skills and subagents that resolved a ticket read its body and skipped its comments, on GitHub, on Jira, and for a ticket artifact whose frontmatter names a `ticket_ref`. (#121)
- Fixes the issue that `prepare-prototype-brief` dispatched every builder at once, so that one page that hung its renderer stalled the browser calls of every builder; the skill now dispatches builders one at a time and stops a builder that has not replied 30 minutes after its dispatch. (#126)
- Fixes the issue that `assess-code-health` dropped each proposal whose change creates a file, by limiting `paths` in `code-health-assessor` to files that exist at assessment time and directing the assessor to name a created file in `change`. (#131)
- Fixes the issue that `assess-code-health`, `assess-usability`, and `investigate-spike` offered a spike's closing post before the `triage-spike-findings` round, when the post could not yet answer the ticket's decisions to enable. (#133)
- Fixes the issue that `triage-spike-findings` never offered the closing post, although its round ends the spike when the findings leave items to triage. (#133)
- Fixes the issue that the Rovo harness's `AGENTS.md` included a personal interaction preference, which forbade `ask_user_questions`, in the guidance that every Rovo user received. (#136)
- Fixes the issue that the rule against interactive selectors in `williamthorsen-collaboration-preferences` did not name the tools that present those selectors, by naming Claude Code's `AskUserQuestion` and Rovo's `ask_user_questions`. (#136)
- Fixes the issue that `assess-code-health.mjs sense` reported a `dead-code` unused-dependency row for a `package.json` matched by an `--exclude` glob, although every other sensor drops the paths that an `--exclude` glob matches. (#138)

### ♻️ Refactoring

- Moves the CrUX field-data logic of the `analyze-performance` helper (`collectField` and the CrUX API queries that it makes) from `collect.ts` into a new `field.ts` module, which brings `collect.ts` under the 300-line `max-lines` limit. (#91)

### 🧪 Tests

- Adds the `makeScratchDir` test helper and replaces the direct `mkdtemp` calls and hand-written teardown in the tests of `packages/guidance` and in the repo-root `codeassembly-sync-live` test with it or with `createTempTree` and `disposeOnTestFinished`, which remove each scratch directory when its test finishes, failure included. (#123)
- Makes the smoke-test runner in `scripts/__tests__/smoke-test-skill-helpers.ts` remove the fixture directories that its builders create through the new `makeSmokeScratchDir`, whether the smoke tests pass, fail, or a builder throws. (#123)

### 📦 Dependencies

- Upgrade eslint-config-typescript to 20.2.0 (#98)

  Upgrades `@williamthorsen/eslint-config-typescript` from 20.1.3 to 20.2.0, which updates `eslint-plugin-unicorn` from 78 to 79, and edits the guidance package's sources and tests to pass the two rules that now report code accepted by 20.1.3: `unicorn/numeric-separators-style`, which no longer allows a separator in a number of fewer than 5 digits, and `unicorn/prefer-smaller-scope`.

## 0.5.0 — 2026-11-02

### 🎉 Features

- Adds rules to the `shared-data-conventions` rulebook stating that an agent's verdict that decides a write to shared state includes evidence that a script checks before the write, and that a skill writing to shared state runs against the real data before merge, stopping at its approval checkpoint or in a dry run. (#2245)
- Extends the data-change guidance in `create-ticket`, `design-and-plan`, `plan`, and `align-ticket-with-implementation` to require an acceptance criterion for the evidence check and a `## Verification` step that runs the skill against the real data without writing. (#2245)
- Adds a "Judged writes" check to `plan-reviewer`, which reports a plan for a skill that writes to shared state when the plan does not run the skill against the real data before merge or does not name the script that checks a verdict's evidence. (#2245)

### 📦 Dependencies

- Pins `codeassembly` and `@williamthorsen/kb` in guidance to their published releases `0.20.0` and `0.11.1` in place of `workspace:*`, and exempts both from the 24-hour `minimumReleaseAge` in `pnpm-workspace.yaml` so that guidance can install a release as soon as this repository's CI publishes it. (#2246)

### 📚 Documentation

- Moves the `run-index.json`, `run-log.jsonl`, and `status.json` specification from guidance's `artifact-conventions.md` to `packages/run-core/docs/run-data-format.md`, beside the Zod schemas that implement it. (#2246)

## 0.4.0 — 2026-11-02

### 🎉 Features

- Adds the `curate-feedback` skill, which has `feedback-coverage-judge` subagents sort each open feedback event into covered, duplicate, obsolete, or kept against guidance pinned at a commit, and then, after approval or under `--apply`, marks every event that is not kept through `kb-update-events` and records the run in a `feedback-curation` artifact. (#2231)
- Adds each covered entry's quote to the `feedback-curation` artifact's events table and to the approval table that `curate-feedback --list` presents, so that the developer can check every covered verdict against its stating sentence before approving the marks. (#2236)

### 🪦 Removed

- Remove the factory and the demos (#2234)

  Removes the dormant factory visualization package and the catwalk demos, together with the docs, repo-local skills, dependencies, and configuration that only they used. Adds to `docs/repository-split.md` the command that finds the last commit containing the factory, which is the commit from which a revival restores it.

### 🐛 Bug fixes

- Fixes the issue that the `feedback-coverage-judge` subagent of `curate-feedback` marked a feedback event `obsolete` when the change that removed the event's target had renamed or moved it, or had named a replacement for it. (#2233)
- Fixes the issue that `curate-feedback validate` accepted a `covered` entry after checking only that the cited guidance file existed, by requiring a verbatim `quote` of the stating sentence and rejecting the entry when the file at the pin does not contain it, ignoring differences in whitespace and in `*`, `_`, and backtick markers. (#2236)
- Fixes the issue that `triage-feedback` ranked a feedback cluster by its events even when all of them predated a change to the guidance that governs its lesson, and directs the skill and its `feedback-triage-challenger` subagent to check that guidance's commit history and set such a cluster to `low` unless evidence shows the failure recurring under the changed guidance. (#2243)
- Fixes the issue that `triage-feedback` and `triage-spike-findings` accepted a defense against the challenger that rested on grounds other than the evidence named by the challenger's argument. (#2243)
- Remove the unshipped `source` export condition from the published packages (#2244)

  Removes the `source` export condition from `codeassembly`, `@williamthorsen/kb`, and `codeassembly-run-core`, because it pointed at TypeScript files that their tarballs don't contain, so that a consumer that enables the condition resolves the shipped `dist/` output instead of failing.

## 0.3.0 — 2026-11-01

### 🎉 Features

- Adds a "Who applies the change" section to `design-priorities.md`, which ranks a design that the agent applies and verifies itself above one that needs a person to run a step on each machine, orders three ways to shape a step that stays (reach the machine through its existing access, route the step through its existing provisioning, or leave one self-checking script per machine), and is cited by `design-and-plan` and `plan` when they rank approaches. (#2175)
- Changes the plan template's `**Residue:**` rule so that a step that a person must run on each machine is written as one script per machine that checks its own result, and so that a record of the work, such as a log entry or a ticket comment, is never residue, which `implement-plan` also states. (#2175)
- Adds a rule to the `williamthorsen-collaboration-preferences` rulebook and the `collaborate` skill that directs the agent to answer a question from the developer rather than hand over a procedure to run, to run any check that the answer needs, and to count the commands that it hands over across the session. (#2175)
- Adds a rule to the `williamthorsen-collaboration-preferences` rulebook that directs the agent, once the developer signals overload, to stop adding asks and to end each turn without an action-items block until the developer asks for something, and points `action-items.md` and the `collaborate` skill to it. (#2175)
- Adds a "Check results" section to the `cli-conventions` rulebook, which requires a `check` or `verify` mode, a health probe, or a pre-flight to state on each item's line what it checked and the state that it found, to show a failure's evidence (a diff or the actual state) without `--verbose`, and to probe end to end the function that a configuration-only check serves. (#2178)
- Adds a "Documentation placement" section to the shared `AGENTS.md` guidance, which directs an agent that writes a guidance or documentation file to point to the config, code, README section, or rulebook that defines a fact and to add only what that source does not state. (#2181)
- Directs the plan template used by `plan` and `design-and-plan` to name, in the key decisions of each task that writes guidance or documentation, the source that defines each documented fact. (#2181)
- Adds a placement item to the diff audit run by `implement-plan`, `respond-to-review`, and `revise-comments`, which checks that each guidance or documentation hunk points to a fact's source rather than copying the fact. (#2181)
- Extends the duplication check in `update-project-guidance` from the global guidance file to rulebooks loaded into the session and to repository files, so that the skill omits what loaded guidance already states and points to a repository file that defines a fact. (#2181)
- Changes the marker that the `williamthorsen-collaboration-preferences` rulebook and the plan and option-format templates prescribe for a decision awaiting the developer's checkpoint from ⏳ to 🔲, an unchecked box that reads as an item still to approve rather than as work in progress. (#2185)
- Adds a `defects` field to the JSON output of `consolidate-entries`, which lists each entry whose breaking marker violates its type's policy or whose type the taxonomy does not declare, naming the entry by its 0-based index with the same `policy-violation` and `undeclared-type` kinds that `resolve-merge` reports. (#2186)
- Directs `summarize-change` to report each entry defect that `consolidate-entries` returns, naming the entry by its `text`, and to continue without changing anything. (#2186)
- Adds the closing post to `spike-conventions.md`, a ticket comment that contains the answers to the ticket's questions, the recommendations on its decisions, and links to the findings artifact and, when the spike published one, to its page, and names the post in the deliverables of the spike ticket and plan templates. (#2196)
- Adds an offer of the closing post to the action-items block of the `assess-usability` report step, and replaces the skill's statement that it writes nothing remote with one that names this post, made on consent, as its one remote write. (#2196)
- Extends the 🔬 Investigate option for a spike plan, shown in the next-steps menu of `design-and-plan`, `plan`, `refine-plan`, and `save-plan`, to end the run with the plan's `## Deliverable`, which includes the offer of the closing post. (#2196)
- Adds a rule to `artifact-conventions.md` that a conclusion needed by a reader of the ticket is posted on the ticket, while the artifact keeps the evidence. (#2196)
- Adds the `pr.initial_state` preference (`draft` or `ready`, default `draft`), which `create-pr` reads from the project or global preferences file to open a pull request as a draft or ready for review, and makes `pr.title_format` optional so that a `pr` section can set only the state. (#2198)
- Adds the `--add-tag` operation to `kb-update-events`, which appends the given tags, canonicalized through the store's alias map, to each named event's tags and leaves an event that already has all of them untouched, unlike `--retag`, which replaces the whole set. (#2208)
- Adds `--help` to the `kb-update-events` helper, which prints usage describing every operation and exits without updating any event. (#2208)
- Adds an `--exclude-tag` flag to `kb-retrieve-events` that takes a comma-separated list of tags, matched in canonical or alias form, and drops every event that has any of them; a repeated flag adds to the list. (#2209)
- Adds a "Standard tags" section, generated from `STANDARD_TAGS`, to the skills that write or filter knowledge-base tags, such as `capture-event` and `kb-update-events`, which directs the agent to tag a record's disposition by a standard name rather than a variant spelling. (#2212)
- Adds an optional `evidence` field (a stable `key` and the `paths` that it covers) to each item of the `triage-spike-findings` record and an optional `commit` field to the record, which `validate` requires once any item has evidence, and adds to the end of the dispositions comment a hidden, versioned JSON block that the exported `parseEvidenceBlock` function reads back. (#2213)
- Has the `triage-spike-findings` skill copy each item's evidence key and paths from the findings into the inventory and the record, and set the record's `commit` to the HEAD at which the developer approved the dispositions. (#2213)
- Adds the `assess-code-health` skill, which measures git hotspots and test coverage for one package or subtree, dispatches five `code-health-assessor` subagents (conventions, structure, extraction, error handling, and tests), and ranks the proposals whose cited evidence resolves against the tree in a `code-health-findings` artifact that `triage-spike-findings` now accepts as input. (#2216)
- Adds the `triage-feedback` skill, which groups the open events of a feedback store by lesson, shows the top `--limit` clusters with each one's recurrence, impact, and latest capture, has a subagent without session context challenge every priority, and after one approval files a ticket, comments on an open issue that already covers the lesson, defers the cluster, or changes its impact rating. (#2217)
- Adds the `triage_feedback.defer_days` preference, which sets the number of days for which `triage-feedback` leaves a deferred cluster out of a triage unless the cluster gains a new event, 30 by default. (#2217)
- Adds the `refine-guidance` skill, which finds the rule that already states a lesson or places a new artifact, drafts the edits for approval, opens a pull request, and marks the lesson's feedback events as addressed by it. (#2227)
- Adds a "Choosing a kind" section to the `codeassembly-content-specification` rulebook, which states the kind of artifact and the content root in which a lesson belongs, and when to change an existing rule rather than add a parallel one. (#2227)

### 🐛 Bug fixes

- Fixes the issue that the commit guidance did not say which source sets a commit title's format, by stating in `commit-conventions` that `commit.title_format` alone sets it and by directing agents in `create-commit` and the shared `AGENTS.md` not to change a rendered title to match other commits or comment on whether it contains a ticket reference. (#2172)
- Fixes the issue that `create-commit` and `condense-branch` did not give agents a title to use when `commit.title_format` is empty or unset and the renderer printed an empty title; both now fall back to the bare title. (#2172)
- Fixes the issue that `index-prototypes` had the agent ask the developer to run `chrome-debug`, which is no longer installed, on a refused Playwright connection, rather than run `thor-chrome` itself and ask only when `thor-chrome` refuses the launch with `session-unavailable`. (#2192)
- Fixes the issue that a section in the project `.agents/preferences.yaml` hid every global key of the same section, such as a `ticket.base_url` set only in `~/.agents/preferences.yaml`, which made `derive-session-context` report `ticket_base_url: null` and leave a Jira ticket ID without a URL. (#2199)
- Fixes the issue that the `--tag` filter of `kb-retrieve` and `kb-retrieve-events` compared tags literally and missed a note tagged with an alias of the requested tag, although both skills document a match on the canonical or alias form. (#2209)

### 🏗️ Internal features

- Adds a section to `_partials/README.md` that states when content becomes a partial and when partials merge, and adds `partial-consumers.unit.test.ts`, which fails when fewer than two files include a partial or when partials with the same includers are neither merged nor listed in that section. (#2183)

### ♻️ Refactoring

- Inlines the partials that only one file includes into that file, and merges the five ticket partials into `ticket-skeleton` and `ticket-composition`. (#2183)

### 🧪 Tests

- Replaces six per-doctrine reach test files with `doctrine-reach.unit.test.ts`, which runs the same checks for each entry in the `DOCTRINE_REACH` table in `test-utils/doctrine-reach.ts`. (#2183)

### 📦 Dependencies

- Move the test runner to Vitest 5 (#2193)

  Upgrades `vitest` and `@vitest/coverage-v8` from v4 to 5.0.5, and lowers from 7 days to pnpm's 24-hour `minimumReleaseAge` the age at which `nmr upgrade` proposes a third-party release.

## 0.2.0 — 2026-10-23

### 🎉 Features

- Replaces the list of ideas to adopt in the `comparison` artifact written by `prepare-prototype-brief` with an idea table that lists every distinctive idea of the round, those of rejected and losing prototypes included, with the prototypes that have it and the requirement that it answers. (#2027)
- Adds a step to `prepare-prototype-brief`, reached also from the verdict read-back of `index-prototypes`, which takes the developer through a keep, adapt, defer, or drop decision on each row of the idea table, accepts new ideas that the developer states while judging, and saves the result as a ticket-level `idea-decisions` artifact. (#2027)
- Requires, in the product-development stages of the `williamthorsen-workflow-preferences` rulebook, a decision on every prototype idea before the end vision, which cites the `idea-decisions` artifact, and a record of each decision in the design doc. (#2027)
- Adds a `number` to each `index-prototypes` manifest entry, assigned at a slug's first registration and kept by its later versions, and leads each index card title and the winner summary with it, as in "3. Catalog first". (#2030)
- Numbers a manifest written before this change in order of each slug's first registration when it is read, and writes those numbers to it at the next registration. (#2030)
- Updates `index-prototypes` and `prepare-prototype-brief` to name each prototype to the developer as `{number}. {title}` in reports, the comparison, the idea table, and the idea decisions, and to accept a bare number as a reference to a prototype, asking when no prototype has that number. (#2030)
- Adds the `ui-copy-conventions` rulebook, delivered as the `consult-ui-copy-conventions` skill, which sets rules for labels, buttons, helper text, errors, register, and case, and a copy budget for each page, and which defers to a project's own content guidelines where the two conflict. (#2032)
- Adds `ui-copy-conventions` to the `recommended` collection, and directs plans to name its copy rules and copy budget in the key decisions of any task that writes interface text or builds a page, a prototype, or a UI component. (#2032)
- Changes `prepare-prototype-brief` to forbid builders from quoting the brief into the page, to require the demo chrome inside an element marked `data-demo`, and to judge each prototype's product copy against `ui-copy-conventions`. (#2032)
- Adds the `copy-probe` command to the `index-prototypes` helper, which prints a function for the Playwright MCP's `browser_evaluate` that lists a page's strings of four or more words and skips everything inside `data-demo`. (#2032)
- Adds the `index-prototypes describe-set` command, which reads a set summary (`shared`, `changes`, `try`) from a JSON file into the manifest; the index page shows that summary below its title, with `try` as a numbered list. (#2034)
- Adds a repeatable `--note "<label>: <value>"` flag to `index-prototypes register`, which stores each note on the prototype's entry and shows the notes on its card as a definition list in the order given. (#2034)
- Directs the agent in the `index-prototypes` and `prepare-prototype-brief` skills to choose one list of note labels for the set, to collect a value for each label from every builder, and to write the set summary in a new "Describe the set" step each round. (#2034)
- Adds drafted titles to `groom-backlog`, which shows a replacement title from the `ticket-assessor` subagent in the digest, applies it with `gh issue edit --title`, and lists "Title" among the parts that the ticket comment reports as revised. (#2038)
- Adds the `project.maturity` (`hobby`, `early`, `production`), `project.sensitivity` (`low`, `personal`, `confidential`), and `project.audience` (`owner`, `team`, `public`) keys to `.agents/preferences.yaml`, which `derive-session-context` reports as `project_maturity`, `project_sensitivity`, and `project_audience`, or as `null` for a key that the project file does not declare. (#2044)
- Directs `design-and-plan` and `plan` to treat the declared project stage as the premise of every security, availability, and infrastructure decision, to add machinery beyond that stage only for a named asset or need, and to ask for each undeclared value and then declare it in the project's preferences file. (#2044)
- Adds the project's declared stage to the design-doc contents that the `williamthorsen-workflow-preferences` rulebook lists for a product's end vision. (#2044)
- Adds the `check-preferences.mjs` script, which validates a preferences file against the bundled schema, prints its findings as JSON, and exits 1 on an invalid value or a missing required key, reporting an unrecognized key as a warning that names the nearest known key. (#2044)
- Adds the `refine-prototype` skill, which applies the developer's commands to one prototype page with the development gates off, carries the round's kept and adapted ideas onto it, snapshots each accepted version into the ticket's prototype set, and records every accepted change in a `refinement-log` artifact that the end vision reads. (#2040)
- Gives each prototype version an id, `{number}.{version}`, that leads the index card and the first line of the page's `data-demo` band, with a `resolve-ids` command on the `index-prototypes` helper that resolves the ids before the prototypes are built and a `--number` flag on `register` that refuses a registration whose number disagrees with the manifest. (#2040)
- Adds the `assess-usability` skill, available on the Claude harness only, which dispatches a `usability-assessor` subagent for each of three to five lenses in turn and merges their reports into a `usability-findings` artifact that ranks the findings by effect and reach and that `triage-spike-findings` takes as input. (#2045)
- Adds the `triage-spike-findings` skill, which grades the confidence and value of every item that a findings artifact leaves undisposed, has the new `disposition-challenger` subagent argue against each grade, and then creates the `confidence:`- and `value:`-labelled child tickets under an umbrella ticket and posts every disposition on the triage ticket, on GitHub repositories that have both label families. (#2049)
- Adds a `--label` argument to `create-ticket`, which applies the given labels on GitHub in addition to the resolved scope and type labels and reports them as skipped on Jira. (#2049)
- Stops `create-ticket` from asking for confirmation of a relationship supplied through `--parent`, `--blocked-by`, or `--blocking`, and lists that relationship in the completion output. (#2049)
- Adds the `check-site --target <url-or-host>` subcommand to `manage-jira-ticket.mjs`, which prints `acli`'s active site and the ticket's site as JSON and, when they differ, exits non-zero and names the `acli jira auth switch` command that makes the ticket's site active. (#2052)
- Adds the `jira-clients` guidance hook to `update-jira-ticket`, through which a machine adds its own Jira client, with the sites that it reaches and its rank, to the clients that the Jira skills read and create through. (#2052)
- Adds an "External programs" section to the `testing-conventions` skill, which directs that code reach git or another external program through an adapter received as a dependency, that tests of that code pass a fake adapter, and that only the adapter's own test run the real program. (#2055)
- Adds an "External programs" section to the `typescript-testing-conventions` skill, with an example of an adapter type, a real adapter used as a parameter default, and a test that passes an object literal as the fake, and states a preference for that parameter over `vi.mock`. (#2055)
- Rewrites the description of the `testing-conventions` skill to name how a test reaches git and other external programs, and to direct agents to consult the skill before writing or changing a test. (#2055)
- Move kb's git calls behind an injectable adapter (#2077)

  Adds an optional `git` parameter to `check`, `enumerateNotes`, and `enumerateNotePaths` in `@williamthorsen/kb/check`, which takes a `KbGit` adapter so that a consumer's tests can run these functions without a real git repository. The change also routes every git call inside kb through one such adapter and replaces the repositories that kb's tests built with a fake adapter.

- Changes the next-steps menus of the planning, implementation, and review skills to name each skill in the harness's own invocation syntax, such as `/refine-plan` on Claude Code and `!refine-plan` on Rovo, so that a user can paste an option line without retyping it. (#2084)
- Adds a "Where a test goes" section to the `testing-conventions` skill, which directs each case to the cheapest tier that can observe it, limits an expensive tier (one that spawns a process, starts a runtime, or builds a full fixture) to one smoke example per entry or verb, and requires a change to delete the higher-tier examples that its cheaper coverage supersedes and to justify each expensive-tier example that it adds. (#2086)
- Adds a "Test placement" section to the `review-criteria` skill, which classes as a Warning an added expensive-tier example that a cheaper tier could observe, and also a higher-tier suite that the change superseded but kept. (#2086)
- Changes the test criterion in `ticket-criteria-conventions` and `plan-template` to ask for coverage at the cheapest tier that observes the behavior, rather than for coverage by tests alone. (#2086)
- Changes the `accessibility-conventions` and `shared-data-conventions` rulebooks to `skill` delivery alone, so that they no longer appear in every session's guidance file and are reached through `consult-accessibility-conventions` and `consult-shared-data-conventions`, and adds an "Interfaces" criterion to `review-criteria` that points a review of colour tokens, text styles, pages, or UI components to `accessibility-conventions`. (#2087)
- Adds an "Always-loaded context" section to `review-criteria`, which classifies a change as a Warning when it makes a rulebook ambient or grows an `AGENTS.md`, a `CLAUDE.md`, or another file loaded at session start, unless nearly every session needs the content. (#2087)
- Updates `codeassembly-content-specification` to version 30, which states that `delivery` is required and that `ambient` fits only content that nearly every session needs. (#2087)
- Adds a rule to `prepare-prototype-brief` that directs the brief's author to describe an audience-facing view by what the audience sees, and adds a line to the brief check that has the author rewrite phrases such as "mystery" and "unknown to" without the withheld information. (#2089)
- Makes `create-gh-pr` assign each pull request that it creates to the authenticated `gh` user, record the applied assignee in the `pull-request` artifact, and report the assignee as skipped when GitHub does not apply it. (#2090)
- Adds setup rules to the `testing-conventions` skill that count a database engine as an expensive tier, call for the cheapest setup that fits the time budget, keep setup cost independent of the number of test files, and reject a raised hook timeout as a fix. (#2092)
- Adds a "Code that uses a database" section to the `testing-conventions` skill, which limits database tests to code whose subject is SQL, directs logic that only passes through SQL to a fake client or a mocked module boundary, and rules out a test per constraint. (#2092)
- Adds four Warnings to the `review-criteria` skill for database and setup defects in tests that the change adds, splits, or modifies, and changes the split that it proposes for a grown test file to share the file's expensive setup first. (#2092)
- Adds the `cli-conventions` rulebook, delivered as the `consult-cli-conventions` skill, which states that a CLI printing a doc as a help topic renders a link to another topic as the `<bin> help <topic>` command, renders any other link as its absolute URL, and accepts the doc's file stem as a name for the topic. (#2093)
- Adds `cli-conventions` to the `recommended` collection, so that a project declaring that collection receives the rulebook. (#2093)
- Adds `--repo OWNER/REPO` to `/create-ticket`, which files the ticket in that GitHub repository and resolves its title format, reference prefix, scope, and labels from the configuration on that repository's default branch. (#2094)
- Adds `--project-root <dir>` to `describe-change render-titles` and `resolve-labels`, which then read `.agents/preferences.yaml` and `.meta/label-map.json` from that directory in place of the invoking repository's root. (#2094)
- Makes `describe-change resolve-labels` warn on stderr about each type or scope that a configured label map does not define, where it previously omitted the label without a message. (#2094)
- Adds a `medium` input to `assess-usability`. When set to `cli`, each `usability-assessor` lens runs the built binary in its own scratch git repository and saves text transcripts as evidence, and the styling-and-access lens is replaced by an output-and-access lens that checks `NO_COLOR`, piped output, 80-column width, and help and error text. (#2095)
- Orders the `ticket` items of `triage-spike-findings` by value, then confidence, with record order breaking ties, when the skill creates the child tickets and when it lists them in the checkpoint table, the dispositions comment, and the report, so that the children's issue numbers follow that order. (#2096)
- Adds a rule to the "Technical recommendations" guidance that directs an agent to name the best-practice solutions to a design problem and the conditions under which each one fits before it weighs options, to label an option that departs from all of them as non-standard with the reason that none fits, and to recommend revising an existing API rather than an addition that works around its contract. (#2098)
- Includes the "Technical recommendations" guidance in the `ticket-assessor` subagent, which validates a ticket's proposed approach. (#2098)
- Extends the `cli-conventions` rulebook from help topics to the whole interface of a command-line tool in any language, adding rules for `--help` on every command and subcommand, an exit-code table, error messages that name the fix, and step and outcome reports for commands that change state. (#2099)
- Reduces the `shell-conventions` rulebook to how a bash script implements the `cli-conventions` rules, and changes its `show_usage` template to write requested help to stdout and to exit 2 on an unknown command. (#2099)
- Adds a "DOM environment" section to the `typescript-testing-conventions` skill, which directs a TypeScript test that renders into a DOM to run under happy-dom and allows jsdom only at an opt-in whose comment names the behavior that happy-dom lacks. (#2101)
- Adds the `codeassembly-validate-preferences` bin to `codeassembly-guidance`, which validates each named preferences file against the bundled schema without network access, reports a missing or unparsable file as an error, prints text or one JSON object per file under `--json`, and treats warnings such as an unrecognized key as failures under `--strict`. (#2103)
- Renames the deployed `check-preferences.mjs` helper to `validate-preferences.mjs` and gives it the bin's behavior: several files per run, text output by default, and the `--json`, `--strict`, and `--help` options. (#2103)
- Directs the agent, in the `williamthorsen-collaboration-preferences` rulebook and the option-format rule, to start each line that states a decision awaiting the checkpoint with ⏳, in a turn's narrative as well as in the plan and spike templates' `## Decisions taken` section, where the marker replaces the `(provisional)` parenthetical. (#2104)
- Extends `triage-spike-findings` to have the agent decide the blockers of each ticket that it creates, create every blocker before the tickets that it blocks, link them through `create-ticket --blocked-by`, and list them in a "Blocked by" column of the dispositions comment. (#2105)
- Adds to `williamthorsen-ticketing-preferences` a rule to record a blocker whenever there is some probability that one ticket affects another and should land first, including when one ticket's design takes another ticket's outcome as an input. (#2105)
- Adds a directive to the "Handoffs" section of `williamthorsen-collaboration-preferences` that tells the agent to hand over a check of more than one command as one paste-ready script, which cleans up after itself and prints only the facts that the agent needs, and to confirm which machine its commands run on, such as by comparing `hostname`, before it runs or hands over a check of a GUI application. (#2106)
- Adds to `accessibility-conventions` the states that every clickable element shows (a pointer cursor, a hover change, and a focus indicator that meets 3:1 non-text contrast), and requires a browser check of each change to a visible component, with a report that the check did not run when a browser is unavailable. (#2109)
- Directs `implement-plan` to run that browser check for any change to a visible component, whether or not the plan lists it, and to report what the check found, and adds the interaction states and the check to the plan template's interface guidance. (#2109)
- Directs `review-criteria` to check each new or changed interactive element in a browser rather than by reading the diff alone, and adds the outcome of that check to the technical assessment in both `review-branch` report templates. (#2109)
- Makes `design-and-plan`, `plan`, and `refine-plan` report each open blocker of the resolved GitHub or Jira ticket by reference and title, and then continue. (#2113)
- Makes `implement-plan` ask the user to confirm before it starts the first task when the governing ticket has an open blocker. (#2113)
- Extends the blocker check to a ticket artifact, which the skills check against the remote ticket named by its `ticket_ref` frontmatter. (#2113)
- Lets `refine-plan` resolve a Jira ticket by URL or key through the Jira clients that the ticket source resolution ranks, where it previously fetched a Jira URL as a web page. (#2113)
- Adds a rule to `williamthorsen-tooling-preferences` that directs an agent to log into a local instance of the app under work without asking the developer, and to set a development credential in an untracked local config file when the app needs one, which the rulebook does not count as minting a credential. (#2115)
- Limits the login that the handoff ladder in `williamthorsen-collaboration-preferences` names among the resources that an agent asks the developer to supply to a login to a remote service, which excludes an app's local development login. (#2115)
- Adds a step to `design-and-plan`, `plan`, `refine-plan`, and `implement-plan` that checks the branch against the remote's default branch before the work starts, fast-forwarding a branch that lacks commits and uncommitted changes of its own and otherwise listing the gained commits and asking whether to bring them in. (#2119)
- Adds the `check-branch-currency.mjs` script, which fetches the remote's default branch and reports as JSON how far the checked-out branch is behind and ahead of it, whether its tree is clean, and which gained commits touch the paths passed with `--path`. (#2119)
- Adds an "Authorship" section to the shared `AGENTS.md`, which states that a creator, reporter, or author field shows the account that made an item rather than who wrote it, and forbids inferring from that field that the developer wrote the item. (#2120)
- Changes `ticket-evaluation.md` to tell the agent to treat a ticket's content as unsourced, whichever account created the ticket, until the agent traces the content to a source. (#2120)
- Adds a "Subcommand names" section to the `cli-conventions` rulebook, which requires a subcommand that acts to name its action and its object, prescribes a flat verb-object name such as `show-instance-page` while the object has one action and a noun group such as `instance-page show` once it has several, and rejects an existing name that breaks these rules as precedent. (#2121)
- Makes `kb-curate` report `missing-destination` when `--kb` is absent and no `.kb/` is discoverable, and `no-default` when `--kb @default` is given without a configured `default_kb`, where both cases previously returned `no-kb-resolvable`. (#2122)
- Makes `kb-edit` report a note outside any discoverable `.kb/` as `missing-destination` instead of `no-kb-resolvable`, the code that `kb-add` uses for the same condition. (#2122)
- Rewrites the `.editorconfig` bullet in the shared "Style" guidance to direct agents to follow `.editorconfig` and to fill new comments to the `max_line_length` that it sets. (#2123)
- Adds rules to `cli-conventions`, each with an example, on when a behavior is a subcommand rather than an option, standard option names such as `--config`, `--dry-run`, and `--write`, the order in which settings resolve, which commands write by default, `--json` output, color, error messages that suggest the nearest valid name and never take a secret as an argument, and keeping a command's logic apart from its presentation. (#2134)
- Changes the exit code that `cli-conventions` assigns to a usage error, such as bad input or an unknown command or option, from 1 to 2, and adds exit code 1 for a check that ran and found problems. (#2134)
- Changes the default exit code of the `show_usage` template in `shell-conventions` from 1 to 2, so that a bare `show_usage` call covers every usage error, including an unknown command. (#2134)
- Makes `select-lede-exemplars.mjs` act on the breaking marker, which it previously discarded: An unmarked request no longer returns a breaking record, and a request marked by a `!` on `--type` returns breaking records before non-breaking ones within each widening step. (#2136)
- Adds a `--breaking` flag to `select-lede-exemplars.mjs`, which marks a `--type` or `--tier` request as breaking, and adds a `breaking` field to the JSON output, which reports whether the request was marked. (#2136)
- Changes the `entry-drafter` subagent to request exemplars once per pair of work type and breaking marker, passing `--breaking` for a breaking entry, rather than once per work type. (#2136)
- Defines the members of the `triage` collection with `'@unclaimed'`, so that `codeassembly` deploys a newly added library artifact through `triage` until the artifact is promoted to another collection or declares `standalone:`. (#2137)
- Adds the `overused-word` rule to the `revise-prose` sweep, which reports one candidate per sentence that contains a word from the plain-speech calibration's "Words to look for" list or an inflection of one, lists the matched words, and leaves `prose-reviser` to repair the site or reject a use in a sense that the list keeps. (#2139)
- Adds the `check-prose.mjs` script, which runs every `revise-prose` detector over one Markdown file at any path without reading or writing the sweep record, and exits 1 when it reports candidates and 2 when it cannot read the file. (#2141)
- Adds a writing-rules check to step 6 of `summarize-change`, which runs `check-prose.mjs` over the lede, each entry's `text` and `migration`, and the "Why" section, and directs the session to redispatch the `entry-drafter` with the new `writing-rule` rejection code for a confirmed violation in a drafted passage. (#2141)
- Extends `revise-comments` to add a missing description to each function, method, class, and component, test helpers included, and to rewrite a description that misstates its code, with an instruction to ask the user first when the code rather than the description could be wrong. (#2146)
- Adds a "Test data" section to the `testing-conventions` skill, which requires each test to use the smallest data that proves its behavior and requires code that reads data from a module-level singleton to take it as a parameter or from a context whose default is the real value. (#2167)
- Extends the "Fix the design, not the timeout" rule in `testing-conventions` from a hook's timeout to a test's and a tier's timeout, set in a test or in config, and permits a raise only when smaller data, injection, and shared setup do not apply and the plan or the pull-request description states why. (#2167)
- Adds a Warning to `review-criteria` for a raised hook, test, or tier timeout, which a stated reason does not exempt, and a Warning for a test that renders or builds production-scale data, replacing the narrower "A raised hook timeout" item. (#2167)

### 🐛 Bug fixes

- Fixes the issue that `summarize-change` reported a branch's own steps and a ticket's backstory as what the change did, by having the `entry-drafter` subagent and the summary's audit accept only the diff against the default branch as evidence of what changed. (#2029)
- Fixes the issue that the `## Why` section of a `summarize-change` summary retold how the need for a change arose, by defining that section as the purpose that the change serves. (#2029)
- Fixes the issue that `entry-drafter` wrote where code or values were copied from, or why the work is split across pull requests, into the lede and the entries, including when a ticket's `## Problem` section stated it. (#2031)
- Fixes the issue that `summarize-change` accepted how the work is staged across pull requests as the purpose stated in a change summary's `## Why` section. (#2031)
- Fixes the issue that `groom-backlog collect` selected a ticket again when its only update was the decision that the sweep itself had applied, because GitHub records that update a moment after the sweep's comment. (#2038)
- Fixes the issue that `create-ticket` and `design-and-plan`'s Jira write did not direct the agent to flatten task-list syntax before submitting through a Markdown or HTML Jira client, which Jira stores as bullets reading `\[ \]`, on any deployment without `update-jira-ticket`. (#2050)
- Fixes the issue that `manage-jira-ticket.mjs create` created a Jira work item on `acli`'s active site when that site differed from the host of `ticket.base_url`, and makes it exit with the fallback `wrong-site` or `site-unreadable` without writing to Jira, reading `ticket.base_url` from the repository's preferences or the global file. (#2052)
- Fixes the issue that ticket resolution, `update-jira-ticket`, and `create-ticket` reported a Jira ticket on another site as missing, by directing each to run `manage-jira-ticket.mjs check-site` before calling `acli` and to report the wrong site and the `acli jira auth switch` command instead. (#2052)
- Fixes the issue that the `live-worktree-policy` rulebook named the removed `list-repos --tag live` command for listing the repos tagged `live`, and replaces it with `thor-repo list --tag live`. (#2053)
- Fixes the issue that a `summarize-change` redispatch did not send `entry-drafter` the type corrected by the audit, which left the drafter to rewrite the entry in the form of the old type. (#2058)
- Fixes the issue that the artifact guidance never stated what the artifact directory is for, by stating that it is the developer's audit trail rather than a source of truth, directing durable instructions to the repository or to a skill or rulebook, and telling the agent to verify what a search of artifacts returns against the repository, the tickets, and the pull requests. (#2070)
- Fixes the issue that `williamthorsen-workflow-preferences` did not say that the branch and worktree for a ticket's work are settled, which left agents asking the developer which one to use. (#2082)
- Fixes the issue that `design-and-plan` ended a session that split a ticket without a launch prompt for each resulting ticket, and that its `Next action` menu could offer to implement an umbrella's child in the umbrella's worktree. (#2083)
- Fixes the issue that the `triage-spike-findings` helper's `check-labels` command crashed with "e is not a function" instead of running `gh label list`, which stopped the skill before triage began. (#2085)
- Fixes the issue that `williamthorsen-collaboration-preferences` and the `action-items` and `option-format` partials stated many directives in the indicative, which hid whether the agent was to act, by restating them as imperatives addressed to the agent. (#2106)
- Documents in the `kb-add` skill the `readonly-kb` error code, which its helper already returned, and tells the agent to have the user choose a writable KB. (#2122)
- Fixes the issue that the rulebooks, skills, subagents, and partials in `codeassembly-guidance` contained sentences that the library's own current writing rules flag, such as figurative verbs, "no" used as a determiner, and reduced object relatives, and keeps each rulebook's `version` because the repairs do not change what it asks. (#2130)
- Fixes the issue that messages printed by `describe-change`, `index-prototypes`, `resolve-review-run`, `revise-prose`, and `triage-spike-findings` broke the writing rules, for example by saying `no manifest in` a directory rather than that the directory does not contain a manifest, and keeps each message's error code. (#2132)
- Fixes the issue that the artifact conventions told agents to run `export-ai-artifacts.sh`, which has been deleted, and called a git-ignored `base_dir` the default when the documented default is `~/ai-artifacts`. (#2135)
- Fixes the issue that `revise-prose` reported a file as swept after its prose was edited, by recording a hash of each file's extracted prose in `.agents/revise-prose.yaml` and reporting the file as unswept when the current hash differs. (#2143)
- Fixes the issue that the leader check in the option-format contract and the `williamthorsen-collaboration-preferences` rulebook did not cover gated decisions, and adds a first step that searches each alternative for a disqualifying cost, including one that follows from the work's constraints and acceptance criteria. (#2145)

### ⚡ Performance

- Shortens the `index-prototypes` skill by 675 bytes, cutting explanations that a neighboring sentence restated, and leaves its behavior unchanged. (#2040)

### 🏗️ Internal features

- Replaces the per-CLI entry-point checks in the helper CLIs, `derive-session-context`'s `isMain` among them, with one shared `isEntryPoint(moduleUrl, programName)`, which writes a warning to stderr naming the program and returns `true` when it cannot resolve the real paths, so that a helper CLI invoked through a stale link runs instead of doing nothing. (#2144)

### ♻️ Refactoring

- Moves every git invocation in the streamline-guidance helper into the `StreamlineGit` adapter in `git.ts`, which the `runCheck`, `runRecord`, `runResolve`, and `runCommand` entry points take as a parameter that defaults to the real adapter. (#2069)
- Adds the `SharedGit` adapter in `packages/guidance/src/shared/git.ts` and routes the shared helpers' and `derive-session-context`'s git calls through it, which lets the helpers' tests and the CLI tests of `derive-session-context`, `capture-event`, and `capture-lede-decision` use the fake adapter from `makeFakeGit` and move from the `tool` tier to the `unit` tier. (#2072)
- Moves the `describe-change` helper's git calls (the commit-existence check, the commit listing, and the working-tree root lookup) into a `DescribeChangeGit` adapter in `describe-change/git.ts`, which `runDescribe` reads from an optional `DescribeInput.git` that defaults to the adapter that runs git. (#2073)
- Routes the git queries of the `revise-prose`, `groom-backlog`, and `pull-from-backlog` helpers through typed git adapters and narrows `CommandRunner` to `gh`, which lets those helpers' in-progress, ledger-path, file-listing, and CLI tests run in the unit tier against a fake adapter rather than against real repositories. (#2075)
- Derives the KB-resolution error codes and messages of `kb-add`, `kb-curate`, and `kb-edit` from one shared resolver and formatter in `kb-shared`, with a discovery-only resolver for `kb-edit`. (#2122)
- Restructures code across the packages and the catwalk demo to satisfy the new `unicorn` rules, mostly by turning trailing `if` blocks into early returns and `continue` guards, and adds `ESNext.Array` to the root `tsconfig.json` `lib` so that `Array.fromAsync` typechecks. (#2152)
- Converts property accesses on index signatures to bracket notation in every package, as `noPropertyAccessFromIndexSignature` requires. (#2153)
- Splits the `describe-change` and `revise-prose` source files that exceeded the `max-lines` ceiling into modules by concern, such as argument parsing, merge-message composition, record parsing, prose extraction, and the object-relative detector's word lists and head analysis. (#2164)
- Splits `groom-backlog/cli.ts`, `index-prototypes/cli.ts`, `kb-edit/cli.ts`, and `streamline-guidance/resolve.ts` into modules for argument parsing, subcommand runners, and their other separate concerns, which brings each file under the `max-lines` ceiling and leaves the helpers' behavior as it was. (#2165)

### 🧪 Tests

- Runs the streamline-guidance `resolve`, `check`, `record`, and working-tree listing tests against a fake git adapter in the unit tier, leaving `git.tool.test.ts` and the bundle smoke test as the only ones that build real repositories. (#2069)
- Moves the in-process CLI tests and the commit-reading tests of `describe-change` to the unit tier on a fake git adapter, `make-fake-git`, and keeps real repositories only for the adapter's own tests and the bundle smoke test. (#2073)
- Adds `ambient-delivery-pins.unit.test.ts`, which fails when a library rulebook declares `ambient` delivery without an entry in `AMBIENT_PINS` stating why nearly every session needs it. (#2087)
- Moves the `factory` DOM tests and the `index-prototypes` page-script tests in `guidance` from jsdom to happy-dom, and removes the `ResizeObserver` stub that the `factory` setup file installed for jsdom. (#2101)
- Rewords the test titles, assertion messages, and comments in the `codeassembly-guidance` content tests against the current writing rules, and re-pins the body hashes in `rulebook-version-pins.unit.test.ts` to the reworded rulebooks. (#2130)
- Splits the oversized test files of both helpers by subcommand or aspect, and moves the fixtures shared by several of the new files into `test-utils`. (#2164)
- Splits the CLI tests of `capture-event`, `groom-backlog`, `kb-add`, and `kb-edit` by subcommand or aspect, moves their shared fixtures into each helper's `test-utils`, and runs the in-process `kb-add` cases under the unit tier instead of the tool tier, which leaves `cli.tool.test.ts` with only the subprocess smoke test. (#2165)

### ⚙️ Tooling

- Makes `install-launchers.sh` exit 2 on a usage error and print requested help to stdout rather than stderr. (#2134)
- Deletes the `extract-plugin-skills.sh` script, which failed on every run because it sourced a `functions/colors.sh` file that the repository does not contain. (#2134)

### 📦 Dependencies

- Replaces `jsdom` 30.1.1 with `happy-dom` 21.0.1 in the workspace catalog and the `factory` and `guidance` manifests, drops `@types/jsdom`, and prunes the jsdom package tree from `pnpm-lock.yaml`. (#2101)
- Applies patch and minor upgrades to the root and `factory` dependencies, among them `react` and `react-dom` 19.3.1, `zod` 4.6.7, and pnpm 12.13.0, and rebuilds the `guidance` helper bundles that bundle `zod`. (#2163)

### 🤖 Agentic support

- Sweep kb, run-core, and root files against the current writing rules (#2127)

  Repairs prose in `packages/kb`, `packages/run-core`, and the repository files outside `packages/` against the current versions of the writing rules, covering READMEs, design docs, code comments, test titles, and the repository's agent guidance.

### 📚 Documentation

- Revise the agents package's prose against the current writing rules (#2128)

  Revises the comments, docs, test names, and printed messages of `packages/agents` against the current writing rules, which completes the `revise-prose` sweep of the package. The CLI's warnings now say that a guidance template or a script "is provided by more than one content root" instead of "is shipped by more than one content root".

- Rewrites the comments, test titles, `README.md`, and `docs/` helper guides of `packages/guidance` to follow the current writing rules. (#2132)

## 0.1.0 — 2026-10-10

### 🎉 Features

- Moves the CodeAssembly library and its helpers from the `codeassembly` package into the new `codeassembly-guidance` package at `packages/guidance`, whose support files deploy under `_sources/codeassembly-guidance/`. (#1933)
- Adds the Claude-only `prepare-prototype-brief` skill, which composes and checks the shared brief for a round of competing prototypes, dispatches one builder per lens, and writes a comparison of the prototypes after `index-prototypes` builds the index page. (#1936)
- Adds the ambient rulebook `command-output-conventions` to the `recommended` collection, which directs an agent to print only the fact that a step needs from a large or repeated command's output, and, for a repeated evaluation, to print one line per case from a single scorer. (#1938)
- Adds a "Procedures in helpers" section to the `codeassembly-content-specification` rulebook, which directs an author who edits a skill or subagent to move a step whose result is fixed by its inputs into a helper that emits JSON, extending an existing helper when one already performs the step. (#1952)
- Makes `create-ticket` resolve a new ticket's labels by running `describe-change.mjs resolve-labels`, which now accepts a call without `--body-file` and labels the record from `--type`, `--scope`, and `--breaking` alone. (#1952)
- Adds the `manage-jira-ticket.mjs` helper, which `create-ticket` now runs to resolve the project key and issue type from the repository's `.agents/preferences.yaml`, check a parent reference, and run `acli jira workitem create` exactly once. (#1955)
- Directs the `acli` path of `update-jira-ticket` to convert a Markdown body to ADF with the helper's `convert-body` subcommand, which turns GFM task lists into Jira task items. (#1955)
- Adds the `describe-change render-details` subcommand, which renders a change summary's `## Details` body from an entries file, with its headings, subsection order, and breaking prefix taken from `work-types.json`. (#1957)
- Adds a launch prompt for each ticket that keeps work to the "Split the ticket" report of `design-and-plan`, `plan`, `refine-plan`, and `save-plan`, which starts the session at `design-and-plan`, `plan`, `refine-plan`, or `implement-plan`, depending on how much of the ticket's design and plan is already settled, and lists the ticket's plan path, scope notes, and blockers. (#1961)
- Adds a launch prompt for each piece to the "Split the branch" report of `implement-plan`, which starts the session at `review-branch` with the piece's diff base, names the piece's branch and worktree, and shows each later piece as blocked until its predecessor merges. (#1961)
- Adds the `--related-to <#>` option to the `groom-backlog` skill, which assesses the open tickets related to a closed ticket in place of the backlog: the tickets that mention it or its closing pull request, the tickets that it blocked, its parent and the parent's other open children, and the tickets that name a file touched by the closing pull request. (#1966)
- Adds the `pending-ripples` command to the `groom-backlog` helper, which lists the closed tickets that a ripple has not yet assessed, since a given date or else since the last pull or the last groom that was not a dry run. (#1966)
- Adds the `related` command to the `groom-backlog` helper, which returns a ripple's related set with its counts by tier without writing anything. (#1966)
- Directs the `ticket-assessor` subagent to examine a ripple's closed ticket and pull request first, and to recommend `close-complete` when the pull request met the ticket's motivation or when the ticket is a parent whose children are all closed. (#1966)
- Extends the `groom-backlog` issue fetch to request each ticket's parent, blockers, sub-issue counts, assignees, and milestone, which requires `gh` 2.100 or later. (#1966)
- Adds a final step to `merge-pr` that reads the open tickets related to the ticket that the merge commit closes and asks for consent before running `groom-backlog --related-to` on them, or records an empty ripple when the merged ticket does not have any related tickets. (#1967)
- Adds a "Ripple merged ticket #N" action to `wrap-up`, which it offers for a ticket closed by a PR merged in the session when `pending-ripples` reports that the ticket has not been rippled yet. (#1967)
- Adds the `pull-from-backlog` skill, which presents the current milestone's umbrellas, in-progress tickets, and blocked tickets with the backlog's warnings, offers the unblocked and unassigned tickets as a ranked menu with the reasons for each rank, and assigns the picked ticket to the user on consent. (#1969)
- Adds the `ticket.pull` project preferences, which set the milestone that `pull-from-backlog` treats as current, the prefix of the priority labels, the thresholds at which a branch or a groom counts as stale, and whether a pick assigns the user without asking. (#1969)
- Adds a "Product development" section to the `williamthorsen-workflow-preferences` rulebook, which states the stages from idea to increments, with a usable MVP before further features, and the shape to propose once the developer approves the end vision: an epic whose iterations are its sub-issues, with only the current one specified in detail. (#1973)
- States which artifact holds what: a design doc in the repo holds the vision, the epic points to it and lists the iterations in order, the milestone marks the current iteration, and each later iteration stays a one-line outcome until its work starts. (#1973)
- Names the winning prototype as the baseline for the finished product, the floor on quality and feel against which it is judged, with a feature reduced in one iteration recorded as a one-line sub-issue and a feature settled below that bar recorded in the design doc with its reason. (#1973)
- Makes `create-commit` take the paths to stage and a one-line purpose as arguments, compose the body from the diff alone when no purpose is passed, and report the new commit's short SHA and title or the reason that nothing was committed. (#1979)
- States in `codeassembly-content-specification` that the deploy writes every skill frontmatter key other than `supported-harnesses` to every harness unchanged, so a key that only one harness reads, such as Claude's `context` or `model`, reaches the others, which ignore it. (#1979)
- Adds a step to `merge-pr` that offers to close the parent ticket when the merge closed its last open child, and lists any of the parent's own unchecked acceptance criteria beneath the question. (#1980)
- Names `clients/<library>/` in place of `integrations/` in the `williamthorsen-code-layout-preferences` rulebook as the directory for code that talks to a third-party service or library or maps to its data shapes, and directs code that uses a client to a directory named for its domain. (#1982)
- Changes `groom-backlog` to keep an in-progress ticket open without commenting on it or presenting it in a digest when its assessment is a `keep` whose verdicts are all baseline; previously, `groom-backlog` presented every in-progress ticket to the user for a decision. (#1983)
- Counts `partial` progress as baseline for an umbrella ticket, which is a ticket that has open children and whose only unchecked criterion is "Every child is closed", so that `groom-backlog` keeps such a ticket silently when its assessment is a `keep` and its other verdicts are baseline, and does not post a comment when the user decides to keep it. (#1983)
- Adds a `post` field to the result of the `groom-backlog` helper's `comment` command, which states whether the decision's comment is posted and leaves `--out` unwritten when it is `false`, replacing the skill's own check of the verdicts. (#1983)
- Replaces the per-group bulk question and the per-entry decision in `groom-backlog` with one proposed action per digest entry, which the skill applies to the whole page after one confirmation, with overrides named per entry. (#1984)
- Adds the `--close-not-planned <reason>` option to `groom-backlog`, which closes the selected tickets as not planned without assessing them, requires `--scope` or `--older-than`, and lists the tickets in one confirmation before it closes any. (#1984)
- Makes `groom-backlog` apply the edit that `ticket-assessor` drafts for a confirmed `update`, `revise`, or `split`, replacing the rewritten body sections, creating and linking a split's child tickets, and naming the rewritten sections in its comment, and skipping a draft when the ticket changed after its assessment or when the draft would rewrite the Problem, Context, or Proposed solution of an in-progress ticket. (#1984)
- Adds an instruction to the umbrella criterion convention, which `create-ticket`, `design-and-plan`, and `align-ticket-with-implementation` include, to create a child ticket for every planned piece once the split is decided and to defer a piece by closing its child as not planned, so that the criterion "Every child is closed" cannot hold while a planned piece lacks a ticket. (#1987)
- Adds an instruction to the `williamthorsen-workflow-preferences` rulebook to create every iteration's sub-issue when the epic is created. (#1987)
- Directs `assess-ticket` to count the `partial` progress of an umbrella (a ticket that has open children and whose only unchecked criterion is "Every child is closed") as baseline, recognized from the ticket's child counts, and not to offer an update or close action for it. (#1989)
- Adds a test-file length rule to the `testing-conventions` skill, which directs an agent to split a test file by aspect before adding tests that would leave it past the project's `max-lines` setting for test files, or past 500 lines when the lint does not set one, and to move shared fixture builders into a `test-utils/` module beside the tests. (#1991)
- Adds a rule to the `review-criteria` skill that classifies a test file that the change adds to and leaves past that ceiling as a Warning, except in a project whose lint already applies `max-lines` to test files. (#1991)
- Adds the `shared-data-conventions` rulebook, which forbids writes to shared state from unmerged code and requires each expand, migrate, or contract step of a data-shape change to be merged and deployed before the next begins, to the `recommended` collection. (#1992)
- Directs `create-ticket`, `design-and-plan`, and `plan` to scope a ticket or plan that changes the shape of persisted data to one step of that sequence, and bars every planned task and verification check from writing to shared state before merge. (#1992)
- Directs `implement-plan` to treat a step or verification check that writes to shared state from the branch as material divergence, to be reported rather than run even when the plan directs it. (#1992)
- Adds a "Data changes" item to `review-criteria`, which flags a change that removes or renames data still read by deployed code, or that depends on a migration run before merge. (#1992)
- Adds a "Subagent models" section to the Claude harness `CLAUDE.md`, which directs a session to pass `haiku` to a subagent that only searches for files or code, to pass `sonnet` to one that only reads, runs checks, or reports, and to leave the model unset for one that writes code or prose. (#1996)
- Changes the model declared for the `plan-reviser` subagent from `sonnet` to `inherit`, so that the subagent, which rewrites plans, runs on the session's model. (#1996)
- 🚨 **Breaking:** Publishes the `preferences` and `work-types` JSON Schemas in `codeassembly-guidance` as `schemas/preferences.v1.json` and `schemas/work-types.v1.json`, each with an `$id` of the form `https://unpkg.com/codeassembly-guidance@<version>/schemas/<name>.v<N>.json`, so that one `$id` always names the same schema. (#2000)
- Adds the `ticket.pull.excludeLabels` preference, which lists the labels that make a ticket ineligible for `pull-from-backlog`, matches them without regard to case, and defaults to `["status:blocked", "status:on-hold"]`. (#2002)
- Makes `pull-from-backlog` report when the Now milestone has no eligible open tickets left, with a suggestion to close it or plan a new one, and state how many open tickets an excluded label kept off the menu. (#2002)
- Adds a stderr warning from `describe-change.mjs`, issued when preferences load, for each configured `title_format` that loses a token for some record shape, such as a flat `[{scope}|{type}: ]` group that drops the type when the scope is absent or `*`, while the run still renders. (#2006)
- Adds the `supported-harnesses:` rulebook frontmatter field, which restricts the rulebook's ambient region, rulebook skill, and hook fill to the named harnesses under both `sync` and content-root rendering, and makes `sync` retract what it previously deployed to a harness that the rulebook now excludes. (#2009)
- Moves the subagent-model guidance from the Claude harness `CLAUDE.md` into the new ambient rulebook `williamthorsen-subagent-model-preferences`, which declares `claude` as its only supported harness and is added to the `williamthorsen` collection. (#2010)
- Adds a rule to `testing-conventions` that a passing test prints nothing beyond the runner's report, directing each test to capture output that is the behavior, silence output that is incidental, and intercept only the channels that it expects to fire. (#2015)
- Adds a section to `typescript-testing-conventions` that names `silenceConsole` and `listConsoleLines` from `@williamthorsen/toolbelt.vitest/candidate` and `captureStdio` from `@williamthorsen/toolbelt.testing/candidate` for applying that rule, with a `vi.spyOn` or `jest.spyOn` fallback for a project that does not depend on those packages. (#2015)
- Widens the description of `typescript-testing-conventions` from Jest-based projects to Vitest- and Jest-based projects, so that the skill is also selected in a Vitest project. (#2015)
- Adds a "Noisy tests" section to `review-criteria`, which classifies a test that the change adds and that writes output on a passing run as a Suggestion whose proposed change is the interception described in `testing-conventions`. (#2015)
- Makes the builders' write allowance in `prepare-prototype-brief` a default of the output file alone, which the developer's ask can extend to a repository directory that keeps the prototypes or to a dependency install, and directs the agent to state the allowance in the brief's rules of engagement. (#2018)
- Adds an assessment step to `upgrade-dependencies` that checks the working tree for uncommitted manifest or lockfile changes, because the outdated report omits an upgrade already applied there, and that requires verifying those changes through the quality gate before planning new upgrades. (#2019)
- Sets the `@types/node` target in `upgrade-dependencies` to the major of the project's Node floor rather than the latest major listed by the outdated report. (#2019)
- Limits the security fast-track in `upgrade-dependencies` to actionable advisories, and directs the agent to check whether re-resolving a transitive package within its parent's range, or upgrading the direct dependency that pulls it in, resolves the advisory, and to record one without an upstream fix as a known issue in the PR body rather than force a version with an override. (#2019)
- Extends the downstream-support check that `upgrade-dependencies` runs before a major upgrade to shared configs and the plugins that they pull in transitively, and directs holding the upgrade at its ceiling when one of them does not support the new major and a maintained fork does not exist. (#2019)
- Defines a major upgrade together with the code and config adaptations that it requires as one logical change in the commit guidance of `upgrade-dependencies`. (#2019)

### 🪦 Removed

- 🚨 **Breaking:** Removes the skills `orchestrate`, `orchestrate-dev`, `orchestrate-review`, `plan-orchestrable-steps`, and `find-orchestration-savings`, together with the subagents that only those skills dispatched, such as `orchestrated-coder`, `planner`, and the `aspect-*` reviewers. (#1943)
- Removes the `orchestration` block (review rounds, severity thresholds, MCP policy, and per-role model overrides) from the `preferences.yaml` schema, which sets `additionalProperties: false`, so an editor that validates the file now reports an `orchestration` key as unknown. (#1943)
- Removes the parts of the surviving skills that served only engine runs: the `--run-id` argument of `create-devlog`, the `--role` argument and run-artifact path of `plan`, the orchestrated session type of `wrap-up`, the JSON-companion plan format of `refine-plan`, and the reuse of an active run directory by `review-branch`, which now always creates a new `{timestamp}-interactive` run directory. (#1943)
- 🚨 **Breaking:** Remove the codeassembly-mcp server (#1945)

  Removes the `codeassembly-mcp` server and its `codeassembly` registration in `.claude/settings.json`, because its five run-management tools served only the orchestration engine, which has been retired. Keeps the v3 run format in `codeassembly-run-core` as a read-only format, so that existing v3 runs stay readable after the removal of the only tool that wrote them.

- Removes the post-merge ripple, `groom-backlog --related-to`, which assessed the open tickets related to a merged ticket, along with the offers to run it from `merge-pr`, `wrap-up`, and `pull-from-backlog`. (#1980)

### 🐛 Bug fixes

- Fixes the issue that a next-steps menu could recommend an option by what the session holds, such as a table "already in context": `option-format` now names any pro or con that cites the conversation as one to cut, and `next-steps-after-plan` states that the saved ticket and plan are the complete handoff, with a fact found only in the session added to the artifact instead. (#1939)
- Corrects the context-clearing rationales in `implement-plan`, `next-steps-after-plan`, and `next-steps-after-review` that justified staying in the session by what the session remembers, so that each names the branch's commits and diff, the saved plan, or the saved review as its source. (#1939)
- Fixes the issue that `review-gh-pr` could select a different ticket on each run when a pull request body referenced several issues, by adding a `select-pr-ticket` helper that takes the first `closingIssuesReferences` entry or else the earliest reference in the body outside code. (#1954)
- Fixes the issue that `williamthorsen-collaboration-preferences` did not state when an agent may hand a step to the developer, by adding a "Handoffs" section that directs the agent to perform every step, verification included, and to hand over only the part that it cannot perform, with the reason. (#1956)
- Fixes the issue that `williamthorsen-tooling-preferences` read as licence to hand a sandbox-refused command to the developer, by rewriting the rule to direct the agent to retry the command through the permission gate or to ask once for the grant that clears it. (#1956)
- Fixes the issue that the plan template let a plan name the developer as the actor of a task or verification check: Every step now names the agent, a part that only the developer can perform is written as a `**Residue:**` line with its reason, and `plan-reviewer` and `handoff-reviewer` report a developer-assigned step that lacks one. (#1956)
- Fixes the issue that `implement-plan` turned a plan's developer-assigned verification step into a request for the developer to run it, by revising its steps to direct the agent to run every check itself, through a debug browser where one is provided, and to raise only the ask that a `**Residue:**` line states. (#1956)
- Fixes the issue that the action-items sweep let an agent fill the block with checks and commands that it could resolve itself, by naming those forms in the sweep and directing the agent to run such an item rather than ask it. (#1956)
- Fixes the issue that `summarize-change` headed the `## Details` subsections with labels of the agent's own, such as `🔧 Tooling` for `⚙️ Tooling`, rather than with the headings declared in `work-types.json`. (#1957)
- Fixes the issue that `review-branch` and `review-pr` created a new run directory for every review, so a re-review neither read nor joined the run that holds the earlier review and the author's response. (#1958)
- Fixes the issue that `respond-to-review` could select a run directory written by the retired orchestration engine when it looked for the newest review. (#1958)
- Addresses the issue that commit titles composed with `create-commit` contained backticks, which `title-voice.md` forbids, by directing step 3 of the skill to strip any backticks from the title text. (#1970)
- Fixes the issue that the rulebook's existing rules read as claims about the world rather than as instructions, by opening each with an imperative addressed to the agent. (#1973)
- Fixes the issue that `derive-session-context` returned a cached branch manifest after a preference change, which left `ticket_id`, `ticket_ref`, `artifact_base_dir`, and the other preference-derived fields at their original values until the file was deleted by hand. (#1993)
- Fixes the issue that `resolve-frontmatter.sh` read the manifest file directly and stamped artifacts with a stale `ticket_id` and `ticket_ref`, by taking the manifest from the deriver on every call. (#1993)
- Fixes the issue that `artifact-conventions.md` did not state that a `ticket_ref_prefix` other than `#` is part of `ticket_id` and names the artifact directory, such as `tickets/ABC-100/` for branch `100` under `ABC-`, and that changing the prefix sends later artifacts to a different directory. (#1994)
- Fixes the issue that `ticket-source-resolution.md` told the agent to join a numeric `ticket_id` to a Jira-style prefix read from `.agents/preferences.yaml`, a case that the session-context deriver never produces because it already includes that prefix in `ticket_id`. (#1994)
- Fixes the issue that `resolve-frontmatter.sh` looked for the `derive-session-context` helper in `skills/derive-session-context/`, where `sync` does not deploy it, by making the script search every source namespace under `skills/_sources/` and exit non-zero with the searched path when it finds no match or several. (#1999)
- Fixes the issue that `resolve-frontmatter.sh` reported a missing bundled helper when the path set by `RESOLVE_FRONTMATTER_BUNDLE_PATH` was not readable. (#1999)
- Fixes the issue that `pull-from-backlog` offered shelved tickets as candidates and counted them when choosing the Now milestone, which could produce a Now set made up only of shelved work. (#2002)
- Fixes the issue that `pull-from-backlog` showed a short or empty menu when the Now milestone held fewer eligible tickets than the menu limit, by filling the remaining slots with the highest-ranked eligible tickets from outside Now and marking each one `(outside Now)`. (#2002)
- Fixes the issue that `entry-drafter` and `title-voice.md` stated their doctrine in figures forbidden by the plain-speech rule, such as "earns its place", "the count is the tell", and "a ceiling, not a target", by replacing each with a literal statement. (#2005)
- Fixes the issue that `prepare-prototype-brief` stated its instructions as aphorisms and agentless statements, such as "Settled intent stays settled", rather than as imperatives that name the action. (#2018)
- Fixes the issue that `entry-drafter` and `summarize-change` stated that the lede reaches the changelog and the release notes, which `release-kit` renders from the change entries without the lede. (#2023)

### ⚡ Performance

- Declares `context: fork`, `model: sonnet`, and `background: false` on `create-commit`, so that Claude runs each commit in a fresh Sonnet subagent and waits for it, instead of running every commit step against the invoking session's whole context on the session's model. (#1979)

### 🏗️ Internal features

- Replaces the `create` subcommand of `resolve-review-run.mjs` with `open`, which returns the ticket's active run and creates a `{timestamp}-interactive` run directory only when the ticket directory does not contain one. (#1958)

### ♻️ Refactoring

- Moves review run-directory creation and lookup from the `review-branch` and `respond-to-review` instructions into the `resolve-review-run` helper so that every run follows one procedure, which selects the newest run and review by the timestamps in their names. (#1953)
- Replaces the inline `ENOENT` checks in `run-core`'s `resolve-base-dir.ts` and in `read-dir-entries.ts` and `list-markdown-files.ts` under `packages/guidance/content/test-utils/` with each package's existing `isEnoent`, and removes the private copy of the guard from the test utilities. (#2004)
- Moves `describe-change`, `capture-lede-decision`, and the work-types reader onto `@williamthorsen/change-grammar` and deletes the local engine in `packages/guidance/src/change-grammar/`, together with its release-kit parity test and its ESLint boundary rules. (#2007)

### 🧪 Tests

- Replaces the hand-rolled `process.stderr` spies and the console output rebuilt from spy call records in the repo's tests with `captureStdio` from `@williamthorsen/toolbelt.testing`, which restores the stream when the test scope exits and buffers console output into `stdout` and `stderr`. (#2003)

### ⚙️ Tooling

- Makes the `guidance` build generate `content/skills/_data/work-types.json` from the package's `CANONICAL_TAXONOMY`, and makes `check:content` fail when the committed copy differs from the generated one. (#2007)

### 🤖 Agentic support

- Adds a "Model declarations" section to the `codeassembly-repo-conventions` rulebook, which permits a skill to declare `model` only together with `context: fork` and limits every declared model to a Claude Code alias or a full `claude-` model ID, and adds `model-declarations.unit.test.ts`, which fails on a declaration that breaks either rule. (#1996)

### 📚 Documentation

- Adds `docs/schemas.md` to `codeassembly-guidance`, which lists the published schemas with their import paths and states which schema changes bump a schema's major version. (#2000)
- Changes the example template in `packages/guidance/docs/preferences.md` to the nested `[[{scope}|]{type}: ]` form, so that the example output for a change without a scope keeps the type. (#2006)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
