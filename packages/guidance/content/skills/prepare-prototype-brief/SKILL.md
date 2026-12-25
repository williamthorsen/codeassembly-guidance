---
name: prepare-prototype-brief
description: Compose the shared brief and the lens sections for a round of competing prototypes, check the brief against the rules that builders over-apply, dispatch one builder per lens, review each design against the brief, and once the round is judged, take the developer through a decision on every prototype idea. Use when a ticket calls for two or more competing prototypes of one idea, or when the developer has judged such a round.
user-invocable: true
supported-harnesses: [claude]
---

# Prepare prototype brief

Write the brief that a round of prototype builders receives, from the idea, the settled intent, and the lenses that the developer supplies. Every builder reads the brief and follows its words literally: A criterion written into a section's instruction becomes a refrain in every entry, a request to convince becomes a sales pitch, "show the view" becomes a paragraph about the view, and "a large clock" becomes a digital readout. Apply the rules below yourself, so that the developer states the ask and never has to check their own wording.

The round's artifacts follow {skill:index-prototypes}: each prototype at `{set_dir}/{slug}-v{n}.html` with its id, `{number}.{version}`, on the page, one index page with screenshots and verdicts, and a comparison afterwards. Once the developer has judged the round, an `idea-decisions` artifact records the decision on each of the round's ideas.

## Inputs

- **The ticket**, which states the idea and whatever intent is already settled. A ticket written from the [product-idea ticket template](../_data/product-idea-conventions.md) may also supply the parts of the ask and the inputs below, in its optional sections. When the ticket states only the idea, step 2 settles its intent and scope first, and the ticket-level `ideation` artifact records them.
- **The developer's ask**, in their own words: what the prototypes are for, what is decided, what is out of scope, and what a reviewer will look for. Take it as given, and never quote it into the brief unedited: Its vocabulary is the developer's, and the rules below decide what the builders read.
- **The lenses**: one name and one paragraph each. When the ask does not supply them, propose three to five that diverge on purpose (the primary user, an operator, a hard constraint, a precedent, an audience) and ask.
- **The deliverable kind**: a self-contained HTML page unless the ask says otherwise.
- **The write allowance**: the files that a builder may write. By default, the output file alone. When the ask allows more, such as a directory in the repository when the repository keeps its prototypes, or a dependency to install, take the allowance from the ask and state it in the brief.

## Rules of composition

Each rule names the failure that it prevents, because a reviewer sees the failure first.

### Ask for a demonstration, not a pitch

Do not ask a builder to pitch, sell, convince, persuade, or argue. Ask for the demonstration that makes the case: a running mechanism, a scene played through the interface, a before and after. When the developer wants to be convinced, ask for the demonstration that would convince them, and cap any prose about purpose at one paragraph that describes what the tool does in one scene. Strike "the visuals must convince" and write what the visuals must do: work, be legible at the distance from which they are viewed, pass the accessibility floors.

The failure that this prevents: five builders writing superlatives and refrains in a pitch-man's voice, and a reader who cannot find the work under the sales copy.

### Put every criterion in the judging section

Write every evaluation criterion (attention cost, consequence per tap, divergence, fidelity to the rules) once, in a closing section titled "How this round is judged," in the reviewer's voice. Do not place a criterion inside a section's instruction.

The failure that this prevents: a builder told that "the measure of each entry is cost per consequence" prices every entry in prose and explains the pricing.

### Require rendered states, not descriptions

When a section would "show" a view, state, or scene, require rendered states of the prototype's own interface, each with a one-line caption, and state that prose standing in for a screen is a defect. Write a scene walkthrough as a sequence of rendered states. Treat a step that the prototype cannot render as a step that it has not built.

Allow tables and require the demo: A catalogue may be a table, and every row must be reachable from the running demo, so that tapping the thing in the demo shows the row's facts.

### Name the information, not the instrument

A builder draws every noun in the brief. Say what the viewer must be able to learn and at what precision, and let the builder choose the instrument: "the hour, legible across the table, to the precision that a character would have" rather than "a large clock." For an audience-facing or in-world view, state what the audience may know and what it may never see, and state that any readout more precise than the fiction allows is a defect.

