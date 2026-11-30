---
slug: command-output-conventions
description: Which form of a command's output an agent reads, which is the structured form when the tool offers one, and what it prints from that output, which is the fact that the step needs, decided before the command runs.
delivery: ambient
version: '2'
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
