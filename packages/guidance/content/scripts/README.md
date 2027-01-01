<!-- readme-type: content -->

# Helper scripts

Shared helpers installed into every platform target. The install pipeline copies (or symlinks) each `.sh` and `.mjs` file in this directory into `~/<platform_home>/scripts/` (e.g., `~/.claude/scripts/`, `~/.codex/scripts/`).

This directory contains two kinds of helper, distinguished by who invokes them:

- **Agent-invoked.** Helpers run by a skill or subagent, via the `{harness_home_dir}/scripts/` prefix documented below.
- **Harness-invoked.** Helpers wired into a harness's own configuration, without an agent in the loop.

The extension says how a helper is written, not who runs it: A `.sh` is a shell script kept in this directory, while a `.mjs` is a bundled TypeScript helper whose source is in `src/`. The bundles are tracked build output, generated here by `codeassembly bundle-helpers` from the `helpers:` list in `codeassembly-content.yaml`, so a source edit is committed together with its rebuilt bundle. Either kind serves either invoker.

A helper that reads or runs a support file by a path that it builds, such as `resolve-frontmatter.sh` running the deployed `derive-session-context` helper, needs that file declared under `support:` in `codeassembly-content.yaml`; [Support files](../guidance/rulebooks/codeassembly-content-specification.md#support-files) in the content specification states the rule.

Files of any other extension (such as this README) are not installed.

## Invocation convention

Agent-facing content must invoke these scripts using the `{harness_home_dir}/scripts/` template prefix:

```
Run `{harness_home_dir}/scripts/resolve-frontmatter.sh --skill my-skill --interactive false` via Bash.
```

At install time, `{harness_home_dir}` expands to `~/.claude`, `~/.codex`, `~/.opencode`, or the equivalent per target platform, producing an explicit absolute path that the agent can execute.

Bare invocations (e.g., `` Run `resolve-frontmatter.sh ...` ``) do not resolve at runtime: The install directory is not on `$PATH`, and only `feedback-memories.sh` is symlinked into `/usr/local/bin`. An agent that encounters a bare invocation typically guesses a path and fails before succeeding, wasting tool calls.

Prose mentions of script names that are not invocations (e.g., ``"the `describe-change.mjs` script renders titles"``) do not need the prefix. `validate` recognizes an invocation by what surrounds the name: a flag, line continuation, quoted argument, shell variable, or shell operator after it, or an interpreter word (`bash`, `node`, `sh`, `source`, `zsh`) directly before it. Write a bundle's invocation as `node <path> <subcommand>`, which the interpreter word marks.

## Scripts

- `assessment-runs.mjs`: Records an assessment run as a new file in the store that `assessment_records.store` names, then commits and pushes that file alone. Invoke it as `node {harness_home_dir}/scripts/assessment-runs.mjs record <flags>`; [assessment-runs.md](../skills/_data/assessment-runs.md) states the store, the git rules, the flags, and the results.
- `check-branch-currency.mjs`: Fetches the remote's default branch and reports, as JSON, how far the checked-out branch is behind and ahead of it, whether its tree is clean, whether its upstream contains any of its own commits, and which commits the default branch gained, each marked by whether it touches the given paths. Invoke it as `node {harness_home_dir}/scripts/check-branch-currency.mjs --base <remote>/<branch> [--path <path>]...`; [branch-currency.md](../skills/_data/branch-currency.md) states how a skill acts on the result.
- `check-prose.mjs`: Runs every `revise-prose` detector over one Markdown file at any path, without reading or writing the sweep record, and prints one line per candidate, or one JSON document `{ file, rules, candidates }` under `--json`. It exits 0 without candidates, 1 with candidates, and 2 on a usage error or an unreadable file. Invoke it as `node {harness_home_dir}/scripts/check-prose.mjs --file <path> [--json]`; `summarize-change` runs it over a change summary's prose.
- `check-public-references.mjs`: Refuses a title or body bound for a public GitHub repository when it references a repository that GitHub does not report as public, and refuses a missing or empty body file. It prints the result as JSON on stdout and one line per refused reference on stderr. Invoke it as `node {harness_home_dir}/scripts/check-public-references.mjs [--repo <owner>/<name>] [--title <text>] [--body-file <path>]...`; `--help` states which references it counts, and its exit codes are 0 on a pass, 1 on a refusal or an unreadable target, and 2 on a usage error.
- `describe-change.mjs`: Renders titles for commits, tickets, PRs, and merges from declarative templates, the `{breaking}` marker included, reads a rendered title back into its parts, consolidates a commit range's entries into a consolidated record, applies overrides to a record, renders the fenced `change-record` block that ends a pull-request body and the `## Details` body of a change summary, and resolves what a pull request merges as from that block and the pull request's commits. Invoke it as `node {harness_home_dir}/scripts/describe-change.mjs <subcommand>`, where [title-templates.md](../skills/_data/title-templates.md#invoking-the-bundle) names the subcommand for each; the bundle does not have a shebang.
- `manage-jira-ticket.mjs`: Reaches Jira through `twg`, passing each call the site of `ticket.base_url`. Checks that TWG's token reaches a ticket's site and names the step that fixes it otherwise, such as `twg login --site {site}` or `twg setup` (`check-site`), resolves the project key and issue type for a Jira work item from the repository's `.agents/preferences.yaml`, taking `integrations.jira.umbrella_issue_type` for an umbrella under `--umbrella` and `integrations.jira.subtask_issue_type` for a child of a level-0 parent under `--parent-level` (`resolve-target`, and `create` likewise, from its parent's level), converts a Markdown body to ADF with task lists as native task items (`convert-body`), creates a work item exactly once with that ADF as its description, checking its parent first (`create`), replaces a work item's description the same way (`update`), posts a Markdown body as a comment, with its task lists flattened, unless a comment already opens with the body's first line, and prints the id of the comment made or found (`comment`), records a work item's repo in `thor-jira`'s ledger through `thor-jira repo set` without naming a repo, so that `thor-jira` resolves the working directory's repo by the rule that `thor-jira repo set --help` states in [atlassian-tools](https://github.com/williamthorsen/workshop/tree/main/packages/atlassian-tools#readme), reports the name that `thor-jira` recorded, and reports a skip when `thor-jira` is not installed (`record-repo`), and closes a work item (`close`): It posts a body as `comment` does, then transitions the item to the repository's `integrations.jira.done_status` unless its status category is done. `done-status` prints that status without calling `twg`. `create`, `update`, `comment`, and `close` refuse before any other `twg` call, printing a `fallback`, when `ticket.base_url` is set, in the repository's preferences or the global file, and the token does not reach its site or `twg` cannot report the sites that it reaches; a write that fails after the check exits non-zero without a `fallback`. Invoke it as `node {harness_home_dir}/scripts/manage-jira-ticket.mjs <subcommand>`.
- `resolve-review-run.mjs`: Finds a ticket's active review run (its newest `interactive` run directory), opens it for a new review by creating one when none exists, or finds the newest reviewer or overseer review in it. Invoke it as `node {harness_home_dir}/scripts/resolve-review-run.mjs active|open|latest`.
- `resolve-frontmatter.sh`: Emits canonical artifact frontmatter (YAML or JSON) with provenance, ticket, branch, commit, and PR fields, plus scalar and list extension keys.
- `select-lede-exemplars.mjs`: Selects author-approved ledes of a given work type from the lede-decision corpus, optionally floored at a quality rating. `--breaking` marks the request as one for a breaking change, as a `!` on `--type` does: An unmarked request never selects a breaking record, and a marked one prefers breaking records within each widening step. `--with-pair` reports each record's agent lede, merged lede, and author comment alongside the approved text.
- `validate-preferences.mjs`: Validates `preferences.yaml` files against the schema bundled with this release, defaulting to `.agents/preferences.yaml` under the working directory. It prints one line per finding, or one JSON object per file under `--json`, and exits 1 when any file is invalid. Invoke it as `node {harness_home_dir}/scripts/validate-preferences.mjs [--json] [--strict] [file...]`; [Validation](../skills/_data/preferences.md#validation) states its rules.

## Drift detection

`codeassembly validate` walks every `.md` file under `skills/` and `subagents/` and reports each executable invocation of a known helper script that lacks the `{harness_home_dir}/scripts/` prefix. Every file directly in this directory other than Markdown is a known script, so a new script is covered once it is added here.
