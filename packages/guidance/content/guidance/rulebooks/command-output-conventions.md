---
slug: command-output-conventions
description: Which form of a command's output an agent reads, which is the structured form when the tool offers one, and what it prints from that output, which is the fact that the step needs, decided before the command runs, and how an agent bounds and checks its own wait on a long-running operation.
delivery: ambient
version: '4'
---

# Command output conventions

## Reading structured output

When the agent reads another tool's output, in a script that it writes or to make a decision, it reads the tool's structured form, such as `--json`, `--format json`, or `--porcelain`, when the tool offers one, and parses text only when the tool does not. A text parse breaks when the wording or the layout changes, and it re-derives types that the tool already had.

- Confirm that the structured form exists from the tool's help or from a read-only probe of its actual output, not from the flag being accepted: A subcommand may accept `--json` and still print bare text, such as a config `get` that prints `1440` either way.
- Decide per subcommand. When the probe shows text, read the same values from a sibling subcommand that returns them in structured form, when one exists, and parse the text otherwise.

## Printing output into the conversation

Output that a command prints into the conversation stays in the context window for the rest of the session. Before running a command whose output is large or repeats across iterations, name the fact that the step needs from it, and print only that fact.

- Filter, count, or diff inside the command, rather than printing everything and reading it.
- When an evaluation repeats across iterations, such as scoring each reply against an answer key, write a small scorer once and print one line per case: the verdict, what is missing, and what is extra.
- Open detail only for a failing case, and only the part that explains the failure.

## Waiting on a long-running operation

The harness reports the end of a background command, a browser-automation script, a build, or a dev server through a completion notification. An operation that stalls never ends, so the harness never sends one, and an agent that only waits for it keeps waiting until the developer checks in. The agent bounds every such wait itself.

- Give every long-running command a deadline and a verdict: a timeout flag, or a watchdog that exits and names the last step that completed. A script that holds a connection open on purpose, such as one that keeps a shared browser running, exits explicitly after its last check.
- Make progress visible while the command runs: Write its output straight to a file, never through `tail`, `head`, or another stage that prints only at exit. An empty file behind such a stage looks the same as a hang.
- For work that the harness tracks, such as a subagent or a background command, rely on its completion notification rather than schedule a wake-up. Bound the work itself, so that a hang also ends in a notification: Run it with a timeout, such as a background `timeout 1800 gh pr checks <pr> --watch`, or under a monitor or a background until-loop whose condition covers success, failure, and absence of progress, such as Claude Code's `run_in_background` and `Monitor`. A wake-up on such work costs a turn, and with it a read of the session's whole context, and reports nothing that the notification would not. When the work cannot be bounded, as with a subagent, a fallback wake-up is acceptable only at a long delay, of 1200 seconds or more.
- For work that the harness cannot track, which is external state that no local command watches, schedule a wake-up when the harness offers one, such as Claude Code's `ScheduleWakeup`, at a delay matched to how fast that state changes, rather than rely on the developer to check in.
- When a check finds no progress, stop the operation and find where it stalled, rather than wait longer.
- Before rerunning a check against a dev server, confirm that the server serves the current code, such as from its rebuild log or a marker in its response: A file watcher can miss an edit, and the check then tests stale code.
