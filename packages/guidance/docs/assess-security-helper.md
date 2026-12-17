# Security-review helper

`src/assess-security/` contains the helper that runs the mechanical steps of the security-review brief (`content/skills/_data/security-review/brief.md`, version 2), bundled to `content/skills/assess-security/assess-security.mjs` and run by the `assess-security` skill. It reports what the machine has for a review, stages a local semgrep ruleset, exports the reviewed tree, runs the scanners, scans for personal data, shows source with its literals masked, validates the files that the review's agents write, computes coverage, merges the lens findings, prepares the refuter's input, builds the review queue, renders the report, and records each step in a run record. It does not write anything remote, and nothing that it prints or saves contains a secret's value, an item of personal data, or a commit author's name or email.

## Commands

Every command prints one JSON result to stdout. A result has `ok: true` and the command's fields, or `ok: false` with an `error` code and a `message`, in which case the command exits 1. A value-bearing flag accepts both `--flag value` and `--flag=value`; `--scope`, `--exclude`, `--tool`, `--class`, `--join`, `--keep-apart`, `--sensitive`, and `--unread-reason` may be repeated, and every other flag may be given once. A relative path resolves against the working directory.

```bash
assess-security.mjs clock --run-dir <dir> --stage <0-6> --event start|end
assess-security.mjs export --run-dir <dir> --root <repo> --commit <ref> --out <dir> --scope <path>... [--exclude <glob>]... \
  --purpose review|rehearsal
assess-security.mjs baseline --run-dir <dir> [--cache-dir <dir>] [--semgrep-config <file>] [--allow-fetch] \
  [--tool <name>=<path>]...
assess-security.mjs pii-scan --run-dir <dir> [--class <class>]...
assess-security.mjs preflight [--root <repo>] [--rules-dir <dir>]
assess-security.mjs dispose-lead --run-dir <dir> --id <id> --reason <text>
assess-security.mjs show --run-dir <dir> --file <path> [--from <line>] [--to <line>]
assess-security.mjs stage-semgrep-rules [--rules-dir <dir>] [--replace]
assess-security.mjs schema --kind <kind>
assess-security.mjs validate --kind <kind> --file <path>
assess-security.mjs coverage --run-dir <dir>
assess-security.mjs merge --run-dir <dir> [--join <ref>,<ref>...]... [--keep-apart <ref>,<ref>...]...
assess-security.mjs refuter-input --run-dir <dir>
assess-security.mjs queue --run-dir <dir> [--sensitive <path>]... [--unread-reason <directory>=<text>]...
assess-security.mjs report --run-dir <dir> [--out <path>]
```

