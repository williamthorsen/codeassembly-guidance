The body follows **newspaper style**, from most to least essential, in these sections:

- `## What`: The lede, which summarizes in prose what the change does. Required.
- `## Why`: The purpose that the change serves in this repository, in 1-3 sentences: the consequence that it produces or removes, for users, the codebase, or future work, not its mechanism, how the need arose, or how the work is staged across pull requests. Required.
- `## Notes for reviewers`: What a reviewer needs that the other sections do not state. Present only when a fact passes the reader test.
- `## Details`: Every outcome that the change contains.
- `## How to test`: How a reviewer exercises the change by hand. Present only when the change alters a surface that a person sees or operates: a page, a UI component, or a command's output.

`## What` does not contain any of the `## Details` bullets: The two sections cover the change at different lengths rather than repeating one list.

**The reader test.** The reader of a pull-request description is a reviewer who hasn't read the ticket. Each line of `## Why`, `## Notes for reviewers`, and `## How to test` must change what the reviewer checks or decides. A line fails the test when it states what the diff already shows, the author's own follow-ups or checklists, a step for the author rather than for a reviewer (such as the merge order), ownership or approval routing that tooling already reports, or the history of how the approach was chosen.

**Notes for reviewers.** Write the section only when a fact passes the test and the other sections do not state it; otherwise omit the section, heading included. Draw the facts from the diff, the commit bodies, and the ticket, and write each as a bullet. Such a fact explains, for example, why a consumer that the reviewer would expect to be affected is not, how the change was tested beyond what CI runs, what must happen for the change to take effect, such as a deploy or a sync, or why a test runs at an expensive tier. Add a divergence from the ticket's proposal only when it changes what a reviewer checks, and state it as the current fact rather than as a departure from the ticket.

**How to test.** Write the section only when the diff changes a surface that a person sees or operates; otherwise omit it, heading included. Compose it from the diff and the ticket as numbered steps, each stating where to go (the route, the page, or the command, and how to start the app when the repository does not make that obvious), what to do there, and what the reviewer should observe. Cover only what CI does not assert: Never list automated checks, such as formatting, linting, typechecking, or tests.