The same holds for the verbs `state`, `say`, `tell`, and `explain`. A requirement that the page states something before the first field is met most cheaply by a sentence under the heading. Write what the viewer must be able to learn and at what moment, such as "which scopes a preset grants, visible before a token is created", and let the builder choose whether a label, a column, or a control shows it.

### Describe only what the audience sees

In an instruction for an audience-facing view, describe what the audience sees. When information is intended to be unknown to the audience, do not include or reference it in audience-facing material.

The failure that this prevents: an element on the audience view whose job is to point at or stand for the withheld information.

### Keep the brief out of the page

Nothing in the brief is product copy. State in the brief that a builder never quotes the brief, the scenes, the lens, or an audit into the page, and that the text on the product surface follows {rulebook:ui-copy-conventions}.

The rule holds for single words as well as passages. A user-facing word is an action, a count, a state, a sort order, or a mock-data column header, wherever it appears in the brief, the settled intent and the lens sections included. Take each one from the conventional words of comparable products, such as "Save" or "1,234 downloads". When the concept's wording is not settled, list the word under "Working terms" with the concept that it stands for, so that each builder chooses its own wording and the round compares the wordings.

The failure that this prevents: the lens paragraph reproduced as helper text under a field, an intro paragraph under every page heading, and every builder putting a word that the brief coined on its buttons and counts.

### Survey interfaces, not only behaviour

Before composing, capture the real pages of four or five comparable products, among them the closest category of product: the one whose pages do the job of the product's main view, such as an app store, an extension gallery, or a plugin marketplace for a catalogue of add-ons. Capture each page with the Playwright MCP tools as {skill:index-prototypes} step 3 captures a prototype, including its handling of a browser that is not running, and copy each screenshot to `{set_dir}/survey/{product slug}.png`. When a page needs a login or refuses capture, take the product's public documentation or published screenshots instead, and say so in the survey. For each element that the prototypes share, such as a listing, a detail view, a setting, or a submission, name the convention that the surveyed products follow.

The failure that this prevents: builders without an interface to follow, who design every screen from the brief's text and draw a store's listing like a search result.

### Settle the shared interface once

Settle in the brief every element that the lenses do not contest: its convention, the role of each element on the page, and the visual direction. A lens section varies only an element that the brief lists as contested. Take the visual direction from the project's design system when it names one, and otherwise propose it from the survey and the taste rulebooks that the environment deploys; the developer approves it with the brief.

The failure that this prevents: dissimilar controls drawn alike, such as a setting that persists drawn like a list filter, and prototypes that differ in incidental chrome rather than in the ideas that the round compares.

### Require a salience order

Require a salience order in every working view: the current state in one place, the next thing to happen more prominent than the rest, and every action visibly an action. Name {rulebook:accessibility-conventions}, {rulebook:visual-design-conventions}, and {rulebook:ui-copy-conventions} as the floor, including the accessibility rulebook's named-model, placement, consequence-at-the-control, toggle, glanceable-state, and button-at-rest rules, and state that usability outranks restraint: A calm or restrained direction never hides a state for which the reader scans. A builder departs from the named model only for a reason, which it reports with its distinctive ideas. Require that a status repeated on every row be a mark, a column, or a style, not a sentence.

The failure that this prevents: a page in one colour, in which the operator hunts for the control, "Hidden from the players." written out on every hidden row, and an expiry column in plain text, in which the operator reads every row to find the expired ones.

### Show a form only on its action

State the disclosure rule of {rulebook:accessibility-conventions}: A form appears only after its action is pressed. Require that each step of the demo reach its state by driving the page through its scene hooks, such as pressing the action and filling the form, and never by leaving every control visible so that the demo can reach it.

The failure that this prevents: pages that show every form inline and in full, because the demo needed each one on screen.

### Bound every loop

Require that every iterative loop in a prototype, such as layout fitting, animation, simulation, or retry, stop after a fixed number of iterations or a time limit.

The failure that this prevents: one page whose loop does not end hangs its renderer, and every browser call queued behind it stalls, including the screenshots of the round.

### Write the brief in plain speech

The brief is documentation, so apply the plain-speech rules to it. Test each sentence by asking whether a builder would reproduce the phrase: A builder reproduces a figure as a figure, and a loaded word (cost, price, free, cheap) as a theme. Write the literal statement.

### List the settled intent as final

