# Assessment runs

The `assessment-runs` helper records each assessment run in one store that every machine reads, so that a later check can tell when a repository's unit last ran and against which commit and rulebook versions. Its source is `src/assessment-runs/`, and the bundle is deployed as `{harness_home_dir}/scripts/assessment-runs.mjs`.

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

A record file never conflicts with another, because each run writes a new file; a rebase therefore fails only on an unrelated change. A failed step leaves the file and any commit in place, and a later `record` pushes a commit that an earlier one left behind. A reader of the store, such as a check of which units are due, fetches and fast-forwards before it reads.

## Commands

Every command prints one JSON result. `--help` documents the helper's commands, and `record --help` every flag of `record`.

```bash
node {harness_home_dir}/scripts/assessment-runs.mjs record --kind <kind> --repository <owner/name> --scope <path> \
  --ticket <url|ref> --findings <path> --findings-count <n> (--commit <sha> | --target <target>) \
  [--accepted-count <n>] [--time <iso>] [--rulebook <path>]... [--rulebook-version <slug>=<version>]... [--dry-run]
```

`--rulebook` names a deployed guidance file, and `record` stores each rulebook that the file marks with its slug line, with the version on the line below it, or `null` when the rulebook declares none. A file without any marker is listed in `skippedRulebooks` and not stored. `--rulebook-version` states a rulebook's version directly, for a run whose files are gone. `--dry-run` resolves the store, validates the record, and refuses an existing file, then prints the record and its path without writing.

## Results

On success: `{ ok: true, store, path, record, skippedRulebooks, sync }`, where `sync` is `{ committed, pushed, step?, reason?, detail? }`. `step` is `commit`, `fetch`, `rebase`, or `push`; `reason` is `not-a-repository`, `no-upstream`, `dirty-tree`, or `failed`, with git's message in `detail`. A sync that does not push is still a success, exit 0. Under `--dry-run`, `dryRun: true` replaces `sync`.

On a refusal, `{ ok: false, error, message }`, exit 1, with `error` one of `store-not-configured`, `unknown-store`, `readonly-store`, `invalid-record`, `record-exists`, and `rulebook-unreadable`. A usage error is `invalid-args`, exit 2.
