---
name: refine-prototype
description: Refine one prototype page at sketch speed, between the verdict on a round and the end vision, or sketch a variant of a built product the same way. Transfers the kept and adapted ideas of the round to the base, applies the developer's commands in batches while the page reloads in their browser, snapshots each accepted version into the ticket's prototype set with its id on the page, and records every accepted change in a refinement log that the end vision reads. Use when the developer wants to refine, combine, or vary prototypes before a ticket is written.
user-invocable: true
supported-harnesses: [claude]
---

# Refine prototype

Work one prototype page the way a designer works a sketch: The developer gives commands, you apply them to the page, their browser shows the result, and nothing else runs. The development gates are off on purpose. A sketch is the reference for the ticket that follows, never the implementation, and it is fast because it skips what a change to the product needs.

The page is in the ticket's prototype set, per {skill:index-prototypes}, and each snapshot adds the accepted version to the set under its id: The snapshot replaces the slug's card on the index under the new id, and the manifest and the refinement log keep the earlier versions.

## Inputs

- **The set**: its manifest and verdicts, the latest `idea-decisions` artifact in the ticket directory, and any `refinement-log` artifact there.
- **The base**: the prototype that the developer names by its number, or the winner when they name none. When the base is a built product rather than a page, the base is one region of it, reconstructed as a page from a screenshot and the design doc. It takes a new slug, and its band and description name what it was built from.
- **The developer's commands**, in their words: "Move the rail under the matrix", "Tighten the row spacing", "Split Start from into two tabs", "Take the scope text area from 4".

## Rules of the sketch

Off:

- Tests, lint, formatters, type checks, and every `nmr` command.
- Commits, branches, and edits to the ticket, the design doc, or any file outside the set directory, the scratch directory, and the artifact directory.
- The brainstorming, planning, test-driven, review, and verification skills. A sketch does not have a plan or a review.
- Questions that a render answers. When a command admits two renderings, render both and let the developer pick.

On:

