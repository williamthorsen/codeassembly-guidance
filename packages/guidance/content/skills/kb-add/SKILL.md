---
name: kb-add
description: Capture a new note into the knowledge base via agent-mediated classification with a confirm-by-default flow and an --auto escape hatch
user-invocable: true
---

# Capture a new knowledge-base note

Add a new note to the knowledge base. A bundled helper does the mechanical work: It resolves which knowledge base to write to, reports that base's declared structure, generates UTC dates, canonicalizes known-alias tags, composes a typed assertion record, writes it in the layout that the KB has under its assertions root (`records/assertions/`, or `content/assertions/` in a legacy KB, one not yet converted to the memex layout), and records the note's folder in the base's taxonomy. You do the judgment work: Pick the topic folder, the Diátaxis label, the title, and the tags; run `kb-retrieve` to find related notes; and compose the body, including cross-references when they aid comprehension.

The split is deliberate: The helper is narrow and mechanical; the classification and composition are wide and judgment-driven. Treat the helper as a guardrail (it never overwrites an existing record, and in a legacy KB it refuses a title that cannot be a filename), not as a classifier.

**Announce at start:** "Using kb-add to capture {short description of the note}."

## Arguments

| Argument               | Description                                                                                                                                                                               | Required |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `--auto`               | Skip the proposal step and record any domain that the write declares under `provisional:`. See [Modes](#modes).                                                                           | No       |
| `--diataxis`           | The note's Diátaxis label (e.g. `howto`, `concept`, `reference`, `tutorial`).                                                                                                             | No       |
| `--domain-description` | One-line description for a domain that the write declares. Takes prose, not a path; the path comes from `--folder`. Without it the domain is declared bare.                               | No       |
| `--folder`             | Topic subpath beneath the assertions root. The helper supplies the root, `records/assertions/` or `content/assertions/`; pass the topic only. Defaults to the root itself.                | No       |
| `--kb`                 | Knowledge base name, or `@default` for the registry default. Overrides `.kb/` discovery; the registry default is reachable only via `--kb @default`.                                      | No       |
| `--shared`             | Permit a write into a KB whose `visibility` is `shared`. See [Shared KBs](#shared-kbs).                                                                                                   | No       |
| `--sources`            | One URL or reference from which the note's knowledge came, written to the note's `sources` list per [Sources](#sources). Repeat the flag once per reference; it does not split on commas. | No       |
| `--survey`             | Report the destination's shape and exit. Takes `--kb` alone; writes nothing and does not read stdin. See [step 2](#2-survey-the-destination-kb).                                          | No       |
| `--tags`               | Comma-separated tag list. Known aliases are canonicalized at write time.                                                                                                                  | No       |
| `--title`              | The note title. A memex KB names the file `<slug>--<ULID>.md` after it; a legacy KB uses the title itself as the filename.                                                                | Yes      |

A value-bearing flag accepts both `--diataxis howto` and `--diataxis=howto`. The note body is read from stdin to EOF; an empty body is allowed when a stub note is appropriate.

### Sources

A URL becomes a `{url}` source in either layout. In a memex KB, a record reference, `<slug>--<ULID>` or `[[<slug>--<ULID>]]`, becomes a reference to that record, and any other value, such as `owner/repo#12`, becomes a `{ref}` source. A legacy KB lists every value as the string given.

### KB selection

By default the helper writes to the knowledge base discovered by walking up from the current directory for a `.kb/` folder. When the walk does not discover a `.kb/` and the caller does not pass `--kb`, the helper refuses to write rather than guessing a destination. `--kb <name>` names a specific entry from the merged `kb.yaml` registry and overrides discovery; `--kb @default` is the only way to reach the registry's `default_kb`. The chosen KB is shown in the proposal so that the user can redirect the write via `--kb` if it is wrong.

Choose the KB by the note's domain, as the KBs' declared scopes state. Each KB declares a `scope`, one sentence stating what belongs in it, in its `store.yaml`, or in `.kb/config.yaml` in a KB not yet converted to the memex layout, and declares a `kind` in `.kb/config.yaml`: `project` for a KB that serves one repository, named by its `repo`, or `domain` for a subject area. The survey reports the discovered KB's declaration and lists every registered KB with its own under `knowledgeBases`:

- Check the note against the discovered KB's `scope` too. Discovery names where you are working, not what the note is about: When another KB's scope fits the note better, redirect the write with `--kb <name>`.
- A `project` KB fits a note whose subject is that `repo`. The working directory's repository is evidence of the subject, not the subject itself: A lesson about general practice learned in one repository belongs in a `domain` KB.
- Skip a KB that is marked `readonly: true`; it refuses the write.
- Never infer a KB's scope from its name, its registry `description`, or its being `default_kb`.
- A KB marked `declared: false`, or one that reports a `configError`, has an unknown scope. When it is the discovered KB and no declared KB's scope fits the note better, keep the discovered KB, and say in the proposal that it does not declare a scope. Never redirect a note to an undeclared KB on your own judgment: Ask the user where the note belongs. In auto mode, report the note uncaptured with the reason, rather than redirect it.

### Shared KBs

A KB declares its `visibility` in the same file as its `scope`: `shared` for a KB published to collaborators, `private` otherwise; a KB that does not declare it counts as `private`. The helper refuses a write into a `shared` KB unless the invocation passes `--shared`, because a note published in that KB's history cannot be withdrawn.

Never pass `--shared` by habit. Read the note's title, tags, sources, and body as a collaborator would, and pass the flag only when they contain nothing unfit for that audience, such as a credential, a personal detail, or a workplace-internal fact. Otherwise, redirect the note to a private KB with `--kb <name>`, or report it uncaptured. When you cannot tell, do not pass the flag. In default mode, the user's confirmation of a proposal that names the KB as shared is the opt-in; in auto mode, the check is yours.

<!-- include: ../../_partials/kb-standard-tags.md / -->

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

## Modes

- **Default mode**: Gather context, propose placement and body, present the proposal to the user, write only after confirmation.
- **Auto mode (`--auto`)**: Gather context, pick the best inference, write silently. The agent never asks clarifying questions in this mode.

`--auto` does two jobs. It tells you to skip the proposal step, and it is passed through to the helper, which then records any domain that the write declares under `provisional:` rather than `domains:`; an unconfirmed placement is by definition unreviewed, and the taxonomy should say so.

## Placement

The declared taxonomy is the primary placement signal; the folders found on disk by the survey corroborate it. A folder containing notes outside every declared domain is drift: Report it rather than quietly writing another note into it.

Treat the taxonomy as a strong prior, not a hard constraint. When a note's topic is in the long tail, rely on the tags for retrieval and place the note in the nearest domain that genuinely fits; do not force it into an ill-fitting folder to avoid proposing a new one, and do not create a domain per note.

A new domain is warranted by intent, not by note count: Propose one when the user means to keep that domain, however few notes it will contain. Name it to match the form of the domains reported by the survey, since the name is durable structure that later captures reuse. In auto mode, do not create a top-level domain: A new top-level domain changes the structure of the base and needs confirmation.

Folders serve human browsing and tags serve machine retrieval, so a folder name that restates a tag is expected rather than redundant. Do not contort either list to keep them orthogonal.

When two declared domains both fit, prefer the reviewed one: A domain reported with `provisional: true` was declared but never reviewed, and adding to it enlarges an unreviewed domain.

## Process

### 1. Gather context

Read the note content from the conversation or, if the user pointed to one, from a file. Identify the topic, the intent (procedural vs explanatory vs reference-style), and any obvious entities (libraries, tools, concepts).

### 2. Survey the destination KB

Run the helper in survey mode, passing the same `--kb` that the write will use:

```bash
node {harness_home_dir}/skills/kb-add/kb-add.mjs --survey [--kb <name>]
```

It reports:

- `kb`: The knowledge base to which the write will resolve, by the same rules.
- `scope`, `kind`, `repo`, and `declared`: What that KB declares it is for; `declared` is false unless the declaration is complete.
- `knowledgeBases`: Every registered KB with its `name`, `path`, `readonly` flag, and the same declaration fields, plus a `configError` when its config could not be read. Choose among them per [KB selection](#kb-selection); the resolved KB is the entry whose `path` matches `kb.path`.
- `taxonomyPath`: The `.kb/taxonomy.yaml` from which the domains came.
- `visibility`: `shared` or `private`; a write into a `shared` KB needs `--shared`, per [Shared KBs](#shared-kbs).
- `domains`: Each declared domain with its `description`, its `provisional` flag, and the `noteCount` at or beneath it.
- `undeclaredFolders`: Folders containing notes outside every declared domain.

Then read a representative sample of notes from the folder most likely to fit the new note's topic. The survey does not read any note bodies, so the sample, not the survey, reveals the title conventions and the live tag vocabulary already in use.

### 3. Cross-reference via kb-retrieve

Invoke the `{skill:kb-retrieve}` skill on the note's topic terms. Read the top-ranked candidates; they are the inputs for your cross-referencing decisions in step 5. This step is mandatory in both default and auto modes: The proposal should always either embed cross-references or explicitly note that none are warranted.

### 4. Classify

Pick the placement and metadata:

- **Folder**: A topic subpath under the assertions root, chosen per [Placement](#placement) (a declared domain when one fits, a new one when the topic is genuinely new to the KB).
- **Diátaxis label**: The note's Diátaxis classification (the default vocabulary is `howto`, `concept`, `reference`, `tutorial`).
- **Title**: A concise, descriptive title. For `diataxis: howto`, propose imperative-led titles ("Configure pnpm workspaces") not interrogative ones ("How do I configure pnpm workspaces?"). In a legacy KB the title is also the filename; keep it within a sane length and avoid filesystem-hostile characters.
- **Tags**: Topic and category tags drawn from existing tag vocabulary when possible. Known aliases will be canonicalized at write time by the helper.
- **Sources**: The URLs or references from which the note's knowledge came, such as a documentation page, an issue, a pull request, or another record. Pass each with its own `--sources`. Omit the flag when the knowledge did not come from a source that a reader could consult.

### 5. Compose the body

Write the note body. Embed cross-references inline when the reference contributes at the point of mention; group tangential references under a `## See also` heading at the end. Prefer file-relative or KB-relative links.

### 6. Present the proposal (default mode)

In default mode, present the proposed KB, folder, Diátaxis label, title, tags, sources, and body to the user. Name the KB's declared scope, so that the user can see what the choice of KB was measured against. Name the domain that the folder matched, that domain's description, and the taxonomy file from which they came, so that the user can see what the placement was measured against. When the folder is a new domain, name it as new and propose the description that you will pass as `--domain-description`. When the survey reported an undeclared folder relevant to the choice, say so. When the survey reported `visibility: shared`, say that the KB is shared and that confirming the proposal writes into it with `--shared`. Wait for confirmation or a redirect. In auto mode, skip this step.

<!-- include: ../_partials/action-items.md / -->

### 7. Invoke the helper

Pipe the composed body to the bundled helper. A heredoc keeps multi-line bodies legible without the quoting and escaping that `echo "$BODY"` requires once the note contains backticks, blank lines, or shell metacharacters:

```bash
cat <<'EOF' | node {harness_home_dir}/skills/kb-add/kb-add.mjs \
  --diataxis <label> --title "<title>" \
  [--kb <name>] [--folder <topic-subpath>] \
  [--tags <comma,separated>] [--sources <ref>]... [--domain-description "<description>"] \
  [--auto] [--shared]
<note body, may span multiple lines and contain any characters>
EOF
```

A worked example:

```bash
cat <<'EOF' | node {harness_home_dir}/skills/kb-add/kb-add.mjs \
  --diataxis howto --title "Configure pnpm workspaces" \
  --folder engineering/tooling --tags "pnpm,workspaces" \
  --sources https://pnpm.io/workspaces
Configure pnpm workspaces by adding a `pnpm-workspace.yaml` at the repo
root that lists each package directory under `packages:`.
EOF
```

The helper prints a JSON object to stdout:

- `ok: true` with `path`, the written file's absolute path, `kb`, `record`, `originalTags`, `canonicalTags`, and `placement` on success. The `record` is in `kb`'s layout-independent model in either layout: `title`, `createdAt`, `updatedAt`, `verifiedAt`, `tags`, `addressedBy`, `sources`, `body`, `id` in a memex KB, and `path` relative to the KB's root, with every other field, such as `diataxis`, in `extra`.
- `ok: false` with `error`, `message`, and optional `details` on a recoverable failure.

### 8. Handle the result

On `ok: true`, report the written path and the canonicalization audit trail. When `canonicalTags` differs from `originalTags`, report which tags were canonicalized so that the user can confirm the change matches their intent.

Then report the placement:

- `placement.domain` names the domain that contains the note. A `null` value means the note was written to the assertions root, not under any domain, and outside the scope of the taxonomy rules; say so, and offer to move it under a domain.
- `placement.added` lists the domains declared by this capture, each with the block in which it was declared. Name them, and flag every one with `provisional: true` as awaiting review.
- `placement.warning` means the note was written but its folder could not be declared. Report the message; `kb check` will report the folder as `taxonomy.undeclared` on its next run.
- An absent `placement` means the store does not contain a `.kb/taxonomy.yaml` and so has not adopted a taxonomy. Nothing was declared, and nothing is wrong.

In auto mode, the user learns of an undeclared folder found by the survey from the completion report; include it there.

On `ok: false`, act on the `error` code:

- `no-kb-resolvable`: The explicit `--kb <name>` did not match any entry in the `kb.yaml` registry. Report the message and propose the KB from `details.knowledgeBases` whose scope fits the note, per [KB selection](#kb-selection) (or, in auto mode, fail visibly with the categorical reason).
- `missing-destination`: The helper did not discover a `.kb/`, and the invocation did not pass `--kb`. Propose the KB from `details.knowledgeBases` whose scope fits the note, per [KB selection](#kb-selection), and ask the user to confirm it (or, in auto mode, fail visibly with the categorical reason).
- `no-default`: `--kb @default` was given but `kb.yaml` does not configure a `default_kb`. Report the message, and propose the KB from `details.knowledgeBases` whose scope fits the note, per [KB selection](#kb-selection).
- `readonly-kb`: The resolved KB is marked `readonly: true` in `kb.yaml`, so the write was refused. Report the message; have the user choose a writable KB with `--kb <name>`.
- `shared-kb`: The resolved KB is shared and the invocation did not pass `--shared`. Act per [Shared KBs](#shared-kbs).
- `invalid-args` / `invalid-title`: Report the helper's message and propose a corrected invocation. Only a legacy KB returns `invalid-title`, for a title that cannot be a filename.
- `invalid-config`: A survey found a malformed `store.yaml`, `.kb/config.yaml`, or `.kb/taxonomy.yaml`, or a write found a malformed `store.yaml` or `.kb/config.yaml` and refused because the KB's visibility is unknown. The message names the file; report it and have the user repair it before capturing.
- `collision`: In a legacy KB, a note with that title already exists in the folder; a memex KB does not return it, because its filenames include an id. Decide whether to re-title, append the new material to the existing note (read it first, then write a follow-up edit), or abort.

## Completion

A written note at the reported path, in the layout that the KB has, plus the canonicalization audit trail so that the user can verify which alias tags were rewritten, and the domain under which the note was placed along with any domain declared by the capture.
