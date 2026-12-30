---
name: kb-edit
description: 'Mutate an existing knowledge-base note via a single mechanical operation: bump updated-at, mark verified, replace tags, append a section, or supersede with another note'
user-invocable: true
---

# Edit an existing knowledge-base note

Apply a single mutation to a note that already exists in a knowledge base. A bundled helper does the mechanical work: It resolves the writable KB to which the note belongs, loads the note as a typed assertion record, runs alias canonicalization when relevant, applies the change, and writes it in the layout that the store has. You do the judgment work: Pick which operation fits the change, supply the new tags or body content, and decide when supersession is the right move.

The split is deliberate: The helper is narrow and mechanical; the operation choice is wide and judgment-driven. Treat the helper as a guardrail. It refuses to write into a KB marked `readonly: true`, refuses a note that does not parse as an assertion, and refuses to leave a half-finished supersede chain.

For new notes, use `kb-add`. For finding notes, use `kb-retrieve`. For periodic vault hygiene (broken wikilinks, stale verifications, tag drift), use `kb-curate`.

**Announce at start:** "Using kb-edit to {short description of the change}."

## Arguments

| Argument                    | Description                                                                                                                | Required |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| `<path>`                    | Absolute path of the note's file, as `kb-retrieve` reports it, or relative to the cwd. `--add-addressed-by` takes several. | Yes      |
| `--bump-updated`            | Set `updated-at` to now (UTC). Body unchanged.                                                                             | One op   |
| `--verify`                  | Set `verified-at` to now (UTC). Does **not** bump `updated-at`.                                                            | One op   |
| `--append`                  | Append the body read from stdin after a separating blank line, and bump `updated-at`.                                      | One op   |
| `--retag <list>`            | Replace `tags` with the comma-separated list. Canonicalizes; does **not** bump `updated-at`.                               | One op   |
| `--add-addressed-by <refs>` | Append comma-separated reference(s) to each target's `addressed-by` list; bumps `updated-at`.                              | One op   |
| `--supersede-with <p>`      | Record that `<p>` supersedes `<path>`. Bumps `updated-at` on each note that it writes.                                     | One op   |

The field names are those of a memex store. A legacy store names them `updated` and `last-verified`, and the helper writes the names that the store uses.

A value-bearing flag accepts both `--retag node,react` and `--retag=node,react`. Exactly one operation flag is required per invocation; combining two is rejected with `invalid-args`. The note body for `--append` is read from stdin to EOF; empty or whitespace-only stdin is rejected.

`--add-addressed-by` is the one multi-target operation: It accepts one or more `<path>` arguments and appends the same reference(s) to each note's `addressed-by` list. References are free-form (a KB wikilink or relative path, a commit SHA, a PR/issue ref, or a URL); they are stored verbatim and de-duplicated after any existing entries. A reference value that is empty or contains only separators is rejected with `invalid-args`. (Because the value is comma-separated, a reference that itself contains a comma, such as a rare URL, would be split; use one invocation per such reference. A reference that begins with `--` is otherwise read as the next flag, so pass it with the inline `--add-addressed-by=<ref>` form.)

### KB selection

The destination knowledge base is inferred by walking up from the note's directory for a `.kb/` folder. The helper does not accept a `--kb` override: The note's location is the selector, and a note outside any discoverable `.kb/` is refused with `missing-destination`. The helper refuses to write into a KB whose `kb.yaml` entry sets `readonly: true`, reporting `readonly-kb`.

<!-- include: ../../_partials/kb-standard-tags.md / -->

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

## Modes

- **Default mode**: Pick the operation, decide tags/body, present the proposed change to the user, run the helper after confirmation.
- **Auto mode (`--auto`)**: Pick the operation and supply inputs without asking. The agent never prompts in this mode.

The `--auto` flag is for you, not for the bundled helper; it controls whether you present the proposal for confirmation before invoking the helper.

## Operations: When to use each

