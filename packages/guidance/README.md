<!-- readme-type: content -->

# codeassembly-guidance

The CodeAssembly library of agent guidance: rulebooks, skills, and subagents for coding harnesses, which the [`codeassembly`](https://github.com/williamthorsen/codeassembly/blob/main/packages/agents/README.md) CLI deploys into Claude Code and Rovo Dev.

<!-- section:release-notes --><!-- /section:release-notes -->

## Using the library

A declaration names the library as a source and selects artifacts from it, usually through a collection. For the home harness directories, clone the repository and declare its content directory in `~/.agents/codeassembly.yaml`:

```yaml
sources:
  - name: codeassembly-guidance
    path: ~/repos/codeassembly-guidance/packages/guidance/content
collections:
  use:
    - recommended
```

Then run `codeassembly install` and `codeassembly sync --global`. A project declares the same in its own `.agents/codeassembly.yaml` and runs `codeassembly sync`. [Project declaration](https://github.com/williamthorsen/codeassembly/blob/main/packages/agents/docs/project-declaration.md) documents the declaration format.

### Working in a client's repository

The `client-engagement` collection is opt-in: It deploys the `engagement-conduct` rulebook, which states how an agent conducts itself in a repository that belongs to a client, and nothing else declares it. The clone declares it in its machine-local `.agents/codeassembly.local.yaml`, so that the client's tracked files stay unchanged. A project declaration does not inherit the sources of the user's declarations, so the clone's file also declares the source that provides the collection.

The standalone `prepare-client-clone` skill writes that declaration, copying the source from the user's own declarations, along with Claude Code deny rules, a sandbox grant, and a binding to the engagement's knowledge base, and excludes each file through `.git/info/exclude`. Run it from outside the clone, before the first session in it, and again when the clone's scripts change; [its `SKILL.md`](content/skills/prepare-client-clone/SKILL.md) states the steps. The rulebook states conduct, and the harness loads it beside the client's own guidance without ranking the two. Enforcement is the harness's deny rules and read-only credentials.

### Developer profile

The shared agent instructions ("Facts about the developer") direct an agent to treat a `developer-profile` rulebook as the premises of its evaluations. The library does not ship one: Each user writes their own at `guidance/rulebooks/developer-profile.md` in a private content source that their `~/.agents/codeassembly.yaml` declares, and selects it under `rulebooks.use`. [Ambient delivery](content/guidance/README.md#ambient-delivery-harness-regions) describes how `sync --global` delivers such a source's rulebooks.

```markdown
---
slug: developer-profile
description: Facts about the developer that change an evaluation.
delivery: ambient
---

# Developer profile

- Employer: ...
- Role and team: ...
```

Give the profile only facts about who the developer is that change an evaluation, such as the employer, the role and team, first-party access to systems, and constraints such as confidentiality and side-project IP. How the developer wants an agent to work belongs in a preference rulebook instead. Every session loads the profile, so each line in it costs context in every session.

## What the content contains

`content/` is a content root, laid out as the `codeassembly` tool expects:

| Directory      | Contains                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `collections/` | Named sets of artifacts, each of which states in its body what its membership claims             |
| `guidance/`    | Rulebooks, and the harness guidance templates that `install` deploys                             |
| `skills/`      | Skills, and the support files under `skills/_data/` that they read at runtime                    |
| `subagents/`   | Subagent definitions                                                                             |
| `scripts/`     | Shell scripts and helper bundles that `install` deploys into each harness's `scripts/` directory |
| `_partials/`   | Text that the expander inlines into several artifacts at deploy time                             |

## Adding or changing content

The `codeassembly-content-specification` rulebook ([`content/guidance/rulebooks/codeassembly-content-specification.md`](content/guidance/rulebooks/codeassembly-content-specification.md)) is the authoring contract: frontmatter fields, dependencies, invocation tokens, and naming. [`_partials/README.md`](content/_partials/README.md) covers shared text.

A skill that needs more than a few lines of shell runs a TypeScript helper. Its source lives under `src/`, `content/codeassembly-content.yaml` declares it, and `codeassembly bundle-helpers` builds it into a tracked `.mjs` bundle beside the skill. Commit a helper's source change together with its rebuilt bundle.

The package's `check` runs the tests, then `codeassembly validate` and `codeassembly bundle-helpers --check`, which fail on content that would be deployed to a consumer broken and on a bundle that is stale.

## Preferences

Agent behavior is configured through `.agents/preferences.yaml` files. The resolution cascade is:

1. **Project**: `.agents/preferences.yaml` in the repository root (committed, shared with team)
2. **Global**: `~/.agents/preferences.yaml` in the user's home directory (personal defaults)
3. **Default**: built-in fallback (documented per key in [Preferences](docs/preferences.md))

Project-level values take precedence over global, key by key within each section: A project `ticket` section that sets only `title_format` keeps the global `ticket.base_url`. A map-valued key inside a section, such as `artifacts.paths` or `repository.default_remote`, is one value, which a project value replaces whole. An explicitly empty value at the project level (e.g., `title_format: ''`) overrides a non-empty global value.

The package publishes a JSON Schema for the file; [Schemas](docs/schemas.md) gives its identifier and versioning. To validate preferences files in a repository's own checks, install this package and run its bin on them; [Validation](docs/preferences.md#validation) states its options and rules.

```sh
codeassembly-validate-preferences --strict .agents/preferences.yaml
```

## Skill files

The package exports one skill's `SKILL.md`, which is self-contained and can be served as a download:

```ts
import skill from 'codeassembly-guidance/skills/convert-agent-prompt/SKILL.md?raw';
```

The `?raw` query is Vite's; under Node, resolve the specifier to a path and read the file. Nothing else under `content/` is exported.

## Helper reference

- [Prose sweep helper](docs/revise-prose-helper.md): the sweep that the `revise-prose` skill runs.
- [Backlog sweep helper](docs/groom-backlog-helper.md): the helper that the `groom-backlog` skill runs.
- [Next-ticket helper](docs/pull-from-backlog-helper.md): the helper that the `pull-from-backlog` skill runs.
- [Prototype index helper](docs/index-prototypes-helper.md): the helper that the `index-prototypes` skill runs.
- [Guidance streamlining helper](docs/streamline-guidance-helper.md): the helper that the `streamline-guidance` skill runs.
- [Findings triage helper](docs/triage-spike-findings-helper.md): the helper that the `triage-spike-findings` skill runs.
- [Code-health helper](content/skills/_data/code-health/helper.md): the helper that the `assess-code-health` skill runs.
- [Security-review helper](content/skills/_data/security-review/helper.md): the helper that the `assess-security` skill runs.
- [Customer-insights helper](content/skills/_data/customer-insights/helper.md): the helper that the `assess-customer-insights` skill runs.
- [Usability report helper](content/skills/_data/usability/helper.md): the helper that writes a usability report file's skeleton, appends stage records to it, validates a report file, and renders it as the detailed report page, as the client report, or as the prototype drawer.
- [Security retest design](content/skills/_data/security-review/retest-design.md): how a review and its retests record their findings and rulings, and derive each finding's status.
- [Performance helper](content/skills/_data/performance/helper.md): the helper that the `analyze-performance` skill runs.
- [Feedback triage helpers](docs/triage-feedback-helper.md): the helpers that the `triage-feedback` skill runs.
- [Feedback curation helper](docs/curate-feedback-helper.md): the helper that the `curate-feedback` skill runs.
- [External-operation helper](docs/record-external-operation-helper.md): the helper that the `record-external-operation` skill runs.
