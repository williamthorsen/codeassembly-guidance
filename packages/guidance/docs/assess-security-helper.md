# Security-review helper

`src/assess-security/` contains the helper that runs the mechanical steps of the security-review brief (`content/skills/_data/security-review/brief.md`, version 2), bundled to `content/skills/assess-security/assess-security.mjs`. It exports the reviewed tree, runs the scanners, scans for personal data, shows source with its literals masked, and records each step in a run record. It does not write anything remote, and nothing that it prints or saves contains a secret's value, an item of personal data, or a commit author's name or email.

## Commands

Every command prints one JSON result to stdout. A result has `ok: true` and the command's fields, or `ok: false` with an `error` code and a `message`, in which case the command exits 1. A value-bearing flag accepts both `--flag value` and `--flag=value`; `--scope`, `--exclude`, `--tool`, and `--class` may be repeated, and every other flag may be given once. A relative path resolves against the working directory.

```bash
assess-security.mjs clock --run-dir <dir> --stage <0-6> --event start|end
assess-security.mjs export --run-dir <dir> --root <repo> --commit <ref> --out <dir> --scope <path>... [--exclude <glob>]...
assess-security.mjs baseline --run-dir <dir> [--cache-dir <dir>] [--semgrep-config <file>] [--allow-fetch] \
  [--tool <name>=<path>]...
assess-security.mjs pii-scan --run-dir <dir> [--class <class>]...
assess-security.mjs dispose-lead --run-dir <dir> --id <id> --reason <text>
assess-security.mjs show --run-dir <dir> --file <path> [--from <line>] [--to <line>]
```

- **`clock`** records the start or end time of a brief stage and reports `stage`, `event`, and `time`. A second start, an end without a start, and a second end are `invalid-args`.
- **`export`** writes the tree of `--commit`, limited to the `--scope` paths and without the files that an `--exclude` glob matches, to `--out`, which must be empty or absent and outside the run directory. It reports `commit` (the full hash), `out`, and `files` (a count). A scope path must be relative and stay inside the repository. A commit that does not resolve is `git-failed`. Running `export` a second time on the same run directory is `invalid-args`.
- **`baseline`** runs each [scanner](#scanners) over the exported tree, saves its results to `baseline/{tool}.json` in the run directory, and reports each scanner's `name`, `status` (`ran`, `not-run`, or `failed`), `reason`, and `results` (a count). A scanner that does not apply, cannot be found, or fails is recorded with its reason, and the others still run. Without `--allow-fetch`, a scanner that is not on `PATH` and not named by `--tool` is not run, and nothing is fetched. `--tool` names a scanner's executable. `--cache-dir` holds the dependency scanner's offline databases, `assess-security/osv-db` under the temporary directory by default. Running `baseline` a second time on the same run directory is `invalid-args`.
- **`pii-scan`** scans each exported text file for personal data and saves one result per class per line to `baseline/personal-data.json`. It reports `results`, `counts` by class, and `output`. The classes are `email`, `phone`, `payment-card` (Luhn-checked), and `ip-address` (public IPv4 and IPv6 only); `--class` limits the scan to the classes named, all by default. Binary files, files over 1 MiB, and symbolic links are skipped and counted in the run record. Running it a second time on the same run directory is `invalid-args`.
- **`dispose-lead`** marks the saved result `--id` as dismissed with `--reason`, and reports `id`, `tool`, and `disposition`. An unknown ID and an empty reason are `invalid-args`.
- **`show`** prints lines of one exported file as `{ file, totalLines, lines: [{ number, text }] }`, 200 lines from `--from` by default, clamped to the end of the file. When the run record contains gitleaks results, each line that a tree result names is masked whole as `«flagged:{length}»`, whether or not the result was dismissed. On the other lines, the content of each string literal is masked as `«str:{length}»`. Outside a literal, `show` masks the unquoted value assigned to a key whose name suggests a secret, such as `password`, `GITHUB_TOKEN`, or a name with a `key` or `pw` segment, as `«value:{length}»`; a URL's credentials and the `user:password` argument of a `-u` or `--user` option as `«userinfo»`; each run of 20 or more token characters that contains letters and digits, at least four digits when the letters are of one case, or 32 or more hexadecimal digits, as `«token:{length}»`; each email as `«email@{domain}»`; and each run of seven or more digits, separators allowed, as `«digits:{count}»`. A template or triple-quoted literal is tracked across lines from the start of the file; a single or double quote masks at most to the end of its line, so an apostrophe in a comment masks the rest of that line. A path outside the export, a symbolic link, a binary file, and `--to` below `--from` are `invalid-args`.

`baseline`, `pii-scan`, and `show` read the export, so they report `missing-export` when the run record does not have one. A run record that is not JSON or fails its schema is `invalid-run-record`. A results file that `dispose-lead` or `show` reads and that fails its schema is `invalid-results`.

## Scanners

| Scanner       | Applies when                               | Run as                                                                                                    |
| ------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `gitleaks`    | always                                     | a scan of the exported tree, then of the repository's history, with `--redact`                            |
| `hadolint`    | the export contains a Dockerfile           | one lint per Dockerfile                                                                                   |
| `osv-scanner` | the export contains a lockfile             | a download of each ecosystem's database into `--cache-dir`, then a scan in offline mode                   |
| `semgrep`     | `--semgrep-config` names a local rule file | one scan with metrics and version checks off, and its configuration directory under the scratch directory |

Each scanner runs from `--tool`, then from `PATH`, then, with `--allow-fetch`, from the pinned image or release that `PINNED_SOURCES` in `src/assess-security/tools.ts` names: a container image run by digest with networking off and only the paths that the scan reads, read-only, and the scratch directory mounted, or `uvx` for semgrep. The tool record in `run.json` contains the version that ran, the route, and each command line. A scanner's stderr is never kept, because a tool may quote the scanned code in it, and its raw report stays in a scratch directory that the command deletes.

## Saved files

`run.json` follows `RunRecordSchema` in `src/assess-security/schemas.ts`, and each `baseline/{tool}.json` follows `ResultsFileSchema`. A result records its `id` (`{tool}-{nn}`), `rule`, location, `commit`, `reference`, `severity`, `detail`, and `disposition` (`lead`, `out-of-scope`, or `dismissed`, with a `reason`), and nothing that the scanner matched. A history hit outside the scope, or in an excluded file, is `out-of-scope`. The run record keeps any section that a later command adds, so the helper's data-side commands extend the same file.