- The page is self-contained and opens from `file://`, with its demo chrome in the standard band of {skill:index-prototypes} "The demo band". The band's markup, styles, and script are the helper's: Refuse a command that changes how the band looks or behaves, and apply one that changes the scene, the view jumps, the options, or the notes by editing the band data and the page's `demoHooks`, then running `band`. At a desktop width the developer sees the page docked in a frame beside the band, and the page's script belongs at the end of `<body>`, as that section states.
- The band data's `id` and `title` are the page's, so that the band's first line reads `{number}.{version} {title}` and the developer reads which version they have open without returning to the index, and the page's `<title>` follows the rule in {skill:index-prototypes} "The set". Every step that sets a new id on the working file sets both, and runs `band`.
- {rulebook:accessibility-conventions} is the floor: Check contrast and size when a command changes a colour or a text size, apply its placement, toggle, button-at-rest, and consequence-at-the-control rules when a command adds or moves a control, and apply its glanceable-state rule when a command adds or changes a list.
- {rulebook:visual-design-conventions} is the floor for layout: Apply its spacing, alignment, mark, and role rules when a command adds or moves a block, a mark, or a control.
- A new string on the product surface follows {rulebook:ui-copy-conventions}.
- One working file. A batch edits it in place; a fork is written next to it and is deleted once the developer picks.
- When the ticket names [report subjects](#usability-report-records), every batch keeps each subject's `data-ur-demo` element, and a transplant brings the mark with the mechanism.

<!-- guidance-hook: interface-preferences -->

## Process

### 1. Resolve the set and the base

Resolve the set directory and the scratch directory per {skill:index-prototypes} step 1, read back the verdicts per its "Read back the verdicts", and read the latest `idea-decisions` and `refinement-log` artifacts in the ticket directory. Name the base to the developer as `{id} {title}`.

A refinement keeps the base's slug, and its first snapshot takes the slug's next version. Resolve the id before the first edit:

```bash
node {harness_home_dir}/skills/index-prototypes/index-prototypes.mjs resolve-ids \
  --set-dir "{set_dir}" \
  --slugs {slug}
```

Copy the base's latest source to `{scratch_dir}/{slug}-v{n}.html`, the working file, and its band data to `{scratch_dir}/{slug}-v{n}.band.json`. When the base does not have a data file, write one from the `data` that `band-data` returns for it; when the base has a hand-written band instead (`band-data` reports `band-missing`), write the data from that band's text, remove the band and its scene script from the working file, and write `demoHooks` from that script. Set the data's `id` and the `<title>` to the new id, then run `band` on the working file. A base reconstructed from a built product takes a new slug and starts at version 1, and its band data's `origin` names the source, so that the first line reads like `6.1 Start from as tabs, from the api-tokens page`. When the manifest does not have a set title yet, choose one per {skill:index-prototypes} "The set", and pass it as `--set-title` when the first snapshot is registered.

### 2. Serve the working file

Start a reloading server on the scratch directory in the background, and give the developer the working file's URL once:

```bash
pnpm dlx vite --host 127.0.0.1 "{scratch_dir}"
```

Read the host and port from the server's `Local:` line; when `pnpm` is absent, run `npx --yes vite` the same way. The developer keeps `{local_url}/{slug}-v{n}.html` open, and the server reloads it on every save. Capture screenshots from the same server with the Playwright MCP, per {skill:index-prototypes} step 3, at width 1280 and at width 390.

### 3. Propose the transplants

The verdict picked the base; it did not pick the base's ideas over the others. From the `idea-decisions` table, list every row whose decision is `keep` and whose sources do not include the base, and every row whose decision is `adapt`, and propose them as the first batch in one action-items block, ordered so that a structural change comes before the changes that depend on it. The developer trims or reorders the list.

A transplant moves the mechanism, not the look: Read the source prototype's file, and copy the markup, the styles, and the script that make the idea work, fitted to the base. Rebuilding an idea from its screenshot is a defect, because a screenshot does not show what the mechanism does.

<!-- include: ../_partials/action-items.md / -->

### 4. Apply the batches

Each turn, take every command in the developer's message as one batch:

1. Apply every command to the working file.
2. Take the screenshots, and look at them before replying. An overlap, a cut-off, text under the size floor, or a contrast failure that a command caused is reported with the batch, not left for the developer to find.
3. For a command that admits two renderings, write each as `{scratch_dir}/{slug}-v{n}-{letter}.html`, screenshot both, and leave the working file as it was before that command. The developer picks by letter; the next batch applies the pick and deletes the forks.
4. Append each applied command to the session's log, under the id of the version that it will enter, with the developer's reason when they gave one and the source id when it was a transplant.
5. Reply with one line per command (applied, forked with its letters and their URLs, or refused with the reason), and nothing else. The developer looks at the browser, not at a description of it.

Propose a new number when a batch replaces the layout or the model to the point that the earlier version's verdicts and notes no longer describe the page. On yes, the working file takes a new slug and the id that `resolve-ids` gives it in its band data and its `<title>`, its band data's `origin` names the version from which it came, and `band` rewrites the band. The old slug keeps its last snapshot.

### 5. Snapshot

Snapshot when the developer asks for one, in any words ("snapshot", "keep this", "version it"), and at the end of the session before stopping. A snapshot creates a version: Until then the working file is unregistered, and a session that stops without one loses the work since the last.

1. Copy the working file and its band data to `{set_dir}/{slug}-v{n}.html` and `{set_dir}/{slug}-v{n}.band.json`.
2. Under `claude-artifact`, publish it with the Artifact tool: to the slug's existing artifact URL when the manifest's latest entry for the slug has one, so that the index card's link stays current, or as a new artifact for a new slug. Under a bound target, publish it the same way, to the slug's existing URL or as a new page, as {skill:index-prototypes} "Publish targets" states. Under `local`, do not publish it.
3. Capture its screenshots per {skill:index-prototypes} step 3, and register it per its step 4 with `--number {number}`, `--source`, the set's note labels (copied from the latest entry, with any change that the batches made to them), and, for a new slug, a `--description` that names the version from which it came.
4. Update the set's summary per {skill:index-prototypes} step 5, naming the version in `changes`, then show the index per its step 6: Under `claude-artifact` or a bound target, render and republish it; under `local`, the served index shows the new version on its next reload, once the server is running.
5. The next batch opens the next version: Copy the snapshot and its band data to `{scratch_dir}/{slug}-v{n+1}.html` and `{scratch_dir}/{slug}-v{n+1}.band.json`, set the data's `id` and the `<title>`, and run `band`.

### 6. Close

When the developer says that the refinement is done:

1. When the ticket names [report subjects](#usability-report-records), record the prototype in the report, as that section states.
2. Snapshot whatever has changed since the last one.
3. When the ticket or the design doc names a component library, dispatch one reader with {tool:Task} (`subagent_type: general-purpose`, model `sonnet`) to list every element of the final page that the library does not supply, each with the nearest thing that the library has. The decisions on those belong to the end vision, not to this skill.
4. Save the log per [The refinement log](#the-refinement-log).
5. Stop the reloading server, and give the developer the index link, the final id, and the log's path. Under `claude-artifact` or a bound target, the index link is the manifest's `indexUrl`. Under `local`, it is the URL of the `serve` process, which stays running while the developer reviews the set.

The end vision writes the design doc from the log and the `idea-decisions` artifact. This skill edits neither.

## Usability report records

A ticket that triage filed for a usability change names its **report subjects** in its `## Context`, one `Usability report:` line per subject, as {skill?:triage-spike-findings} "Usability report records" states. At the close, before the final snapshot, record the prototype in each named report file, so that the report's pages show each subject as prototyped and the drawer locates each change on the page:

1. Expand each report file's `~/` to an absolute path. Write `{ticket_dir}/prototype-report-records.json`, with `{ticket_dir}` from the session-context manifest, as a JSON array of one `solution` record per subject at stage `prototyped`. Its `text` is one sentence of what the final page shows for the change, in the style of a grouping's title: an imperative, with UI labels quoted, never a noun phrase. A grouping's record has `demo` set to the subject id when the working file contains an element whose `data-ur-demo` is that id; otherwise the record omits `demo`, and the close reports the subject as unmarked. Only a grouping is a change that the drawer marks, so an idea's or an ungrouped finding's record omits `demo`. On a re-run of the close, keep the file as first written unless the page changed since.
2. Append the records, and stop on a result whose `ok` is false:

   ```bash
   node {harness_home_dir}/skills/assess-usability/assess-usability.mjs record {report file} --records {ticket_dir}/prototype-report-records.json
   ```

   `record` skips each record that the report already contains; [the usability helper reference](../_data/usability/helper.md#stages-and-records) states how a record sets a subject's status.

3. Render `report.html` and `client-report.html` in the report file's directory, replacing the earlier ones, with the two `render` commands of {skill?:assess-usability} step 6. When the `usability-findings` artifact in the report's ticket directory, the parent of the report file's directory, names a URL on its `Page URL:` line and the Artifact tool is loaded, republish `report.html` to it; never publish the client report.
4. Remove any `<script src>` that loads a drawer from the working file, then inline the drawer at the report's latest stage:

   ```bash
   node {harness_home_dir}/skills/assess-usability/assess-usability.mjs render {report file} --form drawer --page {working file}
   ```

   With more than one report file, inline the drawer of the first; a page shows one drawer.

The close's report names each report file, its `appended` and `skipped` counts, the rendered pages' paths, and each unmarked subject.

## The refinement log

Save it with {skill:save-artifact} as a ticket-level `refinement-log` artifact:

- `## Base`: the base's id and title, and the index URL.
- `## Snapshots`: one `### {id}` per snapshot in order, each listing its accepted changes, one line per change, with the developer's reason when they gave one and `from {id}` on a transplant.
- `## Open forks`: forks shown and not picked, each with its letters and what differed.
- `## Library check`: the reader's list from step 6, when it ran.

A later session starts a new log from the latest snapshot; it does not edit this one.
