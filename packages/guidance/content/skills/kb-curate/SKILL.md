---
name: kb-curate
description: Audit a knowledge base for vault-wide hygiene (broken wikilinks, hardcoded paths, tag drift, stale verification, and supersede-chain defects) and optionally apply a curated safe set of fixes
user-invocable: true
---

# Curate a knowledge base

Report vault-wide hygiene findings for a single knowledge base and, with `--apply`, perform only the mechanically safe fixes. A bundled helper does the mechanical work: It resolves the KB, reads every record, runs the detection rules, and (under `--apply`) writes canonical tags and, in a legacy store, rewrites stale path-qualified wikilinks. You do the judgment work: Read the findings, decide which report-only items to act on, and run the named follow-up commands.

The split is deliberate: Detection is exhaustive and mechanical; remediation is conservative. The helper auto-fixes only what is mechanically safe and leaves everything else as a report-only finding that names the operator's next step.

For a single note's edit, use `kb-edit`. For new notes, use `kb-add`. For finding notes, use `kb-retrieve`.

**Announce at start:** "Using kb-curate to {audit | audit and fix} the {kb name} knowledge base."

## Arguments

| Argument            | Description                                                                                            | Required |
| ------------------- | ------------------------------------------------------------------------------------------------------ | -------- |
| `--kb <name>`       | The knowledge base to curate, or `@default` for the registry default. Defaults to a discovered `.kb/`. | No       |
| `--apply`           | Perform the safe fixes (tag canonicalization, and path-only wikilink rewrites in a legacy store).      | No       |
| `--stale-after <n>` | Verification-staleness threshold in whole days. Positive integer; defaults to 90.                      | No       |

A value-bearing flag accepts both `--kb coding` and `--kb=coding`. Without flags, the helper produces a read-only report.

### KB selection

The knowledge base is resolved the same way as `kb-add`: A concrete `--kb <name>` takes precedence over a discovered `.kb/` folder, and the registry's `default_kb` is reachable only via `--kb @default`. A `--kb <name>` that matches no registry entry is refused with `no-kb-resolvable`, and `--kb @default` without a configured `default_kb` with `no-default`. When `--kb` is not given and a `.kb/` folder is not discoverable, the run is refused with `missing-destination` rather than defaulting. A read-only report run accepts a KB marked `readonly: true` in `kb.yaml`; `--apply` against a readonly KB is refused with `readonly-kb`. Each run curates a single KB: Wikilink resolution and supersede chains are only valid within one vault, so curating several vaults is a shell loop over `--kb`.

A memex store is curated whole: Every record under `records/` is read, and `targets` and `exclude` in `.kb/config.yaml` do not select anything. In a legacy store, `.kb/config.yaml` decides which notes are curated: By default, only notes under `content/` are enumerated, and a store that keeps them elsewhere overrides the `targets` glob. A malformed `config.yaml`, `tag-aliases.yaml`, or `taxonomy.yaml` fails the run with `invalid-config` rather than being silently ignored.

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

- **Sibling `kb-edit.mjs`**: Required only for `--apply` tag canonicalization in a legacy store. The helper resolves it next to its own bundle; if the skills are deployed without co-location, a legacy store's tag fixes fail with a clear message while the read-only report and the wikilink sweep are unaffected.

## Detection categories

