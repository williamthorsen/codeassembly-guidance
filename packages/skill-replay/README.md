<!-- readme-type: cli -->

# skill-replay

Runs a skill of the library headless against stubbed trackers, and reports how often each scenario's assertions hold, so that a change to a skill can be compared with `main` before it merges.

```bash
pnpm install
pnpm run replay run --ref main --scenarios packages/skill-replay/scenarios/create-ticket
```

A run costs model usage and gives a different answer from trial to trial, so `nmr check` and `nmr ci` never run it; they run the package's tests, none of which calls a model. Each trial uses the agent CLI's existing login, and the harness does not read, store, or ask for any credential.

## What a run does

1. Exports the library at `--ref` with `git archive`, and deploys it into a scratch `HOME` with the declaration that `codeassembly init --global` writes, plus the base collections that `deploy()` in `src/core/deploy.ts` declares, the scenario set's own skill, and any collections that the set names. This is the reference environment: The ticket that introduced the harness ([#457](https://github.com/williamthorsen/codeassembly-guidance/issues/457)) states why its `## Context` chose it.
2. For each trial, restores that `HOME`, creates the scenario's repository, and runs the prompt through the adapter. The agent's shell commands run in a trial shell whose `PATH` holds the stubs, then an allowlist of real programs, and whose environment is cleared to a short allowlist. The agent itself runs in the caller's environment without the terminal integrations that `TERMINAL_INTEGRATIONS` in `src/core/agent-env.ts` lists, so a run started from such a terminal runs the real agent binary without the terminal's hooks.
3. Scores the trial's call log, the artifacts under the trial `HOME`'s `ai-artifacts/`, and the agent's final message against the scenario's assertions. A trial also fails when the run did not complete, when a stub received a call that none of its rules matches, or when a command ran a program that is neither stubbed nor allowlisted.

The report goes to stdout, as text or with `--json`; progress goes to stderr. Each trial's raw output, such as the harness's event stream, the call log, and every command that the trial shell received, is in the `--output` directory, under `trials/<scenario>/<trial>/`.

## Scoping a run

Every trial runs a real agent, and its cost counts against whatever account the harness's login uses. Run the smallest set that answers the question about the change:

1. Check what costs nothing first: the deployed skill's rendered text, and the package's tests. Do not replay what they already assert.
2. Run only the scenarios whose path the change can affect, each named with `--scenario`, and pass `--trials 1` while iterating.
3. Run every scenario at its full trial count only when the change can affect every path, such as a rewrite of the steps that all scenarios share.

State the scenarios, the trial count, and the expected cost when asking for a run.

## Recording and comparing a baseline

A full run of a set, as below, is the comparison for a change that can affect every scenario. A scoped run compares the same way: `compare` reports a fall only for a scenario in both reports, and lists each scenario that the branch's report lacks as `only in` the baseline's ref.

```bash
# Record the baseline on main.
pnpm run replay run --ref main --scenarios packages/skill-replay/scenarios/create-ticket --json \
  > packages/skill-replay/baselines/create-ticket.json

# Run a branch, then compare it with the baseline; compare exits 1 when any scenario's rate fell.
pnpm run replay run --ref HEAD --scenarios packages/skill-replay/scenarios/create-ticket --json > /tmp/branch.json
pnpm run replay compare packages/skill-replay/baselines/create-ticket.json /tmp/branch.json
```

`compare` reports any fall, with both rates, and refuses reports whose models differ unless `--force` is passed. `--scenario <name>` runs one scenario, and `--trials <n>` overrides each scenario's trial count. `skill-replay run --help` lists every option.

## Adding a scenario

A scenario set is a directory: `_base/set.yaml` names the skill and the set's defaults, the other files under `_base/` are the files of every scenario's repository, and each `*.yaml` beside `_base/` is one scenario. `src/core/scenario.ts` defines every field, and the parser rejects an unknown key.

```yaml
name: labels # Unique within the set; the report's key.
prompt: | # The whole conversation: the slash command, then the request.
  /create-ticket --label docs
  Add a widget export to the CLI.
repo:
  branch: add-widget-export # Default; `main` for a run on the default branch.
  origin: https://github.com/example-org/example-repo.git # `null` for a repository without a remote.
  files: { README.md: '# Demo' } # Overrides a `_base/` file at the same path.
stubs:
  gh: # Rules in order; the first whose `args` prefix matches answers.
    - args: [issue, create]
      stdout: https://github.com/example-org/example-repo/issues/12
      once: true # Used up after one match, so a later call falls to the next rule.
assertions:
  - called: { program: gh, args: [issue, create], flagValue: { --label: docs } }
  - bodyFile: { program: gh, args: [issue, create], contains: ['## Problem'] }
  - output: { line: 'issues/12' }
```

An argument matcher is a string or `{ regex: ... }`. The assertion kinds are `called` (with `times`, `hasFlag`, `lacksFlag`, and `flagValue`), `notCalled`, `order` (`before` and `after`), `bodyFile` (a captured file of a flag in `DEFAULT_CAPTURE_FLAGS` in `src/core/scenario.ts`, or of the scenario's `captureFlags`), `artifact` (a glob under `~/ai-artifacts`), and `output` (a line of the final message, or its absence with `present: false`). Assert what the skill's `SKILL.md` requires of the case, and nothing that it leaves to the agent's judgment, such as wording.

Every trial stubs the programs that `ALWAYS_STUBBED` in `src/core/scenario.ts` lists. A program that the skill legitimately runs, other than those, belongs in the allowlist (`DEFAULT_ALLOWLIST` in `src/core/install-stubs.ts`, or the set's `allow`), never in a stub. A first run of a new scenario reports each call that it lacks a rule for as `unmatched` or `missing`; add the rule and run it again.

## Adding an adapter

An adapter is the only part that knows a harness: `HarnessAdapter` in `src/adapters/adapter.ts` states its contract, and `src/adapters/registry.ts` lists the adapters that `--adapter` selects. The scenarios, the stubs, the assertions, and the report stay as they are.

- `codeassemblyHarness` names the harness to `codeassembly sync --global --harness`.
- `prepare` makes the deployed skills, subagents, and global guidance under the trial `HOME` the only guidance that the run loads, without changing where the harness reads its own login.
- `run` runs the prompt headless in the scenario's repository, sends every shell command through the trial shell as that shell's one argument, stops the run past the turn limit or the timeout, and reports how it ended, with the model and the cost when the harness reports them.

The Claude Code adapter loads the guidance as project content under `--setting-sources project` and routes commands through `CLAUDE_CODE_SHELL_PREFIX`; it was verified on Claude Code 2.1.352.

## What the eval does not cover

- Jira's connected-tool paths, which would need a stub MCP server.
- Harnesses without an adapter.
- A skill's behavior beside skills other than the reference environment's.
- Claude Code's file tools (Read, Write, and Edit), which do not pass through the trial shell: A path that the skill names with `~` resolves to the real home there.
- A record of every missing program: The trial records a program that is neither stubbed nor allowlisted only when a bash 4 or later looks it up. A lookup by any other program, such as a library helper's `node` process, `xargs`, `env`, `sh`, or a script whose shebang names macOS's `/bin/bash` 3.2, fails without a record. The program is still unreachable, but the trial fails only when an assertion or the skill's output reflects the failure.
- The user's own shell setup: Claude Code sources a snapshot of the user's shell before each command, so the snapshot's functions and aliases reach the trial. The trial shell keeps its `PATH` read-only, so the stubs stay first.
- Managed settings that the machine applies to every session.
- Any judgment of a ticket's wording.