- **`--bump-updated`**: A non-empirical edit to the note (rewording, restructuring, fact correction) in which the body change is made out of band and you want only to refresh `updated-at`. Rare on its own; mostly an audit-trail tool.
- **`--verify`**: You reran the note's instructions or re-confirmed its claims and they still hold. Use this for the "I just checked; still good" path. Does not bump `updated-at` because nothing about the content changed.
- **`--append`**: Add a section to an existing note. The helper writes the new content after the existing body with a separating blank line. Use for accumulating findings or extending a list.
- **`--retag`**: Replace the tag list wholesale (canonicalized through the KB's `.kb/tag-aliases.yaml`). Use when tags drift, when restructuring categories, or when remediating findings from `kb-curate`. Curatorial: It changes how a record is found, not what it asserts, so it leaves `updated-at` unchanged.
- **`--add-addressed-by`**: Record what addressed a problem by appending references to a record's recall-facing `addressed-by` list so that the response appears when the record is later recalled. Pass several target notes to link one response (a fix note, a PR, a commit) to all the incidents that it resolved in a single run.
- **`--supersede-with`**: Record that a new note replaces an old one. In a memex store, the helper sets the new record's `supersedes` to the old record's filename stem and leaves the old record unchanged. In a legacy store, it sets the new note's `supersedes` to the old note's path relative to the store, marks the old note with `superseded-by` and the `deprecated` tag, and writes both notes atomically (best-effort). `kb-retrieve` reports the old note as superseded in either layout. Use when a note is no longer canonical but should remain discoverable.

## Update semantics: Which operations bump `updated-at`

`updated-at` records the last _substantive_ change to a record (what it asserts, its body, or its lifecycle state). Operations that do not make such a change leave `updated-at` untouched. Classify each new operation against this rule deliberately rather than in isolation:

- **Bump `updated-at`** (substantive change): `--append` (body change), `--add-addressed-by` (records a response relation), and `--supersede-with` (lifecycle-state change). `--bump-updated` is the explicit escape hatch for an out-of-band edit made elsewhere.
- **Leave `updated-at` unchanged** (no substantive change): `--retag` (curatorial: Reorganizes findability only) and `--verify` (re-confirmation: Content is unchanged).

## Process

### 1. Pick the operation

Identify which single operation fits the change. If you have several distinct changes in mind (retag and append, say), make them in two separate invocations: The helper rejects combined flags.

### 2. Survey context with kb-retrieve when warranted

For `--retag` and `--supersede-with`, run `{skill:kb-retrieve}` for related notes first: A retag is often a vault-wide pattern change worth applying consistently, and a supersession needs the right successor identified.

### 3. Present the proposal (default mode)

In default mode, present the note path, the operation, and the operation-specific inputs (new tags, addition body, supersede target). Wait for confirmation or a redirect. In auto mode, skip this step.

### 4. Invoke the helper

`--bump-updated`, `--verify`, `--retag`, and `--supersede-with` do not read stdin:

```bash
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <path> --bump-updated
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <path> --verify
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <path> --retag "tag1,tag2"
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <old-path> --supersede-with <new-path>
```

`--add-addressed-by` appends to one or more notes; comma-separate multiple references, space-separate multiple target notes:

```bash
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <path> --add-addressed-by "[[how-to-avoid-x]]"
node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <event-1> <event-2> --add-addressed-by "[[how-to-avoid-x]],#789"
```

`--append` reads the new body from stdin. A heredoc keeps the addition legible without shell quoting and escaping:

```bash
cat <<'EOF' | node {harness_home_dir}/skills/kb-edit/kb-edit.mjs <path> --append
A new section appended to the existing body. The helper adds a separating
blank line and bumps `updated-at` to now (UTC).
EOF
```

### 5. Handle the result

The helper prints a JSON object to stdout. On success the payload contains `ok: true`, the resolved `kb`, the written `record`, and (for `--retag`) the `originalTags` / `canonicalTags` audit trail. `--supersede-with` returns `oldRecord` and `newRecord`. Each record is in `kb`'s layout-independent model in either layout: `title`, `createdAt`, `updatedAt`, `verifiedAt`, `tags`, `addressedBy`, `supersedes`, `body`, and `path` relative to the store's root, with every other field in `extra`.

`--add-addressed-by` returns a `results` array (one entry per target note, in the order supplied) instead of a single-note payload. Each entry has its own `ok`: A success entry has the written `record`, a failure entry has an `error` code and `message`. Its top-level `ok: true` means the batch ran (without a usage or system error), not that every record succeeded; inspect each `results[]` entry to see which notes were written and which failed, then re-run for the failures (the append de-duplicates, so re-running is safe).

On failure, `ok: false` plus a categorical `error` code:

| Code                       | What it means                                                                                                                                                                                      | What to do                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `invalid-args`             | Missing/extra flags, unknown flag, a second path for a single-target op, empty `--append` stdin, an empty `--add-addressed-by` reference list, or cross-KB supersede.                              | Correct the invocation. The message names the specific defect.                                    |
| `missing-destination`      | The note's path is not inside any discoverable `.kb/`.                                                                                                                                             | Confirm the path; the note may be outside a KB or the wrong path was supplied.                    |
| `note-not-found`           | The path does not name a file.                                                                                                                                                                     | Confirm the path. For `--supersede-with`, the _new_ path gets `supersede-target-missing` instead. |
| `note-parse`               | The note's frontmatter is malformed or does not satisfy the assertion contract (YAML error, missing block, or a missing/ill-typed field), or a memex store does not read the file as an assertion. | Repair the frontmatter manually; the helper rewrites a note only if it parses as an assertion.    |
| `validation`               | The edited record's rendered frontmatter did not re-parse as an assertion (a defensive guard; should not occur for a well-formed note).                                                            | Inspect `details.errors`; report the note, which was left unmodified.                             |
| `readonly-kb`              | The note resolves into a KB marked `readonly: true` in `kb.yaml`.                                                                                                                                  | Switch to a writable KB or update the registry entry intentionally.                               |
| `supersede-target-missing` | The `--supersede-with` target path does not exist.                                                                                                                                                 | Create the new note (use `kb-add`) before issuing the supersession.                               |
| `partial-supersede`        | In a legacy store, a `--supersede-with` write committed one side, and the rollback also failed.                                                                                                    | Inspect both paths in `details`; resolve the inconsistency manually before retrying.              |

System failures (out-of-disk, permission denied) print to stderr and exit non-zero. They are out of band and never appear as a structured `error` code.

## Completion

A mutated note at the reported path (for `--supersede-with`, the new note, and in a legacy store the old one as well; for `--add-addressed-by`, every successfully-written target) conforming to the assertion record contract, plus the canonicalization audit trail for `--retag` so that the user can verify which alias tags were rewritten.
