---
slug: williamthorsen-code-layout-preferences
description: 'Where code lives and what it is called: source layout, portable code, test and helper placement, file naming, and declaration order. Consult before creating a file or directory, before writing generic code that a package or another repository may already provide, before placing a test, helper, or fixture, and before ordering declarations in a module.'
delivery: [hook, skill]
version: '10'
---

# William Thorsen's code layout preferences

Where code lives and what it is called, at three scales: the directory tree, the file, and the declarations inside it.

## Source layout

Group source by role. A directory containing unrelated modules because they were added at the same time is not a grouping.

Never scaffold a flat `src/`; later readers would extend flatness as convention.

Worked examples, not a closed set:

- `clients/<library>/`: Code that talks to a third-party service or library or maps to its data shapes, one subdirectory per third party. Code that uses a client lives in a directory named for its domain, not under `clients/`.
- `portable/`: Generic code, potentially extractable into a package of its own; see [Portable code](#portable-code)
- Domain-grouped feature directories, such as `services/`, `pages/`, and `components/`, subdivided by feature as they grow

## Portable code

**Search first.** Before writing generic code, search the portable-code index with [`thor-repo portable search`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/README.md#usage). When a package matches, depend on the package. When a candidate matches, propose extracting it rather than writing a second copy.

**Destination by runtime.** Extracted code goes to the repository that serves its runtime:

- React and browser code: `williamthorsen/showroom`
- Universal code: the `williamthorsen/toolbelt` package whose domain fits
- Node code: `williamthorsen/toolbelt` for a library helper, and `williamthorsen/workshop` for a tool with a command of its own
- React Native code: not extracted until a second repository needs it

**The unit.** A unit of `portable/` is one of its top-level entries: a file, or a directory. Its main export has a doc description, because the search matches descriptions.

**What a unit may contain.** A unit imports only packages and other units of the same `portable/`, never other code of its repository. It does not hold domain-specific content.

## Tests

A `__tests__/` directory is next to the code that it covers, one per directory that contains tested code. Never roll a package's tests up into a single `src/__tests__/`.

A missing `__tests__/` sibling then signals uncovered code.

## Test helpers

Test helper code never belongs inside `__tests__/`, where it would go uncovered.

Helpers belong in a `test-utils/` directory, at the first tier that fits:

1. Beside the `__tests__/` that uses them, when only those tests do.
2. At the nearest common ancestor of the tests that import them, when several directories do.
3. In a private package of its own, once consumers span packages.

`test-utils/` is always a directory, never a single `test-utils.ts`, so that filenames name subjects rather than audience. One concern per file.

A helper reached through a `../../` path into a sibling module's `test-utils/` has outgrown its tier.

## Fixtures

Fixture **data** -- JSON, Markdown, sample sources, directory trees -- belongs in `__tests__/fixtures/`, so that one exemption covers tests and fixture data alike.

Fixture **builders** are code, and follow the test-helper rule above.

A deliberately-invalid input that a tool cannot parse takes a delimited `.malformed` marker in its name, so that lint and formatter configuration excludes it by an anchored glob. The marker means the parser cannot read the file, not that the content is wrong: An input that parses and violates a schema does not take the marker and stays covered.

## File naming

A file takes the name of its main export. A file without a single main export takes a kebab-case name describing its contents.

- `LaneCard.tsx` exports `LaneCard`
- `status-adapter.ts` exports the adapter's several functions

Components take PascalCase because their exports are PascalCase, so they do not need a framework exception.

Name a file for its subject, never for its audience. `test-utils.ts` names who reads it; `scaffolding.ts` names what it contains.

Unless instructed otherwise, keep a non-secret value, such as a path, a port, or a URL, out of `.env*` files, which agent sandboxes and secret-handling tools treat as secret by name. Put it in a config file with another stem, such as `settings.yaml`. When the value is machine-local, give that file a `.local` segment, such as `settings.local.yaml`, and gitignore it.

## Declaration order

Within a module:

1. **Exported tier first.** The production entry leads when the module has exactly one production-consumed export. Otherwise peers are alphabetized case-insensitively, with test-only exports sorting among the rest rather than forming a tier of their own.
2. **Helpers last**, inside a `// region | Helpers` block, alphabetized within it.

Determine this from the file alone, without cross-package import analysis.

In test files, module-level helpers go below the `describe` blocks, wrapped the same way. Module-level test data and constants may stay at the top.

## Section separators

Do not use multi-line boxed separators or rulered headings. They wrap awkwardly and add noise without adding information. Two forms replace them:

- **Inline heading**: The default for primary-content sections:

  ```ts
  // -- Canvas dimensions --
  ```

- **Region fold**: For supporting or collapsible blocks (helpers, types, styles, getters, type guards, sub-functions):

  ```ts
  // region | Helpers
  function findAgent(...) { ... }
  // endregion | Helpers
  ```

## Naming

Identifier naming (no obscure abbreviations, kind-bearing tails, unit-of-measure suffixes, time values named by their representation, verb-led function names, and when a boolean takes a prefix) and workspace package naming are specified in [naming conventions](../../skills/_data/naming-conventions.md).

## What binds only through configuration

State the directory names and the marker above in the project's own coverage and lint configuration; otherwise, they bind nothing.

Anchor those globs on a delimiter rather than on a bare substring, which over-matches by accident.
