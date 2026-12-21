# Customer-insights helper

`src/assess-customer-insights/` contains the helper that runs the mechanical steps of the customer-insights brief (`content/skills/_data/customer-insights/brief.md`, at the version that its frontmatter states), bundled to `content/skills/assess-customer-insights/assess-customer-insights.mjs` and run by the `assess-customer-insights` skill. It creates and locates runs, profiles a database dump and proposes the class of each of its fields, scans relayed answers for personal data, checks the transcribed answers against their question plans, validates the files that the run's agents write, merges the lens findings, prepares the refuter's input, builds the review queue, and renders the report. It does not make any network request, it writes only inside the run directory, and nothing that it prints or saves contains an item of personal data.

## Commands

Every command prints one JSON result to stdout. A result has `ok: true` and the command's fields, or `ok: false` with an `error` code and a `message`, in which case the command exits 1. A value-bearing flag accepts both `--flag value` and `--flag=value`; `--join` may be repeated, and every other flag may be given once. A relative path resolves against the working directory.

```bash
assess-customer-insights.mjs init-run --run-dir <dir> --brief <path>
assess-customer-insights.mjs locate-run --ticket-dir <dir>
assess-customer-insights.mjs clock --run-dir <dir> --stage <0-6> --event start|end
assess-customer-insights.mjs schema --kind <kind>
assess-customer-insights.mjs validate --kind <kind> --file <path>
assess-customer-insights.mjs coverage --run-dir <dir> --brief <path>
assess-customer-insights.mjs profile --run-dir <dir> --source <id>
assess-customer-insights.mjs confirm-classification --run-dir <dir> --source <id> --by <name>
assess-customer-insights.mjs check-plan --run-dir <dir> --source <id> --round <n>
assess-customer-insights.mjs ingest --run-dir <dir> --source <id> --round <n> [--accept-visible]
assess-customer-insights.mjs check-answers --run-dir <dir> --source <id> --round <n>
assess-customer-insights.mjs merge --run-dir <dir> [--join <id>,<id>...]...
assess-customer-insights.mjs refuter-input --run-dir <dir>
assess-customer-insights.mjs queue --run-dir <dir>
assess-customer-insights.mjs report --run-dir <dir> --template <path> --brief <path>
```

