---
name: capture-event
description: 'Capture an observation into the shared knowledge substrate. Use when noticing something worth recording for later recall: a behavior, a pattern, a refinement, a surprising API surface, a workaround, or a problem that you hit and resolved. A fast pure append, without a survey, recall, or dedup.'
user-invocable: true
---

# Capture an observation

Append an observation record to the shared knowledge substrate, or amend an existing one. A bundled helper does the mechanical work: It resolves the store by name, auto-fills the record's context (a ULID `id`, the capture timestamp, the working directory, and a best-effort `session` and `repo`), and writes the record through `@williamthorsen/kb` in the layout that the store has, which validates the record's required fields and writes it atomically. You supply the summary, which becomes the record's `title`, and the body.

This is a pure append. Unlike `kb-add`, it does not run a survey, `kb-retrieve` cross-referencing, or dedup. The point is to capture the observation cheaply and move on; a later pass recalls and triages the record via `kb-retrieve`.

**Announce at start:** "Using capture-event to record this observation."

## When to capture

Capture anything worth recalling later: a behavior, a pattern, a refinement, a surprising API surface, a workaround. Problem→solution and pattern-plus-refinement are useful shapes, but an observation does not need a shape; do not force it into a template.

A **solved-problem episode**, a problem that you hit and resolved, is worth tagging so that you can recall past fixes as a group: Capture it with `--tags fix` (plus any topical tags), putting the problem and its resolution in the body. The `fix` tag lets you recall past fixes together later.

A **skill-caused mistake**, an error that a clearer skill definition would have prevented, is worth tagging the same way: Capture it with `--tags mistake` and `--skill <skill-at-fault>`, putting what went wrong and what the skill should have said in the body. The `mistake` tag lets you recall skill mistakes as a group when deciding which skills to revise.

## Arguments