Each finding has a rule code and a severity. The field names below are those of a memex store; a legacy store names `verified-at` as `last-verified`. A memex store reports memex's own validation under the `memex.` prefix, such as `memex.unresolved-reference`, and `kb`'s store checks, in place of the `wikilinks.*` and `sources.*` rules, which only a legacy store reports; [Checking a store](https://github.com/williamthorsen/codeassembly/blob/main/packages/kb/docs/checking.md#a-store-in-the-memex-layout) in the kb package states the rules of each layout. In a legacy store, a `[[store:Target]]` link resolves against the store named by its prefix in the `kb.yaml` registry, and only into a store as shareable as this one.

| Rule code                       | Severity | Meaning                                                                                            |
| ------------------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `wikilinks.unresolved`          | error    | A `[[Target]]` does not resolve to any vault note.                                                 |
| `wikilinks.basename`            | warning  | Two or more notes share a basename (reported once for the vault).                                  |
| `wikilinks.unknown-store`       | error    | A `[[store:Target]]` names a store not declared by any `kb.yaml` entry.                            |
| `wikilinks.disallowed-store`    | error    | A `[[store:Target]]` names a store less shareable than this one.                                   |
| `wikilinks.store-unavailable`   | warning  | A `[[store:Target]]` names a store that could not be read on this machine.                         |
| `wikilinks.registry-unloadable` | error    | `kb.yaml` would not load, so a `[[store:Target]]` cannot resolve (once per run).                   |
| `paths.user-home`               | error    | A hardcoded `/Users/{name}/` path; use `~/` instead.                                               |
| `tag-alias`                     | warning  | A `tags` entry is a known alias of a canonical tag.                                                |
| `taxonomy.missing`              | warning  | A `shared` store's taxonomy is absent or does not declare any domains.                             |
| `taxonomy.undeclared`           | warning  | A folder contains notes but `.kb/taxonomy.yaml` does not declare a domain for it.                  |
| `taxonomy.unused`               | warning  | A declared domain does not have a note at or beneath it.                                           |
| `taxonomy.orphan`               | warning  | A declared domain's parent is undeclared.                                                          |
| `config.scope-missing`          | warning  | `.kb/config.yaml` does not declare `scope`.                                                        |
| `config.kind-missing`           | warning  | `.kb/config.yaml` does not declare `kind`.                                                         |
| `config.repo-missing`           | warning  | A `project` store does not declare `repo`.                                                         |
| `config.repo-unexpected`        | warning  | A `domain` store declares `repo`.                                                                  |
| `config.targets-ignored`        | warning  | A memex store's `.kb/config.yaml` declares `targets` or `exclude`, which do not apply there.       |
| `sources.invalid`               | error    | A source record does not parse.                                                                    |
| `sources.body-changed`          | error    | A source record's document no longer matches its digest.                                           |
| `sources.misplaced`             | error    | A source record's file name does not derive from its `external-id`.                                |
| `sources.citation-unresolved`   | error    | A `sources` entry does not resolve to a source record in the store.                                |
| `verification.unmarked`         | warning  | The assertion does not have a `verified-at` field; reported only when the vault uses verification. |
| `verification.stale`            | warning  | `verified-at` is older than `--stale-after` days.                                                  |
| `supersede.dangling`            | error    | Legacy only: A `superseded-by`/`supersedes` target is not a vault note.                            |
| `supersede.cycle`               | error    | The assertion is in a supersede loop.                                                              |
| `supersede.asymmetric`          | warning  | Legacy only: `A.superseded-by → B` without the matching `B.supersedes → A`.                        |
| `assertion.unreadable`          | error    | The store's reader cannot read the assertion; the message names the fields that block it.          |

The `taxonomy.*` and `config.*` rules describe the vault rather than a note, so each is reported once, against `.kb/taxonomy.yaml` or `.kb/config.yaml`; a `taxonomy.*` message names its domain. `taxonomy.missing` reports a `shared` store whether or not it contains any notes. The three drift rules are self-configuring in the same way `verification.unmarked` is: The helper reports none of them for a vault whose `.kb/taxonomy.yaml` is absent, or present but declaring nothing. The kb package's README states which stores must declare a taxonomy.

`verification.unmarked` is self-configuring: It is reported only when the vault actually uses verification (that is, when at least one assertion has a well-formed `verified-at` value). In a vault that has not adopted verification stamps, an unmarked assertion is not a finding. An assertion whose `verified-at` value is malformed is reported as `assertion.unreadable` instead, and it does not count as adoption. `verification.stale` is unaffected: An assertion with a stale `verified-at` is always flagged.

A memex store records a supersession only as the new assertion's `supersedes`, which names the old record's filename stem; the helper derives the other end, so a memex store reports neither `supersede.asymmetric` nor `supersede.dangling`: `memex.unresolved-reference` reports a `supersedes` stem that does not resolve.

## Remediation under `--apply`

Only these fixes are applied; everything else stays report-only.

- **Tag canonicalization**: For each record with a `tag-alias` finding, the helper rewrites its tags through the KB's alias map, deduplicated and in order, without changing `updated-at`.
  - In a memex store, the helper writes an assertion through `kb`'s `updateAssertion` and an observation through `updateObservation`. Any other record, such as a source or a record that the store's reader cannot map, gets an `ok: false` fix whose message says why the fix does not apply, and nothing is written.
  - In a legacy store, the helper invokes `{skill:kb-edit} --retag` once with the note's current tags, so that `kb-edit` remains the sole writer of the note's frontmatter.
- **Path-only wikilink rewrites**, in a legacy store only, because a memex link names a filename stem rather than a path: A cross-file sweep that normalizes a link's stale path prefix when its basename resolves to exactly one note. Only path-qualified links (those containing a `/`) are repaired: A bare-basename link that resolves uniquely is valid, does not produce a finding, and is left untouched, so remediation never changes a vault's link style. The rewrite preserves any `|alias`, `#anchor`, and the path-qualified style; unresolved and ambiguous links are never auto-rewritten.

Each fix returns a per-finding result reporting `ok: true/false` and the operation invoked: `updateAssertion`, `updateObservation`, or `none` for a fix that does not apply in a memex store, and `kb-edit --retag` or `rewrite-wikilink` in a legacy store. A single fix failure does not abort the run.

### Report-only follow-ups

The remaining findings name the operator's next step:

- **Stale or unmarked verification** → re-confirm the assertion, then `kb-edit <path> --verify`.
- **Supersede defects** → repair with `kb-edit <old> --supersede-with <new>`, or correct the offending `supersedes` field (or, in a legacy store, `superseded-by`).
- **Missing taxonomy** → declare at least one domain in `.kb/taxonomy.yaml`; in a store that already contains notes, `kb taxonomy init` derives the domains from them.
- **Taxonomy drift** → declare the folder in `.kb/taxonomy.yaml`, or move the notes to a declared domain. On a vault adopting a taxonomy for the first time, `kb taxonomy init` declares every folder that already contains notes in one pass.
- **Store config, memex validation, source records, and unreadable assertions** → fix the field or file that the message names.
- **Unresolved wikilinks, basename collisions, hardcoded paths** → resolve manually; these are too context-dependent to auto-fix.

## Process

### 1. Run the read-only report first

Always start without `--apply`. Read the findings and decide which report-only items warrant action.

```bash
node {harness_home_dir}/skills/kb-curate/kb-curate.mjs --kb coding
node {harness_home_dir}/skills/kb-curate/kb-curate.mjs --kb coding --stale-after 30
```

### 2. Apply the safe fixes when warranted

```bash
node {harness_home_dir}/skills/kb-curate/kb-curate.mjs --kb coding --apply
```

### 3. Handle the result

The helper prints a JSON object to stdout. On success the payload contains `ok: true`, the run `mode` (`report` or `apply`), the resolved `kb`, the `findings` array, a severity `summary`, and (under `--apply`) an `applied` array of per-fix results. Under `--apply`, the reported `findings` are the residual findings after the fixes ran.

On failure, `ok: false` plus a categorical `error` code:

| Code                  | What it means                                                                               | What to do                                                            |
| --------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `invalid-args`        | Unknown flag, missing value, or a non-positive-integer `--stale-after`.                     | Correct the invocation. The message names the specific defect.        |
| `invalid-config`      | A malformed `.kb/config.yaml`, `.kb/tag-aliases.yaml`, or `.kb/taxonomy.yaml` in the store. | Fix the named file. The message names the offending file.             |
| `no-kb-resolvable`    | `--kb <name>` did not match any entry in the `kb.yaml` registry.                            | Confirm the `--kb` name against the registry.                         |
| `missing-destination` | `--kb` was not given, and the helper did not discover a `.kb/`.                             | Run from inside the vault, or pass `--kb <name>` or `--kb @default`.  |
| `no-default`          | `--kb @default` was given, but `kb.yaml` does not configure a `default_kb`.                 | Name a KB with `--kb <name>`, or configure `default_kb` in `kb.yaml`. |
| `readonly-kb`         | `--apply` was used against a KB marked `readonly: true` in `kb.yaml`.                       | Drop `--apply` for a read-only report, or use a writable KB.          |

System failures (out-of-disk, permission denied) print to stderr and exit non-zero. They are out of band and never appear as a structured `error` code.

## Completion

A hygiene report for the resolved KB, partitioned by severity, with each report-only finding naming its follow-up command. Under `--apply`, the safe fixes are written and the residual findings plus per-fix results are reported so that the user can verify what changed and what remains.