List the decisions already taken under "Settled intent," and state that they are not to be reconsidered. A builder that spends its budget re-deciding the platform or the scope delivers less of the thing that the round exists to compare.

<!-- guidance-hook: interface-preferences -->

## Structure of the brief

Write the brief in this order, with these headings:

1. **Context.** The ticket, quoted. The developer's motivating picture, restated in plain speech, from the idea as written back in the `ideation` artifact when one exists.
2. **Settled intent.** Bullets. Each is a decision, with its reason when the reason constrains the design. When an `ideation` artifact exists, take the decisions from its `## Settled` and the exclusions from its `## Out of scope`.
3. **Working terms.** Bullets, each a working term and the concept that it stands for. State that each term is a placeholder, and that the builder chooses its own wording for the concept on the product surface. Omit the section when the brief does not have any working terms.
4. **Interface.** Four parts, one line per entry:
   - **Survey**: each product, the page captured, and its screenshot's path, or the source used in its place.
   - **Shared conventions**: each element that the prototypes share, the convention that it follows, and the product that shows it; then the contested elements, which the lenses vary.
   - **Roles**: a table of each role on the page (such as a persistent setting, a filter, a result, a tag, an action that opens a form, and each action's rank: primary, secondary, destructive, uncommon, or per-item), the element that it uses, and how it is drawn, per the role rules of {rulebook:visual-design-conventions}. Two dissimilar roles are never drawn alike.
   - **Visual direction**: a reference look, named from the survey; an accent colour and its role; the corner radius; and the button width, per {rulebook:visual-design-conventions}.
5. **Deliverable.** The file and its path per {skill:index-prototypes}; the constraints (self-contained, opens from `file://`, inline CSS and JavaScript, no framework, readable with JavaScript off, desktop as the primary viewport, still usable at 360 CSS pixels wide, every loop bounded by an iteration count or a time limit), stating that a layout rule that serves a narrow viewport never narrows, hides, or degrades the desktop layout; the mechanism that must run; the written scene, as the steps of the demo band, each reaching its state by driving the page; the disclosure rule; a full-screen mode when the product has an audience view. The demo chrome (the scene, the view jumps, the demo options, the lens note, the data-model note, the API list) is the standard band of {skill:index-prototypes} "The demo band", which the builder writes with its `band` command from the band data and the page's scene hooks, with the id from the dispatch block and the prototype's title as the data's `id` and `title`. The page's `<title>` is `{set title} - {id} {title}`, with the set title and the id from the dispatch block. When the ticket names usability report subjects, per {skill:refine-prototype} "Usability report records", every element that shows a subject's change carries `data-ur-demo="{subject id}"`, so that the report's drawer can locate the change on the page.
6. **Sections.** Numbered, each a noun phrase plus what it contains and a length bound. None asks for persuasion; one is the scene, exhibited; one is the data-model note when the product stores data; one is the API list when the product has an API.
7. **Quality bar.** Works, legible, accessible, and within the copy rules, with {rulebook:accessibility-conventions}, {rulebook:visual-design-conventions}, and {rulebook:ui-copy-conventions} named, the design skill to invoke before markup, and the salience order required.
8. **How this round is judged.** The criteria, in the reviewer's voice, with the divergence between lenses named as the point of the round. One criterion is the copy: "Read every string on the product surface as its user opening the page for the tenth time. A string that explains the page, reassures, or repeats the brief, and any copy over the budget in {rulebook:ui-copy-conventions}, is a defect." Another is the glanceable state: "A list in which the reader must read each item to find a state for which the reader scans, such as expired or failing, is a defect, whatever restraint the lens asks for."
9. **Rules of engagement.** The write allowance from the inputs. The default: Write the output file and nothing else, modify nothing in the repository, install nothing. When the ask allows more, state what it allows. Then: Publish the prototype when the set's target is `claude-artifact`, and report its target, its artifact URL or unpublished path, a value for each of the set's note labels (listed here), and five lines of distinctive ideas, among them each departure from the shared interface with its reason.

Then add the lens sections, one per builder, in the developer's words after a plain-speech pass.

## The idea table

The idea table lists every distinctive idea of the round, so that each one is kept or let go by the developer's decision rather than by default. The comparison contains it with the Decision column empty, because it is written before any verdict exists.

| Column   | Contents                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #        | The row's number, starting at 1 in each comparison                                                                                                                  |
| Idea     | One line                                                                                                                                                            |
| Source   | Every prototype that has the idea, as `{id} {title}`, or `developer` for an idea that the developer states                                                          |
| Answers  | The ticket criterion, the settled intent, or the audit finding or requirement in the ticket or the product's design doc that the idea answers; blank when none does |
| Decision | Empty in the comparison                                                                                                                                             |

Take the rows from every builder's five lines of distinctive ideas, the builders of rejected and losing prototypes included, and add a row for a distinctive idea visible in a prototype whose builder did not list it. An idea that two prototypes share is one row that names both. Never invent an entry for the Answers column.

A decision is one of four:

- **Keep**: The idea goes into the design as it is.
- **Adapt**: The idea goes into the design changed; the decision states how.
- **Defer**: The idea waits; the decision states what unblocks it.
- **Drop**: The idea is let go; the decision states the reason.

## Process

### 1. Resolve the set

Resolve the set directory and the scratch directory per {skill:index-prototypes} step 1, and read back any verdicts from an earlier round: They say which slugs are revised (same slug, next version) and which are new. When the developer names a prototype to revise by its number, resolve it to its slug per {skill:index-prototypes} "The set".

### 2. Gather the inputs

**Settle the idea first.** Skip this part when the ticket contains a `## Settled` section, when a ticket not written from the template, or the developer's ask, states at least one decision about what the product does or does not do, or when the ticket directory contains an `ideation` artifact, and say in one line which of the three applies. Otherwise, settle the idea before anything else in this step:

1. Write the idea back to the developer in plain speech: what the product is, whom it serves, and the picture that motivates it. Propose three to five roles from which to evaluate it, other than the builders', such as the primary user, an operator, and a skeptic, with others that the idea calls for. Each role is `{name}: {one-line description}`. The roles judge the idea; they are not the lenses, which come later in this step. Confirm the idea and the roles in one confirmation, and revise until the developer confirms both.
2. Write the confirmed idea to `{scratch_dir}/idea.md`. Dispatch one {subagent:idea-evaluator} per role, all in one message, because evaluators do not share a browser. Send one {tool:Task} call per role, `subagent_type: idea-evaluator`, with this block and nothing else composed into it:

   ```dispatch
   ticket: {ticket artifact path, or ticket URL or reference}
   idea: {scratch_dir}/idea.md
   role: {name}: {one-line description}
   output: {scratch_dir}/evaluation-{role slug}.md
   ```

   Dispatch an evaluator once more when it returns `failed` or without its file, and report a second failure.

3. Read the evaluations, and present their needs, objections, and questions, merged and attributed to their roles, with a proposed `## Settled` and `## Out of scope`. When the ticket's `## Out of scope` already contains entries, keep them and propose the merged section. Settle both with the developer in one confirmation, whose wording says that approval also adds the two sections to the ticket: The edit is remote state, and the approval is the developer's consent to it. Revise until the developer approves, or until the developer settles the sections and declines the edit.
4. Save the outcome with {skill:save-artifact} as a ticket-level `ideation` artifact, with the ticket's title as its slug, and the sections `## Idea` (the idea as written back), `## Evaluations` (one `###` per role, each evaluation inlined unedited), `## Settled`, and `## Out of scope`. Save it whether or not the developer approved the edit: It is the record that a later session reads.
5. With the developer's approval, write `## Settled` and `## Out of scope` into the ticket per the [platform-specific write](../_data/ticket-source-resolution.md#platform-specific-write), including its handling of a source without a write target. Place a missing section after `## Idea`, in the template's order.

Then take the ticket and the ask. Propose lenses when the ask lacks them. Take the write allowance from the ask, and apply the default when the ask does not state one. Choose the set title (or read it from the manifest), a slug per lens, and the set's note labels, per {skill:index-prototypes} "The set", before anything is built, and resolve the slugs' ids per the same section, in the order of the lens sections.

### 3. Compose and check the brief

Survey the comparable products first, per "Survey interfaces, not only behaviour". Write the brief to `{scratch_dir}/brief.md`. Then check it against each rule above, by search as well as by reading:

- The words `pitch`, `sell`, `convince`, `persuade`, `argue`, `compelling`: absent from every instruction to a builder.
- Every criterion: in "How this round is judged" and nowhere else.
- Every `show`, `display`, `present`: followed by a requirement to render.
- Every instrument noun in an audience-facing instruction (clock, gauge, meter, counter, bar): replaced by the information and its precision.
- Every `do not know`, `mystery`, `unknown to`, `without knowing` in an audience-facing instruction: rewritten as what the audience sees, without the withheld information.
- `cost`, `price`, `free`, `cheap`, `budget`: absent, or present once in the judging section.
- Every `state`, `say`, `tell`, `explain` in a requirement: rewritten as what the viewer can learn and at what moment.
- Every user-facing word (action, count, state, sort order, mock-data column header), in every section: the conventional word of a comparable product, or listed under "Working terms". The report line for this rule names the comparable products consulted, which are the survey's.
- The survey: four or five products, the closest category among them, each with a screenshot or the source used in its place.
- The roles: every role on the page in the table, each drawn differently from every dissimilar role.
- The visual direction: all four parts stated.
- The disclosure rule and the demo that drives the page: required in the deliverable.
- Salience order, the accessibility floor, and the copy rules: named in the quality bar, and the copy rules and the glanceable state named again in "How this round is judged".
- The standard demo band: required in the deliverable, written with `band`.
- The report subjects' marks: required in the deliverable, when the ticket names report subjects.
- Bounded loops: required in the deliverable's constraints.
- The write allowance: stated in the rules of engagement.
- The note labels: listed in the rules of engagement.

Report what the check changed, in one line per rule that fired.

### 4. Checkpoint

Save the brief with {skill:save-artifact} as a ticket-level `brief` artifact, and show it to the developer. Ask for approval in one confirmation whose wording says that approval also posts the brief on the ticket as a comment: Posting is remote state, and the approval is the developer's consent to it. When the developer redirects, revise the brief, save it again, and show it again; post only the version that the developer approves.

Once the developer approves the brief, post it on the ticket without a further ask. The comment opens with a one-line summary that names the lenses and the brief artifact's path, written `~/`-relative as in the [closing post](../_data/spike-conventions.md#closing-post), and contains the full brief in a `<details>` block below the summary, so that the ticket stays readable. Pass the body through a file, per [gh body file](../_data/ticket-platform-github.md#gh-body-file). Before posting, read the ticket's comments, and skip the post when a comment already opens with the summary line, so that a rerun does not post the brief twice. When the session does not have a remote ticket, skip the post and say so in one line. When the post fails, report the failure and continue with step 5.

<!-- include: ../_partials/action-items.md / -->

### 5. Dispatch the builders

Each builder is a {subagent:prototype-builder}, which checks its page in a headless browser apart from this session's. Dispatch the builders one at a time, in the order of the lens sections, and wait for each reply before the next dispatch: Builders that run at once share one browser, and a page that hangs there stalls every builder. Send one {tool:Task} call per lens, `subagent_type: prototype-builder`, with this block and nothing else composed into it:

```dispatch
brief: {path to the saved brief}
lens: {lens name}
slug: {slug}
version: {n}
id: {number}.{n}
set-title: {set title}
output: {set_dir}/{slug}-v{n}.html
target: {target}
```

Choose the set's target per {skill:index-prototypes} "Publish targets" before the first dispatch, or read it from the manifest when the set already has one.

Dispatch a builder once more with the same block when it returns without the file, with a file that does not open, or with a page that it reports as still not responding. A builder whose browser call hangs on its own page cannot return, so stop a builder that has not replied 30 minutes after its dispatch, and count that as a failed attempt. Report a second failure in the summary and leave the lens out of the round.

A builder that replies `Unpublished: {output}` has not failed. Under `local`, that is the expected reply, and the prototype is registered without a URL. Under a bound target, it is also the expected reply: Publish that file from this session as {skill:index-prototypes} "Publish targets" states, and take the URL from the publish. Under `claude-artifact`, another dispatch would meet the same limit: Publish that file from this session with the Artifact tool, and take the URL from the publish. When this session cannot publish it either, it cannot reach the set's target, so stop per {skill:index-prototypes} "Publish targets". Carry each check that a builder reports as not run into the summary.

**Review each design.** Once every builder has replied, and before step 6, review each prototype's design: A builder's own check covers the scene's mechanics, not its design. Serve the set and open each page through the Playwright MCP tools as {skill:index-prototypes} step 3 does, drive the scene through its steps, and check the page against the brief's Interface section (the shared conventions, the roles, and the visual direction), the disclosure rule, and the browser checks of {rulebook:visual-design-conventions} and {rulebook:accessibility-conventions}. A failure is a breach of a rule that one of these states; a matter of taste is not a failure, and neither is a departure from a contested element that the builder reported with its reason. Fix each failure in the page, recheck it, and republish it per the set's target, as {skill:index-prototypes} "Register each prototype" states for a corrected source. Run at most two rounds of fixes per prototype, and keep each prototype's record of the browser checks, as the rulebooks state it, with what still fails. When a fix changes what the builder's reply reports, such as its description or a note value, register the prototype in step 6 with the corrected value. When the browser cannot run, continue with step 6, and record that the review did not run and the prototypes that it would have covered; never report it as passed.

### 6. Index and compare

Continue with {skill:index-prototypes} steps 3 to 7 and the verdict check of step 8, for the screenshots, the registrations, the set's summary, and the index page. In step 3, list each prototype's product copy per its "List the product copy". Register each prototype with `--number` from its resolved id, so that the number on the page and the number in the manifest agree whatever the order in which the builders returned. Take each registration's URL, title, lens, inputs, description, and notes from the builder's reply, and the URL from this session's publish when step 5 published the page, as it does for every page under a bound target; under `local`, register without a URL. Then write the comparison, naming each prototype as `{id} {title}`: the points on which the prototypes agree, the points on which they diverge, the [idea table](#the-idea-table), a "Product copy" section, a "Design review" section, and the decisions that the round leaves open. The "Product copy" section names each prototype as `{id} {title}` and lists its strings from the probe. For a prototype without a `data-demo` band, add a one-line note directly under its name, before the list, that the listing includes the demo chrome. When the brief lists working terms, close the section with one line per working term that names the wording that each prototype chose for its concept, as `{id} {title}: {wording}`. Matching a string to a concept is a judgment, made by reading the strings in context. The "Design review" section names each prototype as `{id} {title}` and lists each fix that step 5's review made to it, each failure that remains, or that the review did not run. Save it with {skill:save-artifact} as a ticket-level `comparison` artifact. Give the developer the index link, the comparison path, and one line per prototype as `{id} {title}`, and nothing else.

### 7. Decide the ideas

Run this step once the developer says that they have judged the round, in this session or a later one. A verdict on a prototype is never a decision on its ideas: Do not drop a row because its prototype lost or was rejected, and do not keep a row because its prototype won, without the developer's answer.

1. Resolve the set directory per {skill:index-prototypes} step 1, and read back the verdicts per its "Read back the verdicts".
2. Read the latest `comparison` artifact in the ticket directory. When an `idea-decisions` artifact is newer than it, resume from that artifact and walk only its open rows. When the latest comparison does not contain an idea table, report that the round does not have one and stop.
3. Present every row in one action-items block, per the convention included at step 4: its number, idea, source, answers, the verdict of each source prototype by `{id} {title}` (winner, rank, or rejected), and a recommended decision with its reason in a clause. After a revised round, a row matching a row of the previous `idea-decisions` artifact takes that row's decision as its recommendation. A row for which you do not have a basis shows "no recommendation".
4. Take the developer's answer by row number: `3 keep`, `5 adapt: {how}`, `7 defer: {what unblocks it}`, `9 drop: {reason}`. An explicit `accept the rest` decides every remaining row that has a recommendation with that recommendation. A row that the answer does not cover, and an adapt, defer, or drop that lacks its how, its condition, or its reason, stays open. When the developer states an idea that none of the rows contains, such as a combination of two prototypes, add it as a row whose source is `developer`. A bare number in an answer names a row; a prototype in a stated idea is named by its number with its title or slug. When an answer leaves unclear whether a number names a row or a prototype, ask before deciding the row.
5. Present the open rows again, until none remain.

Save the table with {skill:save-artifact} as a ticket-level `idea-decisions` artifact that reuses the comparison's slug: the table with every decision filled, the index URL, and the comparison's path. When the developer stops before every row is answered, save it with `open` as each unanswered row's decision; the end vision does not cite an `idea-decisions` artifact that contains an open row. Give the developer the artifact's path.
