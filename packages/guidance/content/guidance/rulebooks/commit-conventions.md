---
slug: commit-conventions
description: Commit title and body conventions, the work-type taxonomy, and branch naming. Consult before writing a commit message or naming a branch.
delivery: skill
version: '13'
---

# Git commit conventions

A commit on the default branch is extracted into the changelog and, for release-notes-contributing work types, into release notes. Under a squash merge that is the merge commit alone, whose body `merge-pr` composes from the pull request's `## What`; the branch commits collapsed by a squash do not appear in any changelog or release notes. A branch commit is input to `summarize-change`'s entry drafter instead, which reads the branch's commit log alongside the diff to answer what changed. Write with that reader in mind.

## Commit metadata

- `WORK_TYPE` describes the category of work (see [`work-types.json`](../../skills/_data/work-types.json)).

## Commit title

Voice, length, content discipline, and the ticket-reference rule are stated in [`title-voice.md`](../../skills/_data/title-voice.md), which governs the authored string across every surface into which it is rendered. Three rules are commit-specific:

- Render via `describe-change.mjs`; see [`title-templates.md`](../../skills/_data/title-templates.md) for the full template syntax, supported tokens, and rendering pipeline.
- Take the title's format from the configured `commit.title_format` alone. When that template is empty or unset, the title is the bare title text. Never infer a format from `git log` or from other commits: The default branch's subjects are squash-merge titles rendered by `merge.title_format`, and earlier branch commits may have been written by hand. A rendered title that differs from earlier commits is not a defect.
- Mark breaking changes by appending `!` to the work type: `agents|feat!: Remove deprecated API`. See [Breaking changes](#breaking-changes) below for which types are eligible.

## Ticket ID

The branch name records the ticket. Include the ID at the end of the commit body only if the branch covers more than one ticket (rare).

## Commit body

<!-- include: ../../_partials/commit-body-rules.md / -->

## Changes touching multiple scopes

For the structural scope values (`root`, `*`, workspace name), see "Scope values" in [`title-templates.md`](../../skills/_data/title-templates.md).

<!-- include: ../../_partials/scope-closest-fit.md / -->

## Branch naming

Branch names follow `{ticket}/{description}`. `_` is interchangeable with `/` as a separator. See [`branch-format.md`](../../skills/_data/branch-format.md) for the full specification.

## Work types reference

[`work-types.json`](../../skills/_data/work-types.json) is the canonical taxonomy, from which this list is generated.

<!-- include: ../../_partials/work-type-list.md / -->

<!-- include: ../../_partials/work-type-choice.md / -->

### Precedence

A type's description is its entry in `work-types.json`.

<!-- include: ../../_partials/work-type-precedence.md / -->

### Breaking changes

Whether a commit can take a breaking-change marker (`!`, e.g., `feat!`, `drop!`) is set per-type by the `breakingPolicy` field in `work-types.json`:

- **`optional`**: `feat`, `drop`, `fix`, `sec`, `perf`. Any of these can break consumers, and the marker records when one does. A removal breaks consumers only when the removed surface was published, a fix can break consumers who relied on the defective behavior, and a performance change can break a contract to achieve its gain.
- **`forbidden`**: `deprecate` and every internal- and process-tier type. Deprecating a surface keeps it working, and removing it is a `drop`. Internal- and process-tier work does not face consumers; a change that breaks consumers faces them and therefore takes a public-tier type.
