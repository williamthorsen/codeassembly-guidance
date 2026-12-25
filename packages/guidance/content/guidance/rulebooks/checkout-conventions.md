---
slug: checkout-conventions
description: Commit and pull-request conventions for an agent that has only a repository checkout, such as a hosted coding agent -- the title formats, the scope, the work types, the commit body, the pull-request body, and the writing rules. Consult before writing a commit message or a pull request.
delivery: skill
version: '3'
---

# Commit and pull-request conventions

These conventions govern the commits and the pull request that an agent writes in this repository. They depend on nothing outside this file but the repository's own `.agents/preferences.yaml`.

## Commit title

Render the commit title from the template that `commit.title_format` sets in `.agents/preferences.yaml` at the repository root. When the file, the key, or its value is absent or empty, the commit title is the bare title text. Never infer a format from `git log` or from earlier commits: Their subjects may follow another template, or none.

### The title text

The title text is the string that a template's `{title}` receives:

<!-- include: ../../_partials/title-voice.md / -->

### Rendering a template

Fill each token from the change:

<!-- include: ../../_partials/title-tokens.md / -->

`{ticket_ref}` is `project.ticket_ref_prefix` from `.agents/preferences.yaml`, which is empty when unset, followed by the identifier of the ticket that the task implements: `#42` under the prefix `#`. When the task does not name a ticket, `{ticket_ref}` is empty. `{scope}` and `{type}` follow from the sections below.

<!-- include: ../../_partials/title-optional-groups.md / -->

Under `[[{scope}|]{type}: ]{title}`, a feature in the `kb` workspace renders `kb|feat: Add the store-qualified wikilink`, and a breaking removal that does not name a scope renders `drop!: Remove the legacy API`.

## Scope

<!-- include: ../../_partials/scope-derivation.md / -->

A change's scope follows from the scopes of the paths that it touches:

<!-- include: ../../_partials/scope-values.md / -->

<!-- include: ../../_partials/scope-closest-fit.md / -->

## Work types

<!-- include: ../../_partials/work-type-list.md / -->

### Choosing a type

<!-- include: ../../_partials/work-type-choice.md / -->

<!-- include: ../../_partials/work-type-precedence.md / -->

## Commit body

<!-- include: ../../_partials/commit-body-rules.md / -->

## Pull-request title

Render the pull-request title from the template that `pr.title_format` sets, with the same title text and tokens as a commit title. When the key or its value is absent or empty, the pull-request title is the bare title text.

## Pull-request body

<!-- include: ../../_partials/pr-body-sections.md / -->

**The unwritten subject.** Every sentence of `## What` and every `## Details` bullet opens with a third-person verb, such as "Adds" or "Fixes", whose subject is the pull request and stays unwritten: "Adds the `--json` flag to `kb check`", never "This change adds the `--json` flag".

**What.** Write the lede as prose, never as a list: Its first sentence states what the change does, and a second or third sentence is added only for what the reader still needs in order to answer "what is this change about?"

**Details.** Group the outcomes under a `###` heading per work type, written as the type's emoji and label from the work-type list, such as `### 🎉 Features`, in the order of that list. Write one bullet per outcome rather than per edit, as one sentence that names in backticks the artifact that the reader uses. Prefix a breaking outcome with `🚨 **Breaking:**`, and nest under it a `Migration:` bullet that names in the imperative the edit that a consumer makes. Leave out how the change was produced, such as the branch's own steps, review mechanics, ticket numbers, and test runs.

## Writing

The rule on hard line breaks under "Body mechanics" governs the pull-request body as well as the commit body. Every sentence of both follows this rule:

<!-- include: ../../_partials/plain-speech.md / -->
