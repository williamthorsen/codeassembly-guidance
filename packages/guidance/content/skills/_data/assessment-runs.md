# Assessment runs

The `assessment-runs` helper records each assessment run in one store that every machine reads, and ranks the units of a set of clones by how far each is past due for another run. Its source is `src/assessment-runs/`, and the bundle is deployed as `{harness_home_dir}/scripts/assessment-runs.mjs`.

## The store

The store is the git repository of records about assessments that `assessment_records.store` names in the global preferences file, per [preferences](preferences.md#assessmentrecords). The store is not a knowledge base: The helper uses the KB registry only to turn that name into a path on each machine, and the store's git remote to share the records. The records are JSON files, not notes, and the KB skills do not read them. A store that the registry marks `readonly` is refused.

Each run is one new file:

```
{store}/content/assessment-runs/{owner}/{name}/{kind}/{scope key}/{YYYYMMDD-HHMMSSZ}.json
```

The scope key is the scope passed through `encodeURIComponent`, with the whole repository (`.`) as `%2E`, so that distinct scopes never share a directory. The file name is the run's time. The helper never opens an existing record for writing: A correction is a new record.

## The record

`src/assessment-runs/schema.ts` defines the record's shape, which every subcommand imports. A record contains the kind, the repository, the scope, the time, the assessed commit or the served target, the rulebooks that the run read with their declared versions, the ticket, a pointer to the findings, and the outcome counts.

## Git rules

`record` follows these rules, in order, and stops at the first step that fails:

1. A store that is not a git work tree is written without a sync.
2. It commits the new file alone, naming its path, so that other staged or unstaged changes in the store stay as they are. The commit runs the store's hooks and uses its identity and signing configuration.
3. A branch without an upstream keeps the commit local.
4. It fetches, and when the upstream is ahead, it rebases onto it: This is its pull. It does not rebase a tree with uncommitted changes to tracked files, and it aborts a rebase that stops on a conflict.
5. It pushes.

A record file never conflicts with another, because each run writes a new file; a rebase therefore fails only on an unrelated change. A failed step leaves the file and any commit in place, and a later `record` pushes a commit that an earlier one left behind. A reader of the store, such as `rank`, fetches and fast-forwards before it reads.

## Commands

`record` prints one JSON result, and `rank` a table or, under `--json`, one JSON result. `--help` documents the helper's commands, and `record --help` every flag of `record`.

```bash
node {harness_home_dir}/scripts/assessment-runs.mjs record --kind <kind> --repository <owner/name> --scope <path> \
  --ticket <url|ref> --findings <path> --findings-count <n> [--commit <sha>] [--target <target>] \
  [--accepted-count <n>] [--time <iso>] [--rulebook <path>]... [--rulebook-version <slug>=<version>]... [--dry-run]
```

A record names `--commit`, `--target`, or both. `--rulebook` names a deployed guidance file, and `record` stores each rulebook that the file marks with its slug line, with the version on the line below it, or `null` when the rulebook declares none. A file without any marker is listed in `skippedRulebooks` and not stored. `--rulebook-version` states a rulebook's version directly, for a run whose files are gone. `--dry-run` resolves the store, validates the record, and refuses an existing file, then prints the record and its path without writing.

## Results

These are the results of `record`; [Ranking](#ranking) states those of `rank`.

On success: `{ ok: true, store, path, record, skippedRulebooks, sync }`, where `sync` is `{ committed, pushed, step?, reason?, detail? }`. `step` is `commit`, `fetch`, `rebase`, or `push`; `reason` is `not-a-repository`, `no-upstream`, `dirty-tree`, or `failed`, with git's message in `detail`. A sync that does not push is still a success, exit 0. Under `--dry-run`, `dryRun: true` replaces `sync`.

On a refusal, `{ ok: false, error, message }`, exit 1, with `error` one of `store-not-configured`, `unknown-store`, `readonly-store`, `invalid-record`, `record-exists`, and `rulebook-unreadable`. A usage error is `invalid-args`, exit 2.

## Ranking

```bash
thor-repo list --json | jq -r '.repos[].path' | node {harness_home_dir}/scripts/assessment-runs.mjs rank \
  --harness-dir {harness_home_dir} [--kind <kind>] [--json]
```

`rank` reads one clone path per line on stdin and reads each clone's `owner/name` from its `origin` remote on GitHub; it does not read the repo registry. `rank --help` documents its flags, its statuses, and its exit codes.

**Policies.** Each kind is declared by an `assessment-policy.json` in its skill's directory, which `rank` finds under `{harness-dir}/skills/*/`. `src/assessment-runs/policy.ts` defines its shape: the kind, the skill that its assessment tickets name, the scope inventory, an optional probe command, and each signal's threshold and its inclusion and exclusion globs. The `recorded` inventory lists only the scopes that the store holds records of, so that a repository enters the ranking with its first recorded run rather than as never assessed; a probe command receives an empty `scopes` under it. The `watched-files` signal must declare `include`. `assessment_records.thresholds` in the global preferences replaces a threshold on one machine, per [preferences](preferences.md#assessmentrecords).

**Probes.** A probe measures each scope of one clone. A policy without a `probe` uses the record probe, which compares each scope's newest record in the store with the clone's `HEAD`: `churn` is the lines changed since the assessed commit over the scope's lines, `age` the days since the run when a commit has touched the scope since, `rulebook-versions` the recorded rulebooks whose deployed version has changed, and `watched-files` the files inside the scope that the signal's `include` globs match and that changed since the assessed commit. When a recorded scope is missing at `HEAD`, the record probe follows git's renames from the record's commit to `HEAD`, and when a directory that they point to holds more than half of the scope's files under their paths inside the scope, it measures that directory from the record and reports the earlier path as `movedFrom`, and a commit that only renames its files does not count toward `age`; of two records for one directory, the newer counts. `src/assessment-runs/record-probe.ts` implements the rule. A policy's `probe.command` names any other probe, such as the helper of a skill that keeps its own record, as `revise-prose` does for the `prose` kind and `streamline-guidance` for the `streamline` kind: `rank` writes the request to its stdin and reads one object from its stdout. `src/assessment-runs/probe-schema.ts` defines both shapes, including the probe codes that a warning may contain; `rank` gives a probe warning without one the code `probe-warning`. Each probed scope states its `lastRun`, its time and the ticket that it cites when it cites one, or null when the scope was never assessed; only the record probe also reports the ledger record as `lastRecord`.

**Status and score.** A signal's ratio is its value over its threshold, and a scope's score is its highest ratio, so that several signals below their thresholds never add up to due; an unknown signal does not count. A scope never assessed ranks above every scored scope. A scope is set apart, not ranked, when it is missing at `HEAD` and the probe could not follow it to a current path, when the ticket that its last run cites is open (its triage is open), or when another open ticket opens with its [`Run` line](spike-conventions.md#assessment-tickets), under its current path or the path at which its record was taken. A lookup that cannot run is a warning, and the scope is ranked on its signals.

**Result.** Under `--json`, `{ ok: true, generatedAt, entries, apart, warnings }`, which `src/assessment-runs/run-rank.ts` and `rank.ts` define: `entries` holds the ranked scopes in order, `apart` the scopes set apart, and each entry its `skill`, copied from its kind's policy, its status, score, `due`, each signal's value, threshold, and ratio, its `lastRun`, its `lastRecord`, which is null when its probe does not read the ledger, and `movedFrom` when that record was taken at an earlier path, which the table shows beside the scope as `(recorded at {path})`. Each warning contains a `code`, whose effect is `unsafe` or `informational`; `rank --help` lists the codes, and `src/assessment-runs/warning-codes.ts` defines them. A program that files assessment tickets does not file for an entry that an `unsafe` warning concerns, by the warning's `repository`, `kind`, and `scope`, because the entry may be pending or gated in fact. A field that an `unsafe` warning omits matches every value: A warning without `scope` concerns every entry of its repository and kind, and one without `repository` concerns every entry. On a refusal, `{ ok: false, error, message }`, exit 1, with `error` one of `no-policies`, `store-not-configured`, and `unknown-store`. A usage error is `invalid-args`, exit 2.