- **`clock`** records the start or end time of a brief stage and reports `stage`, `event`, and `time`. A second start, an end without a start, and a second end are `invalid-args`.
- **`export`** writes the tree of `--commit`, limited to the `--scope` paths and without the files that an `--exclude` glob matches, to `--out`, which must be empty or absent and outside the run directory. `--purpose` records the run's purpose, `review` or `rehearsal`, in the run record. It reports `commit` (the full hash), `out`, `files` (a count), and `purpose`. A scope path must be relative and stay inside the repository. A commit that does not resolve is `git-failed`. Running `export` a second time on the same run directory is `invalid-args`.
- **`baseline`** runs each [scanner](#scanners) over the exported tree, saves its results to `baseline/{tool}.json` in the run directory, and reports each scanner's `name`, `status` (`ran`, `not-run`, or `failed`), `reason`, and `results` (a count). A scanner that does not apply, cannot be found, or fails is recorded with its reason, and the others still run. Without `--allow-fetch`, a scanner that is not on `PATH` and not named by `--tool` is not run, and nothing is fetched. `--tool` names a scanner's executable. `--cache-dir` holds the dependency scanner's offline databases, `assess-security/osv-db` under the temporary directory by default. Running `baseline` a second time on the same run directory is `invalid-args`.
- **`pii-scan`** scans each exported text file for personal data and saves one result per class per line to `baseline/personal-data.json`. It reports `results`, `counts` by class, and `output`. The classes are `email`, `phone`, `payment-card` (Luhn-checked), and `ip-address` (public IPv4 and IPv6 only); `--class` limits the scan to the classes named, all by default. Binary files, files over 1 MiB, and symbolic links are skipped and counted in the run record. Running it a second time on the same run directory is `invalid-args`.
- **`preflight`** reports what a review needs and what the machine lacks, without a run directory and without writing anything. `scanners` lists each [scanner](#scanners) with its `status`: `installed` with its `route`, `fetch-only` with the `route` that `baseline --allow-fetch` would take, or `unavailable` with its `reason`. `containerRuntime` reports whether docker is `installed` and `running` (`docker info` exits 0), and `neededBy`, the `fetch-only` scanners whose route is an image. `semgrepRuleset` reports the [standing ruleset](#standing-ruleset) at `--rules-dir`: its `path`, whether it `exists`, the `commit` and `rules` count from its manifest, or `stageWith`, the command that stages it. `deletionPaths` lists what Claude Code keeps for `--root` (the working directory by default) and, from a linked worktree, for the main worktree, each with its `purpose` and whether it `exists`: the local paths that the end of an engagement deletes. They are each project's directory of session transcripts and memory, the `file-history/` directory of each of those sessions, the prompt history `history.jsonl`, whose lines for the projects are deleted rather than the file, and each `paste-cache/` file that those lines reference. It deletes nothing.
- **`dispose-lead`** marks the saved result `--id` as dismissed with `--reason`, and reports `id`, `tool`, and `disposition`. An unknown ID and an empty reason are `invalid-args`.
- **`show`** prints lines of one exported file as `{ file, totalLines, lines: [{ number, text }] }`, 200 lines from `--from` by default, clamped to the end of the file. When the run record contains gitleaks results, each line that a tree result names is masked whole as `«flagged:{length}»`, whether or not the result was dismissed. On the other lines, the content of each string literal is masked as `«str:{length}»`. Outside a literal, `show` masks the unquoted value assigned to a key whose name suggests a secret, such as `password`, `GITHUB_TOKEN`, or a name with a `key` or `pw` segment, as `«value:{length}»`; a URL's credentials and the `user:password` argument of a `-u` or `--user` option as `«userinfo»`; each run of 20 or more token characters that contains letters and digits, at least four digits when the letters are of one case, or 32 or more hexadecimal digits, as `«token:{length}»`; each email as `«email@{domain}»`; and each run of seven or more digits, separators allowed, as `«digits:{count}»`. A template or triple-quoted literal is tracked across lines from the start of the file; a single or double quote masks at most to the end of its line, so an apostrophe in a comment masks the rest of that line. A path outside the export, a symbolic link, a binary file, and `--to` below `--from` are `invalid-args`.

- **`stage-semgrep-rules`** stages the [standing ruleset](#standing-ruleset) into `--rules-dir` and reports `rulesDir`, `source`, `commit`, `rules` (a count), and `stagedAt`. A directory that is not empty is `invalid-args`, unless `--replace` is given and the directory contains a staged ruleset's `manifest.json`, in which case it is removed first. A failed fetch leaves the directory as it was.

- **`schema`** prints `{ kind, schema }`, the JSON Schema of a file that an agent or the reviewer writes: a `lens-report`, a `refutation`, `recommendations`, or `dispositions`.
- **`validate`** checks `--file` against the schema of `--kind` and reports `kind` and `file`, or `invalid-input`.
- **`coverage`** computes coverage over every [lens report](#agent-files): Each exported file that a lens can read as text and that is absent from every report's `filesRead` list is unread. Symbolic links, lockfiles (the files that osv-scanner reads), and binary files are outside coverage, in that order of precedence. It reports `purpose` (null when the record does not have one), `reports`, `readable`, `read`, `unread`, `complete`, `groups` (the unread files' directories, `.` for the root, each with a `count`), and `excluded` (a count per reason). The run record's `coverage` section keeps the file lists. It may run again after further lens batches, and each run replaces the section.
- **`merge`** joins the findings that report one flaw at one location into the items of `merged.json`. A finding's reference is `{report}/{id}`, where `{report}` is its report's file name without `.json`. Two findings overlap when they name the same file and their line ranges intersect, and every overlapping pair must be decided: Each `--join` or `--keep-apart` names one group as comma-separated references and decides every pair within it, and `--join` may also name findings that do not overlap. While a pair is undecided, `merge` reports `undecided-overlaps` with `groups`, each a connected group of undecided findings with their `reference`, `label`, `file`, lines, and `flaw`. A merged item takes the label of its first non-supplementary source, keeps every source's severity, and has the lowest of their confidences; items are numbered `M01`… by file, start line, and label, and untraced flows `U01`… by report. `merge` also marks each lead that a report dismisses as dismissed, joining the reasons of every report that dismisses it, and skips a result that already has a disposition other than `lead`. It reports `output`, `items`, `untraced`, `joined` (each joined item's `id` and `sources`), and `leads` (`dismissed` and `skipped` IDs). It checks everything before it writes, so a failed merge changes nothing. Running it a second time on the same run directory is `invalid-args`.
- **`refuter-input`** writes `refuter-input.json` and prints it as `items`: each merged item's `id`, `label`, `severities`, location, and `flaw`, and nothing else. A run record without a merge is `missing-merge`, and a second run is `invalid-args`.
- **`queue`** builds the stage 5 review queue, writes it to `queue.json` and, for the reviewer, `queue.md`, and records it in the run record's `queue` section. It reports `output`, `markdown`, `counts` (rows per type), `rows` (each row's `id` and `type`), and `recommended` (rows with a recommendation). The [rows](#queue-rows) follow the brief's human-review triggers. `--sensitive` names a file or directory of the export that handles authentication, sessions, authorization, cryptography, or secrets, from the map; each value becomes one row, and a value that covers no exported file, or one given twice, is `invalid-args`. In a rehearsal, each group of unread files that `coverage` reports needs an `--unread-reason`, keyed by the group's directory as `coverage` prints it (`.` for the root): A missing one is `missing-unread-reasons`, with `directories`, and one for a directory without unread files, or in a review, is `invalid-args`. When the run directory contains `recommendations.json`, each row shows its recommendation. A run record without a merge is `missing-merge`, one without coverage is `missing-coverage`, a review whose coverage is not complete is `incomplete-coverage`, and a run directory without `refutation.json` is `missing-refutation`; a refutation that does not cover each merged item exactly once is `invalid-input`. It checks everything before it writes. It may run again, with the same row IDs, until `report` has run; after that it is `invalid-args`.
- **`report`** reads `queue.json` and `dispositions.json`, and refuses with `undisposed-items`, listing the `rows`, while any queue row lacks a disposition. Otherwise it records each disposition in the run record's `report` section, with its reviewer, its resolved severity, and `acceptedRecommendation` (whether it matches the row's recommendation, or null without one), renders the [report](#report) to `report.md` in the run directory or to `--out`, and prints it as JSON: `output`, `commit`, `briefVersion`, `purpose`, `deliverable` (false in a rehearsal), `findings` (by label, each confirmed or changed finding with its severity, location, flaw, and each source's `attackPath` and `fix`), `matrix` (item IDs by `{likelihood}x{impact}`), `coverage`, and `others`. `ReportResult` in `src/assess-security/report.ts` defines the fields. It does not render an engagement's own deliverable format; a skill builds that from the JSON. A run record without a queue is `missing-queue`. It may run again, and each run replaces the section and the file.

`baseline`, `pii-scan`, `show`, `coverage`, and `queue` read the export, so they report `missing-export` when the run record does not have one. A run record that is not JSON or fails its schema is `invalid-run-record`. A results file that `dispose-lead`, `show`, or `merge` reads and that fails its schema is `invalid-results`. A file that an agent wrote and that is missing, is not JSON, or fails its schema is `invalid-input`, with the file and each failing field in the message.

## Scanners

| Scanner       | Applies when                                            | Run as                                                                                                    |
| ------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `gitleaks`    | always                                                  | a scan of the exported tree, then of the repository's history, with `--redact`                            |
| `hadolint`    | the export contains a Dockerfile                        | one lint per Dockerfile                                                                                   |
| `osv-scanner` | the export contains a lockfile                          | a download of each ecosystem's database into `--cache-dir`, then a scan in offline mode                   |
| `semgrep`     | `--semgrep-config` names a local rule file or directory | one scan with metrics and version checks off, and its configuration directory under the scratch directory |

Each scanner runs from `--tool`, then from `PATH`, then, with `--allow-fetch`, from the pinned image or release that `PINNED_SOURCES` in `src/assess-security/tools.ts` names: a container image run by digest with networking off and only the paths that the scan reads, read-only, and the scratch directory mounted, or `uvx` for semgrep. The tool record in `run.json` contains the version that ran, the route, and each command line. A scanner's stderr is never kept, because a tool may quote the scanned code in it, and its raw report stays in a scratch directory that the command deletes.

## Standing ruleset

A machine stages one semgrep ruleset for every review, at `~/.codeassembly/assess-security/semgrep-rules/` unless `--rules-dir` names another directory. `stage-semgrep-rules` fetches `semgrep-rules` at the commit that `SEMGREP_RULES_SOURCE` in `src/assess-security/tools.ts` pins, and writes each rule that has a `metadata.owasp` key into a file at the same relative path, which approximates the registry's OWASP Top 10 pack. It skips the `.github/`, `scripts/`, and `stats/` directories, the `apex/` directory, whose rules need the Pro engine, and the test fixtures, whose names contain `.test.` or `.fixed.`, and writes `manifest.json` last. Pass the directory to `baseline --semgrep-config`, which removes the directory's dotted path from the rule IDs that semgrep reports. Raising the pin and running `stage-semgrep-rules --replace` restages it.

## Saved files

`run.json` follows `RunRecordSchema` in `src/assess-security/schemas.ts`, and each `baseline/{tool}.json` follows `ResultsFileSchema`. A result records its `id` (`{tool}-{nn}`), `rule`, location, `commit`, `reference`, `severity`, `detail`, and `disposition` (`lead`, `out-of-scope`, or `dismissed`, with a `reason`), and nothing that the scanner matched. A history hit outside the scope, or in an excluded file, is `out-of-scope`. The run record also contains the `purpose`, and the `coverage`, `merge`, `refuterInput`, `queue`, and `report` sections, which the same schema defines. `merged.json` follows `MergedFileSchema`, and `queue.json` follows `QueueFileSchema`.

### Agent files

The review's agents write these files into the run directory, and the commands validate each one when they read it. `src/assess-security/input-schemas.ts` defines their fields, and `schema` prints them.

| File                   | Written by                           | Schema kind       |
| ---------------------- | ------------------------------------ | ----------------- |
| `lenses/{report}.json` | a lens agent, one per lens and batch | `lens-report`     |
| `refutation.json`      | the refuter                          | `refutation`      |
| `recommendations.json` | the run, optionally, before `queue`  | `recommendations` |
| `dispositions.json`    | the reviewer, before `report`        | `dispositions`    |

A finding states its likelihood and impact, each 1 to 3, and the helper derives its severity from the brief's scale.

A lens report's untraced flow states `closableByRead`, whether a read of files that the agent did not read would let the trace continue, and `merge` carries it into `merged.json`. A recommendation and a disposition each name a queue row by its ID, with a `disposition` and a `reason`; `changed` adds the new `likelihood`, `impact`, and `condition`. The dispositions name a `reviewer`, which an entry may override.

### Queue rows

| Row type         | ID                                       | Contents                                                                                                       |
| ---------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `finding`        | the merged item's, `M01`…                | every merged item, with each lens severity, its confidence, and the refuter's verdict, severity, and argument  |
| `dismissed-lead` | the saved result's, such as `semgrep-03` | every saved scanner result whose disposition is `dismissed`, with its tool, rule, location, and reason         |
| `untraced-flow`  | the flow's, `U01`…                       | every untraced flow, with where it stopped, the items that depend on it, and `closableByRead`                  |
| `sensitive-code` | `C01`…, in `--sensitive` order           | each `--sensitive` path, with its exported files, the items located there, and the lens reports that read them |
| `coverage`       | `G01`…, in coverage order                | in a rehearsal, each group of unread files, with its count and its `--unread-reason`                           |

A severity renders as `{severity} (L{likelihood}×I{impact})`, followed by its condition after a comma. Each row takes one disposition:

- `confirmed`: A finding is final at its lens severity, which requires the item to have exactly one; a dismissed lead stays dismissed; an untraced flow stays untraced; the sensitive code was reviewed; the unread files are accepted.
- `changed`: A finding is final at the disposition's severity. It applies to a finding row only.
- `rejected`: A finding is not final; a dismissed lead is reinstated; an untraced flow needs a trace; the sensitive code needs a review; the unread files need reading.

Only the lens severities decide a finding's severity: The refuter's severity is advice shown in the queue.

### Report

`report.md` follows the brief's stage 6 headings: a header paragraph that names the commit, the brief version, and the purpose, and marks a rehearsal's report as not deliverable; "Findings, by label", one table per lens label (the label of the source that gave the merged item its label), the supplementary lens last; "Risk matrix", the brief's grid with each confirmed or changed finding's ID in the cell of its likelihood and impact; "Coverage", the counts and, in a rehearsal, each group's disposition; and "Other queue items, as disposed", every other row, rejected findings included.