- **`init-run`** creates the run directory with its `lenses/` and `relay/` subdirectories and its run record, `run.json`, which records the brief's version from `--brief`. It reports `runDir` and `briefVersion`. A directory that already contains a run record is `run-exists`.
- **`locate-run`** finds the newest run of `--ticket-dir`, by run ID, among the directories of its `customer-insights/` directory that contain a run record, and reports `found`, `runDir` (or null), and `finished`, whether the run record has a `report` section.
- **`clock`** records the start or the end time of a brief stage and reports `stage`, `event`, and `time`. A start replaces an earlier one; an end without a start is `invalid-args`.
- **`schema`** prints the JSON Schema of a file kind. **`validate`** checks a file against its kind and reports `kind` and `file`; the `inputs` kind reads the fenced `yaml` block of `inputs.md`, and also refuses an open question that names a source which `sources` does not list, or a file source.
- **`coverage`** routes each entry of the run's lenses to the sources whose domain the entry's `**Domains:**` field names, reading the lens files relative to `--brief`, and writes `coverage.json` and `coverage.md`. It reports `path`, `entries`, `asked` (entries with a relay source), `setAside` (entries that only a file source could answer), and `uncovered` (entries without a source). An entry without a `**Domains:**` field, or with a domain that `SOURCE_DOMAINS` does not list, is `invalid-input`.
- **`profile`** reads the dump of a file source and writes `file/{source}/profile.json` and `file/{source}/classification.json`. The source's `format` in `inputs.md` decides how the dump is read: `postgres-plain` is a `pg_dump` plain-SQL file, `postgres-archive` is a `pg_dump` custom, directory, or tar archive, which `pg_restore` converts to plain SQL as a stream, and `other`, the default, is set aside. Only a file source has a `format`, and its `access` is the dump's path, in which a leading `~/` resolves against the home directory. `profile` streams the dump and writes no row: The profile records, per table, its row count and, per column, its type, null rate, date range, and text-length buckets, and never a value of a text field or the date range of a protected one. The classification proposes each field's class, `readable`, `presence-only`, or `protected`, with an `identifier` flag and the `reason` that names the rule that fired, and the user and account join keys with the columns that reference them. The `protected-fields` item of `inputs.md` names protected fields as comma-separated `column`, `table.column`, or `schema.table.column` tokens; `profile` ignores a token of any other shape and reports it in `protectedFieldsIgnored`. `profile` replaces the profile on each run and replaces the classification unless it is confirmed. It reports `profilePath`, `classificationPath`, `classificationKept`, `tables`, and `fields`, the count of each class. A relay source is `not-file-source`, a source whose format is `other` is `unsupported-format`, a dump that does not exist is `missing-dump`, an archive while `pg_restore` is not on `PATH` is `pg-restore-missing`, and an archive that `pg_restore` cannot read is `dump-unreadable`, with the first line of its error.
- **`confirm-classification`** validates `file/{source}/classification.json`, which the developer's corrections may have changed, records `--by` and the time as its `confirmed`, and reports `path`, `by`, and `at`. An absent classification is `missing-classification`, and an invalid one is `invalid-input`, with the field named. `requireConfirmedClassification` in `src/assess-customer-insights/classification.ts` is the check for a command that reads a dump's values: It refuses an absent classification with `missing-classification` and an unconfirmed one with `unconfirmed-classification`.
- **`check-plan`** checks the round's `plan.json` against `coverage.json` and reports `misrouted`, each question that names an entry which the routing does not send to the plan's source, with the reason, `unresolved`, each reference of a `reconcile` relation that does not name an expected figure of a question in this plan or in a plan of an earlier round of the source, `unreconciled`, each follow-up that addresses a `totals-do-not-reconcile` flag while no relation of the plan references one of its expected figures, and `asksSource`, whether the plan contains a question with the `SRC` prefix. A run without `coverage.json` is `missing-coverage`.
- **`ingest`** scans `relay/{source}/round-{nn}/answers.md` for personal data, line by line, with the classes of the security helper's personal-data pass (`src/assess-security/personal-data.ts`), and writes `ingest.json` beside it, replacing an earlier scan. It reports `ingested`, `acceptedVisible`, `hits` (each a line and a class, never a value), and `scannedAt`. The round is ingested when the scan finds nothing, or with `--accept-visible`. A round without `answers.md` is `missing-answers`. `ingest` and `check-answers` accept only a source that `inputs.md` lists with `kind: relay`: another listed source is `not-relay-source`, and an unlisted one is `unknown-source`.
- **`check-answers`** checks the round's `answers.json` against its `plan.json` and writes `flags.json`, then sets `closedBy` on each flag of any round of the source that its follow-ups resolve. A follow-up names the question that it `follows` and the flag kind that it `addresses`, and it closes only the flags of that kind on that question, once every follow-up that addresses the kind is resolved. A follow-up is resolved when it is answered without a flag, or when each of its own flags is closed. It reports the round's `flags` and the source's `open` flags. A round that `ingest` has not ingested is `not-ingested`; an answer to a question that the plan does not ask is `unknown-question`. `FLAG_KINDS` in `src/assess-customer-insights/schemas.ts` lists the flags; the brief's stage 2 states when each applies. A question whose ID has the `SRC` prefix is flagged only when it is unanswered. A relation that does not reconcile is flagged on the round's follow-up that addresses a `totals-do-not-reconcile` flag, when the relation references one, and otherwise on the first question of the round that it references. A reconciliation relation compares the sum of its parts with its total, within its absolute tolerance, once every figure that it names has an answer in this round or an earlier one.
- **`merge`** collects every `lenses/*.json` into `findings.json` and reports `findings` and `joined`. Each `--join` names findings that report one insight; the group takes the fields of its lowest ID and lists every ID under `sources`. A finding whose evidence names a question without an answer is `unanswered-evidence`; an ID used twice is `invalid-input`; a join that names an unknown ID or an ID already joined is `invalid-args`.
- **`refuter-input`** writes `refuter-input.json`: each finding's ID, claim, metric, and evidence, without its evidence strength or the lens's reasoning.
- **`queue`** writes `queue.md`: each finding with the lens's and the refuter's evidence strength, the refuter's verdict and argument, and the recommendation, then the open answer flags as one item. It reports `path`, `findings`, `openFlags`, and `withoutRecommendation`. A finding that `refutation.json` does not cover is `missing-refutation`.
- **`report`** renders `report.md` from the template, records it in the run record, and reports `path`, `ranked`, and `rejected`. A finding without a refutation is `missing-refutation`, one without a disposition is `undisposed-finding`, and a template section that `report-notes.json` does not fill is `missing-section`. The ranked sections contain only the confirmed and changed findings, ranked per the brief's "Ranking" section with the disposition's evidence strength and decision impact; the rejected ones go to the `other-findings` block. The `terms` and `evidence-scale` blocks print the brief's own sections. The `limitations-and-open-questions` block lists each file source as set aside, and each lens entry that the routing does not send to a relay source.

## Run directory

| File                                     | Written by                                | Kind              |
| ---------------------------------------- | ----------------------------------------- | ----------------- |
| `run.json`                               | `init-run`, `clock`, `report`             | the run record    |
| `inputs.md`                              | the skill, at stage 0                     | `inputs`          |
| `coverage.json`                          | `coverage`                                | `coverage`        |
| `coverage.md`                            | `coverage`                                | the routing table |
| `file/{source}/profile.json`             | `profile`                                 | `profile`         |
| `file/{source}/classification.json`      | `profile`, `confirm-classification`       | `classification`  |
| `relay/{source}/round-{nn}/plan.json`    | the skill, at stages 1 and 2              | `question-plan`   |
| `relay/{source}/round-{nn}/plan.md`      | the skill                                 | paste-ready plan  |
| `relay/{source}/round-{nn}/answers.md`   | the developer, or the skill from the chat | the saved answers |
| `relay/{source}/round-{nn}/ingest.json`  | `ingest`                                  | the scan          |
| `relay/{source}/round-{nn}/answers.json` | the skill                                 | `answers`         |
| `relay/{source}/round-{nn}/flags.json`   | `check-answers`                           | `flags`           |
| `lenses/{lens slug}.json`                | `customer-insights-assessor`              | `lens-findings`   |
| `findings.json`                          | `merge`                                   | `findings`        |
| `refuter-input.json`                     | `refuter-input`                           | the refuter input |
| `refutation.json`                        | `customer-insights-refuter`               | `refutation`      |
| `recommendations.json`                   | the skill, at stage 5                     | `recommendations` |
| `queue.md`                               | `queue`                                   | the review queue  |
| `dispositions.json`                      | the skill, from the developer's reply     | `dispositions`    |
| `report-notes.json`                      | the skill, at stage 6                     | `report-notes`    |
| `report.md`                              | `report`                                  | the report        |

`src/assess-customer-insights/schemas.ts` defines each kind, except `profile` and `classification`, which `src/assess-customer-insights/dump-schemas.ts` defines, and `schema --kind <kind>` prints it. A figure reference in a plan's `reconcile` relation is `{question ID}.{figure name}`, such as `RC-1-03.paying`, and may name a question of any earlier round of the same source.
