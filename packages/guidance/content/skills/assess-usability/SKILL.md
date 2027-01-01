---
name: assess-usability
description: Assess a product's usability through three to five lenses, one subagent per lens walking its use cases in a browser or a shell, and merge their reports into a usability report file, rendered as a ranked findings page, that a triage pass can dispose of. Use when asked to evaluate a site's, an app's, or a CLI's usability, or to find the bugs, flaws, and obvious gaps that a user would meet.
user-invocable: true
publishes-branch: false
supported-harnesses: [claude]
---

# Assess usability

Find where a product would lead its users to conclude that it is broken or unfinished. Each lens is a {subagent:usability-assessor} that walks its use cases in a browser or, for a command-line product, in a shell, without seeing any other lens's report. You prepare the targets, write the brief that every lens reads, dispatch the lenses one at a time, and merge their reports into the run's output, the report file `{ticket_dir}/usability/report.json`. A bundled helper writes the report file's skeleton, validates it, and renders it as pages; you write the report's data and never a page's markup or styles.

When the findings leave nothing to triage, or the ticket is not on a [triage platform](../_data/spike-conventions.md#triage-platforms), the skill's remote writes, beside the record of the run that it pushes to the store of assessment runs, are the [closing post](../_data/spike-conventions.md#closing-post) on the ticket and the ticket's close, both made on one consent from the developer; otherwise the triage round makes both. It does not create a ticket or edit any other issue. The findings artifact, which names the report file, is the input of `triage-spike-findings`, which decides what becomes a ticket.

## Inputs

- **The medium**: `browser` (default) or `cli`, as the developer names it.
- **The targets**: under `browser`, the URLs or local stacks to assess; under `cli`, the package whose binary is assessed.
- **The roles**: the kinds of user that the product serves, such as a signed-out visitor, a member, and an administrator. When the developer does not name them, derive them under `browser` from the repository's routes and its auth model, and under `cli` from the CLI's commands and documented workflows. Under `cli`, ask at the checkpoint for a routine-use role, such as the user who runs one command daily, which the command list does not show.
- **The reported devices**, optional, under `browser`: each device and browser on which the developer's request reports a problem, such as Safari on an iPhone. Read them from the request; do not ask for them.
- **The developer's screen**, optional, under `browser`: the width and height, in CSS pixels, of the screen on which the developer uses the product. Read it from the request; do not ask for it.
- **The ticket**, optional. Without one in session, `{skill:save-artifact}` saves the artifacts under the ticket ID that it generates. A ticket that schedules this skill takes the form that [assessment tickets](../_data/spike-conventions.md#assessment-tickets) states: Its unit is the targets, and its scope notes are `Medium`, `Roles`, `Reported devices`, `Developer's screen`, and the brief's `Exclusions`.

Read the declared stage of the project under assessment from `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs`. When `project_sensitivity` is `personal` or `confidential`, every lens uses seeded or test data only, and no target that holds real users' data is used for anything but reading public pages.

## Process

### 1. Prepare the targets

Resolve the ticket directory per {skill:save-artifact}, and create `{ticket_dir}/usability/`. Then prepare the targets for the medium.

Under `browser`:

- **The browser.** The lenses share one browser that the Playwright MCP server drives, so they run one after another. Confirm that the browser responds before anything else; when it does not, ask the developer for one and stop.
- **The local stack.** When a target is local, confirm that it runs, and start it by the repository's own scripts when it does not. Use a development build that connects only to the local stack, never a script that connects to a hosted service.
- **Sign-in state.** For each hosted target, find out whether the browser profile is signed in on it. A lens opens its own browser context for a signed-out view; nothing signs the profile out.

Under `cli`:

- **The build.** Build the package by the repository's own build script, never a shim that runs source, as a dev server is excluded under `browser`.
- **The invocation.** Choose how a lens runs the binary: the built binary by absolute path by default, or the packed package installed into each fixture when the product's documentation describes installation as how it is used.
- **The readiness check.** Create a scratch fixture as step 2 describes, and confirm that `<bin> --version` exits 0 from it. When the build or the check fails, report the failure to the developer and stop.
- **Network and credential state.** For each host that the product reaches, find out whether this machine can reach it and whether a credential is present. A lens never uses the developer's credentials; a host that it cannot reach is recorded as `not exercised`.

### 2. Write the brief

Compose the brief with these sections. Each names its `browser` form, then its `cli` form when the two differ.

1. **Product.** What the product is and whom it serves, in two or three sentences.
2. **Targets.** One row per target: its URL, its write rule, its sign-in state, and the method by which a lens grants itself a role or an approval there. A target is read-only unless it is on `localhost` or the developer names it as disposable, per {rulebook:shared-data-conventions}. Writes go to a writable target, with `@example.com` accounts that the lens creates. Under `cli`, one row per target: the binary and its invocation, its write rule, its network and credential state, and what a lens may install. The checkout and every remote source are read-only; each lens's fixture is writable, and its git author is the only identity.
3. **Lenses.** Three to five: one per role, then the lenses that the medium adds. Give each a unique ID prefix (two roles can share an initial), its targets, and its minimum use cases, each with its route. Under `browser`, give each role lens a viewport: the developer's screen when the developer names one, and 1440×900 otherwise. One to three role lenses are followed by a layout-and-typography lens and a styling-and-access lens, which runs last, so that each can reach every screen that the role lenses found:
   - **Layout and typography** covers layout (alignment, grouping, and spacing) and typography (weights, sizes, and whether their differences make the hierarchy readable), against {rulebook:visual-design-conventions} and the size floors in {rulebook:accessibility-conventions}, at a 1440×900, a 2560×1440, a 3440×1440, a 768×1024, and a 390×844 viewport in light mode, and at the developer's screen when the developer names one. Its use cases are the routes of the role lenses' core flows. It also runs a wide-screen check at each viewport wider than 1440px. The expected behaviour is the width rule in {rulebook:visual-design-conventions}: A surface that a person scans and operates fills the available width, and only running text keeps a line-length cap. On every route of its use cases, it measures the width of the main content region against the viewport's width, and the document's `scrollHeight` against its `clientHeight`, and reports a surface that is scanned and operated, capped well short of the viewport's width while the document scrolls vertically. It also checks scroll stability under touch emulation at 390×844. The expected behaviour: The page stays fixed from left to right during a vertical finger scroll, except inside a region that scrolls horizontally on purpose. On every route of its use cases, it measures `scrollWidth` against `clientWidth` on the document and finds the elements that extend past the viewport's right edge. On each route that the brief names as showing a table view or another wide region, it also measures `scrollWidth` against `clientWidth` on each scroll container, `overflow-x`, `overscroll-behavior`, and `touch-action` on the document and on each scroll container, the viewport meta tag, and the horizontal scroll offset of the page and of each table view after a vertical swipe.
   - **Styling and access** covers light and dark mode, a 1440×900 and a 390×844 viewport, and keyboard-only use of the other lenses' core flows, against the floors in {rulebook:accessibility-conventions} and {rulebook:visual-design-conventions}.

   With four role lenses, the brief does not list a layout-and-typography lens, and the styling-and-access lens takes on its coverage: the 2560×1440, 3440×1440, and 768×1024 viewports, the developer's screen when named, the wide-screen check, and the touch check, in light mode, beside both themes at its own two viewports.

   Under `cli`, each use case has its command lines, and the last lens is output-and-access: the CLI's `--style` or equivalent option, `NO_COLOR`, TTY versus pipe when the developer opted in to `script` and pipe output otherwise, 80 columns, and help and error text, of the other lenses' core flows. Each lens also has its fixture: Create it now with `mktemp -d "${TMPDIR:-/tmp}/usability-{lens slug}.XXXXXX"`, outside the checkout and the artifact directory, as a git repository with `user.name` `Usability Assessor` and `user.email` `assessor@example.com` set locally and one empty initial commit, and name its absolute path in the lens's row.

4. **Exclusions.** Routes, surfaces, and products out of scope, such as a developer-only page or a browser extension; under `cli`, commands, flags, and modes, such as one that runs source.
5. **Settled.** The decisions above, stated as final, so that a lens does not re-decide them. State the medium as `medium: browser` or `medium: cli`. Under `browser`, when a reported device's browser engine is not Chromium, such as Safari on an iPhone, state `engine: Chromium emulation; reported on {device and browser}`, so that the synthesis records the limit. Under `cli`, also state the pseudo-terminal rule: A lens measures line lengths in captured output rather than observing a terminal, and runs `script` only when the developer opts in at the checkpoint.

### 3. Checkpoint

Save the brief with {skill:save-artifact} as a ticket-level `usability-brief` artifact, and show it to the developer. Ask in one action-items block for approval of the brief, and for any target that the developer wants to mark disposable. Under `cli`, also ask whether a lens may run `script` for pseudo-terminal observation, and record the answer under **Settled**. Do not dispatch any lens before approval.

<!-- include: ../_partials/action-items.md / -->

### 4. Dispatch the lenses

Before the first dispatch, note the full and the short SHA of the assessed repository's `HEAD` and the UTC date: Step 5 writes the short SHA and the date to the report's subject, and step 7 records the full SHA. Dispatch one lens at a time, under either medium, in the order of the brief's lens table, and wait for each to return before dispatching the next. Create `{ticket_dir}/usability/{lens slug}/` before dispatching each lens. Send one {tool:Task} call, `subagent_type: usability-assessor`, with this block and nothing else composed into it:

```dispatch
brief: {path to the saved brief}
lens: {lens name}
output: {ticket_dir}/usability/{lens slug}/
```

Never pass one lens's report, or anything learned from it, to a later lens: Each lens's value is its independent view, and the synthesis removes the duplicates.

**A reply that lacks the `Phase: usability-assessment` line is a lens stopped by its turn limit.** Resume that lens once, asking only for its report; on Claude Code, send it a message with `SendMessage`, addressed by the agent ID that its dispatch returned. When the resumed lens still does not return a report, do not dispatch it again: Record the lens as not reported, and continue with the next.

Save each report as `{ticket_dir}/usability/{lens slug}-report.md` as soon as it returns.

### 5. Synthesize

Every command of the helper prints one JSON result; `--help` describes the report file's sections and the commands:

```bash
node {harness_home_dir}/skills/assess-usability/assess-usability.mjs {command} {arguments}
```

Write the skeleton with `init --out {ticket_dir}/usability/report.json`. It contains the vocabulary of effects, kinds, and reach that every report uses; do not change it. Then fill the skeleton from the brief and the lens reports:

- **Subject.** `product`, the product's short name from the brief's **Product**, without a leading article, which the page's title reads as `{product}: Usability report`; `target`, each target's URL or binary, with what it serves, joined with `; `; `medium`, from **Settled**; `repository`, the `owner/name` of the repository under assessment; `ticket`, the ticket's reference, or the ID that {skill:save-artifact} generated; `commit`, the short SHA of that repository's `HEAD` when the lenses ran; `assessedOn`, the UTC date on which the lenses ran; and `evidenceRoot`, the ticket directory relative to the project's artifact directory (`project_artifact_dir`), such as `tickets/424/`.
- **Lenses.** Each lens's ID prefix and name from the brief, including a lens recorded as not reported.
- **Use cases.** Each line of a report's **Use cases and flows**, in the report's order, with the ID `{prefix}-{n}`. Map the outcome: `completed`, `friction` for completed with friction, `failed`, and `not-exercised`, whose reason is the `note`. A line that states several outcomes, such as one per viewport, takes the worst of them.
- **Findings.** Merge the findings that describe one problem across lenses, keeping every source ID in `sources` and every evidence path in `evidence`, each relative to `{ticket_dir}`, as `usability/{lens slug}/{file}`. A source that describes several problems, only one of which another source shares, stays a finding of its own, in the same grouping as the one with which it overlaps. A merged finding takes the strongest effect of its sources. Its `useCases` are the use cases in whose flow any of its sources was reported, or, for a source that its report does not tie to a use case, the use case whose flow its steps follow. Its `area` is the product area that you name from its `Where`: a region of a page, or a group of commands, named the same way across lenses. When every source states `Reproduced: once`, add "Observed once; a second attempt did not reproduce it." to `observed`. Number the findings `F01`, `F02`, … in rank order: by effect (blocks, slows, confuses, polish), then by reach, the number of its use cases, then by the lens table's order of its first source, then by that source's number.
- **Groupings.** Put each finding in the grouping of the change that would fix it, as `G1`, `G2`, …; a change that fixes one finding is a grouping of one. Title each grouping as an imperative, with UI labels quoted, and name it in each of its findings' `grouping`. Do not search the tracker or file anything: `triage-spike-findings` checks each group against the open issues.
- **Ideas.** Every lens's ideas as `I1`, `I2`, …, with duplicates merged, each with the lens of its first source in the lens table's order and, in `relates`, the merged findings that prompted it. Drop the report's trailing reference from the text; an idea that a use case prompted names the use case's ID in its text. An idea never enters the findings.
- **Unknowns.** One entry per distinct limit on what the assessment established: every use case marked `not exercised`, every entry under a report's **Limits** that another lens did not cover, but not a note on how the lens worked, such as the state in which it left the browser, every lens recorded as not reported, and the engine limit that the brief's **Settled** section states, when it states one.
- **Method.** One paragraph: the lenses, the targets with their write rules, and the order of the runs.
- **Client.** The text for a client, without lens IDs, paths, or tickets: `summary`, two to four sentences on what the assessment found; `scope`, what was assessed and how, in paragraphs separated by a blank line; and `limits`, the unknowns as a client reads them. Write it once; no later stage edits it.

Leave `records` empty: Each later stage appends its own. Run `validate {report file}`, fix each field that its `errors` name, and repeat until it passes.

### 6. Render, publish, and save

Render the detailed page and the client report:

```bash
node {harness_home_dir}/skills/assess-usability/assess-usability.mjs render {ticket_dir}/usability/report.json --out {ticket_dir}/usability/report.html
node {harness_home_dir}/skills/assess-usability/assess-usability.mjs render {ticket_dir}/usability/report.json --form client --out {ticket_dir}/usability/client-report.html
```

When the Artifact tool is loaded, publish `report.html` with it, unchanged; otherwise, do not publish it. Do not publish the client report: The developer decides whether a client sees it.

Save the record of the run with {skill:save-artifact} as a ticket-level `usability-findings` artifact, whose body is these lines, with every path written `~/`-relative, followed by a `## Lens reports` list of the path of each saved lens report:

```markdown
Report file: {path of usability/report.json}
Detailed page: {path of usability/report.html}
Client report: {path of usability/client-report.html}
Page URL: {the published page's URL, or "not published"}
Counts: {n} use cases exercised; {n} findings ({n} blocks, {n} slows, {n} confuses, {n} polish); {n} ideas
```

Take the counts from the last `validate` result's `counts`; a use case is exercised when its outcome is not `not-exercised`.

### 7. Record the run

Record the run in the store of assessment runs:

```bash
node {harness_home_dir}/scripts/assessment-runs.mjs record --kind usability --repository {owner/name} --scope . \
  --commit {sha} --target {targets} --ticket {ticket} --findings {findings path} --findings-count {findings} \
  --rulebook {path}...
```

- `--repository`: the report's `subject.repository`.
- `--commit`: the full SHA that step 4 noted.
- `--target`: each target's URL or binary, without what it serves, joined with `; `.
- `--ticket`: `ticket_url` from `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs`, else `ticket_ref`, else the ticket ID that {skill:save-artifact} generated.
- `--findings`: the path at which step 6 saved the `usability-findings` artifact, and `--findings-count` the findings in the last `validate` result's `counts`.
- `--rulebook`: the deployed file that delivers {rulebook:accessibility-conventions}, and the one that delivers {rulebook:visual-design-conventions}, such as a skill's `SKILL.md` under `{harness_home_dir}/skills/`.

<!-- include: ../_partials/assessment-record-failures.md / -->

### 8. Report

Give the developer the report file's path, the findings artifact's path, the page's URL or local path, the client report's path, the record's counts line, and the lines that step 7 reported.

When the artifact has any finding or idea and the ticket is on a [triage platform](../_data/spike-conventions.md#triage-platforms), name `triage-spike-findings` as the next step, with the findings artifact's path as its input, and do not offer the closing post: The triage round ends the spike and offers it, as [Closing post](../_data/spike-conventions.md#closing-post) states. Findings above the ceiling of a [findings batch](../_data/spike-conventions.md#findings-batches) are triaged in several batches, each on its own ticket.

Otherwise, name the findings and ideas left for disposal by hand when there are any, and offer to close the ticket with the closing post in the same response's action-items block. The post's contents, the consent, and the checks that a rerun relies on are stated in [Closing post](../_data/spike-conventions.md#closing-post). For an assessment, the answers that the post gives are the use cases exercised and the page's URL, or its path when it was not published.