| Argument    | Description                                                                                              | Required |
| ----------- | -------------------------------------------------------------------------------------------------------- | -------- |
| `--summary` | A human-readable one-line summary; becomes the record's `title`, its label on recall.                    | Yes      |
| `--store`   | Registry name, `@default` for the `default_kb`, or `@feedback` for the `feedback_kb`.                    | Yes      |
| `--skill`   | The skill to which the observation relates.                                                              | No       |
| `--model`   | The model identifier in play.                                                                            | No       |
| `--harness` | The agent platform (`claude`, `rovo`); install-injected. Keep as-is.                                     | Injected |
| `--tags`    | Comma-separated tag list.                                                                                | No       |
| `--impact`  | Impact rating: one of `low`, `medium`, `high`, `critical`. Omit to leave unrated.                        | No       |
| `--amend`   | Id of an existing observation to rewrite in place instead of capturing a new one.                        | No       |
| `--shared`  | Permit a fresh capture into a store whose `visibility` is `shared`. See [Shared stores](#shared-stores). | No       |

A value-bearing flag accepts both `--summary text` and `--summary=text`. The record's body is read from stdin to EOF; an empty body is allowed.

### Auto-filled vs agent-supplied

- **Auto-filled by the helper:** `record-type` (`observation`), `id` (ULID), `created-at`, `cwd`, `session` (`CLAUDE_CODE_SESSION_ID`, best-effort; omitted silently on a harness that does not expose a session id), and `repo` (the `owner/name` git remote at `cwd`, best-effort; omitted silently when the helper cannot resolve a remote at `cwd`). A store in the legacy layout names these fields `recordType` (`event`) and `captured-at`, and the `title` `summary`.
- **Template-injected:** `harness`. `codeassembly` writes the agent platform (`claude` or `rovo`) into the `--harness` flag when it installs this skill. Unlike `model`, which varies per session and is self-reported, the harness is fixed at install time; keep the injected `--harness` flag verbatim rather than filling in a value yourself.
- **Agent-supplied:** the `title` (from `--summary`), the optional `skill`/`model`/`tags`/`impact`, and the body.

### Store selection

`--store` is required: Every capture names its destination. The helper resolves the store by registry name only. It never walks the working directory for a `.kb/` folder, so a capture goes to the named store and never to a project-local KB near which it happened to be invoked. The store, and the `default_kb` and `feedback_kb` that `@default` and `@feedback` name, are read from the user registries, `~/.agents/kb.yaml` and `~/.agents/kb.local.yaml`, and never from a project's `.agents/kb.yaml`, which a tracked file in any clone could point elsewhere; a store that only this machine has is registered in `~/.agents/kb.local.yaml`. The helper refuses a capture that omits `--store`, with an error that lists the registered stores, rather than defaulting silently.

Choose the destination deliberately. When the lesson is specific to a project, pass that project's KB with `--store <name>`. Only when the lesson is environment-level, meaning an observation or refinement that applies across every project in the current environment, send it to the registry's `default_kb` by passing `--store @default`. Selecting the default is an explicit act, not what happens when the flag is forgotten.

A caller whose destination is a configured role rather than a per-lesson judgment passes that role's sentinel: `--store @feedback` sends a record to the registry's `feedback_kb`, the KB that receives feedback about agent guidance.

### Shared stores

A store declares its `visibility` in its `store.yaml`, or in `.kb/config.yaml` in a store not yet converted to the memex layout: `shared` for a store published to collaborators, `private` otherwise; a store that does not declare it counts as `private`. The helper refuses a fresh capture into a `shared` store unless the invocation passes `--shared`, because a record published in that store's history cannot be withdrawn.

Never pass `--shared` by habit. On a `shared-store` refusal, read the record's title and body as a collaborator would: Retry with `--shared` only when they contain nothing unfit for that audience, such as a credential, a personal detail, or a workplace-internal fact. Otherwise, capture into a private store, or report the observation uncaptured. When you cannot tell, do not pass the flag. `--amend` is exempt, because it rewrites an observation already in the named store.

### Amending an observation

`--amend <id>` rewrites an existing capture in place (for example, an observation that a `capture-feedback` pass got wrong). Prefer amending over capturing a near-duplicate. Amend always rewrites the `title` and the body from the invocation. It overwrites `--skill`, `--model`, `--tags`, or `--impact` only when you pass that flag; any that you omit keep their existing value, as do the provenance fields (`id`, `created-at`, `session`, `cwd`, `repo`, `harness`) and any `addressed-by` marks. Amend never renames the record's file. To clear a curatorial field rather than edit content, use its `kb-update-events` mutator.

Amend is a plain in-place edit and does not consult push state. To correct an observation that may already have been shared, prefer appending a supersession with `kb-update-events --add-addressed-by` over rewriting it, so that the correction becomes a new record rather than a change to history.

<!-- include: ../../_partials/kb-standard-tags.md / -->

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

- **A user registry naming the store**: The helper resolves `--store` through `~/.agents/kb.yaml` merged with `~/.agents/kb.local.yaml`, per the "Merge semantics" section of the `@williamthorsen/kb` README, and does not read a project's `.agents/kb.yaml`. When the user registries do not declare the named store, every capture is refused rather than written somewhere else.

## Process

### 1. Compose the summary and body

Write a one-line `--summary` that reads well on its own (it is the record's recall label). Put the detail (context, the problem and its resolution, the pattern and its refinement) in the body on stdin. Capture enough context that the observation is intelligible months later without the surrounding conversation.

Optionally rate `--impact` (`low`, `medium`, `high`, or `critical`): your subjective read of how much addressing the observation matters, which applies equally to a bug and to a beneficial change. Omit it when you do not have a clear read; an unrated observation is left for a later triage pass. The rating is revisable later with `kb-update-events`.

### 2. Invoke the helper

Pipe the body to the bundled helper. A heredoc keeps multi-line bodies legible:

```bash
cat <<'EOF' | node {harness_home_dir}/skills/capture-event/capture-event.mjs \
  --summary "<one-line summary>" \
  --store <name|@default|@feedback> \
  --harness {harness_id} \
  [--skill <skill>] [--model <model>] [--tags <comma,separated>] [--impact <level>] [--shared]
<body, may span multiple lines and contain any characters>
EOF
```

The helper prints a JSON object to stdout:

- `ok: true` with `id`, `capturedAt`, `path`, `store` on success.
- `ok: false` with `error`, `message`, and optional `errors` on a recoverable failure.

### 3. Handle the result

On `ok: true`, report the captured `id` and `path`.

On `ok: false`, handle the `error` code as follows:

- `invalid-args`: Report the helper's message and propose a corrected invocation.
- `missing-store`: `--store` was omitted. Re-run with `--store <name>` for the KB named by the user, or `--store @default` for an environment-level lesson; the message lists the registered stores.
- `store-not-registered`: The named store is not in the user registries. Confirm the store name or register it.
- `readonly-store`: The store is marked readonly; captures are refused.
- `shared-store`: The store is shared and the invocation did not pass `--shared`. Act per [Shared stores](#shared-stores).
- `invalid-config`: The store's `store.yaml` or `.kb/config.yaml` is malformed, so its visibility is unknown and the capture is refused. The message names the file; report it and have the user repair it.
- `no-default-store`: `--store @default` was given but the user registries do not configure a `default_kb`. Name a store explicitly or configure a default with `kb set-default`.
- `no-feedback-store`: `--store @feedback` was given but the user registries do not configure a `feedback_kb`. Set `feedback_kb` in `~/.agents/kb.yaml` or `~/.agents/kb.local.yaml` to the KB that receives feedback about agent guidance.
- `schema-validation`: Report the `errors`, then supply the missing field and retry.
- `amend-not-found`: `--amend` named an id that does not match an observation in the store. Confirm the id and store.
- `amend-parse`: The record to amend is not a valid observation. Inspect its file.

## Completion

A written observation record at the reported path, in the store's layout and validated. A fresh capture never overwrites an existing observation; use `--amend` to rewrite one in place.
