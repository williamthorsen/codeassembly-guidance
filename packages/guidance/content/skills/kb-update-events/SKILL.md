---
name: kb-update-events
description: Edit existing observations in the knowledge store (mark one or more observations addressed-by a reference, add tags to them, retag them, or set their impact) in a single batch invocation. The curatorial mutable set only; substantive content is edited via `capture-event --amend`.
user-invocable: true
---

# Update existing observations

Apply one mutation to one or more existing observation records in a single invocation. A bundled helper does the mechanical work: It resolves the store by name, reads each id's observation through `@williamthorsen/kb`, applies the operation, and writes the changed fields back through `@williamthorsen/kb` in the layout that the store has, which validates the record and writes it atomically. You supply the store, the operation, and the observation ids.

The operation surface is the **curatorial mutable set** only: `addressed-by` (mark an observation as addressed by a reference), `tags` (add tags, or retag), and `impact` (set the impact rating). These are curatorial annotations; none of them writes a timestamp. Impact is a subjective assessment that may legitimately change, which is why it belongs to the mutable set rather than to the substantive fields. They are not substantive edits: To change an observation's `title` or body, use `capture-event --amend`. For new observations, use `capture-event`. For editing assertions, use `kb-edit`.

**Announce at start:** "Using kb-update-events to {mark|tag|retag|rate} {N} observation(s)."

## Arguments

| Argument                    | Description                                                                                         | Required |
| --------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| `--store`                   | Registry name, `@default` for the `default_kb`, or `@feedback` for the `feedback_kb`.               | Yes      |
| `--add-addressed-by <refs>` | Append comma-separated reference(s) to each observation's `addressed-by` list.                      | One op   |
| `--add-tag <list>`          | Append the comma-separated tags to each observation's `tags`, keeping the existing ones.            | One op   |
| `--retag <list>`            | Replace each observation's `tags` with the comma-separated list.                                    | One op   |
| `--set-impact <level>`      | Set each observation's `impact` to `low`, `medium`, `high`, or `critical`, replacing any prior one. | One op   |
| `<event-id>`                | One or more observation ids, each the record's ULID.                                                | Yes      |

A value-bearing flag accepts both `--retag fix,observation` and `--retag=fix,observation`. Exactly one operation flag is required per invocation; combining more than one is rejected with `invalid-args`. `--add-tag` and `--retag` canonicalize through the store's tag aliases. `--add-tag` canonicalizes only the tags that it adds and leaves an observation whose tags already include all of them untouched, which makes it the operation for applying one tag across observations whose tags differ; `--retag` replaces the whole set and canonicalizes all of it. `--help` prints the helper's usage. References are free-form (a KB wikilink or relative path, a commit SHA, a PR/issue ref, or a URL); they are stored verbatim and de-duplicated after any existing entries. A reference that begins with `--` is otherwise read as the next flag, so pass it with the inline `--add-addressed-by=<ref>` form.

### Store selection

`--store` is required: Every edit names its store. The helper resolves the store by registry name only and never walks the working directory for a `.kb/` folder. The store, and the `default_kb` and `feedback_kb` that `@default` and `@feedback` name, are read from the user registries, `~/.agents/kb.yaml` and `~/.agents/kb.local.yaml`, and never from a project's `.agents/kb.yaml`; a store that only this machine has is registered in `~/.agents/kb.local.yaml`. Pass `--store <name>` for a named store, `--store @default` for the registry's `default_kb`, or `--store @feedback` for its `feedback_kb`. The helper refuses an edit that omits `--store`, with an error that lists the registered stores.

<!-- include: ../../_partials/kb-standard-tags.md / -->

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

## Process

### 1. Gather the observation ids

Collect the ids of the observations to edit (typically from a prior recall). Each id is the record's ULID: its `id` field, and in the legacy layout also the filename stem under `content/events/`.

### 2. Invoke the helper

```bash
node {harness_home_dir}/skills/kb-update-events/kb-update-events.mjs \
  --store <name|@default|@feedback> \
  --add-addressed-by <ref[,ref...]> \
  <event-id> [<event-id> ...]
```

Use `--add-tag <tag[,tag...]>`, `--retag <tag[,tag...]>`, or `--set-impact <level>` in place of `--add-addressed-by` for those operations.

The helper prints a JSON object to stdout:

- `ok: true` with `operation`, `store`, and a `results` array (one entry per id, in order). Each entry is either `{ ok: true, id, path }` or `{ ok: false, id, error, message }`.
- `ok: false` with `error` and `message` on an invocation-level failure (nothing was written).

### 3. Handle the result

On `ok: true`, report the outcome for each id. A per-id `error` is one of:

- `invalid-id`: The id is not a bare filename stem (contains a path separator). Correct the id.
- `not-found`: The store does not contain an observation with the id. Confirm the id and store.
- `parse`: The id's record file is not a valid observation. Inspect it.
- `validation`: The edited record failed validation (unexpected); report the message.

On `ok: false`, act on the `error` code:

- `invalid-args`: Report the message and propose a corrected invocation.
- `missing-store`: `--store` was omitted; the message lists the registered stores.
- `store-not-registered`: The named store is not in the user registries.
- `readonly-store`: The store is marked readonly; edits are refused.
- `no-default-store`: `--store @default` was given but the user registries do not configure a `default_kb`.
- `no-feedback-store`: `--store @feedback` was given but the user registries do not configure a `feedback_kb`.

## Completion

Each named observation updated in place and validated, written atomically, or left untouched when the operation changes nothing. A mixed batch is partial by design: The helper writes the observations that succeed and reports the ids that fail, leaving those untouched. These `addressed-by`, `tags`, and `impact` annotations are curatorial; make substantive content edits with `capture-event --amend`.
