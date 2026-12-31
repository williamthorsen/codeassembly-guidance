---
name: kb-retrieve-events
description: Query the knowledge base for observations relevant to a task and return a list ranked by recurrence and recency
user-invocable: true
---

# Retrieve knowledge-base observations

Find the knowledge-base observations most relevant to a query. Observations are the raw records captured to refine the knowledge proper; this skill recalls them and ranks by how often a pattern recurs. A bundled helper does the mechanical recall: It resolves which knowledge bases to search, runs ripgrep over the store's Markdown files, expands query terms through the tag aliases, and emits a structured candidate table. You then rank those candidates by genuine relevance and present a ranked list.

For assertion recall (the canonical knowledge-base notes), use `kb-retrieve` instead. This skill returns only observations.

**Announce at start:** "Using kb-retrieve-events to search for {query}."

## Arguments

| Argument        | Description                                                                                             | Required |
| --------------- | ------------------------------------------------------------------------------------------------------- | -------- |
| `<query>`       | The free-text search query. All non-flag tokens are joined into the query string.                       | Yes      |
| `--all-kbs`     | Widen the search to every registered knowledge base, not just the default scope.                        | No       |
| `--exclude-tag` | Drop observations with any of these comma-separated tags (canonical or alias form), case-insensitively. | No       |
| `--min-impact`  | Keep only observations rated at or above the given level; unrated observations are dropped.             | No       |
| `--store`       | Scope the search to a single registered knowledge base by name (alias: `--kb`).                         | No       |
| `--tag`         | Keep only observations with this tag (canonical or alias form), case-insensitively.                     | No       |

A value-bearing flag accepts both `--tag fix` and `--tag=fix`. A repeated `--exclude-tag` adds to the list, and an empty value or an empty list entry is rejected with a usage message. `--min-impact` takes one of the impact levels, ordered `low` < `medium` < `high` < `critical`; an absent or out-of-range value is rejected with a usage message.

### Scope

By default the helper searches the knowledge base discovered by walking up from the current directory for a `.kb/` folder, the registry's `default_kb`, and every registry entry that declares `in_default_scope: true` (see the `kb.yaml` registry's own documentation in `@williamthorsen/kb`). A knowledge base that more than one source admits is searched once. `in_default_scope: false` does not exclude a knowledge base that discovery or `default_kb` admits. `--all-kbs` widens the search to every knowledge base in the merged `kb.yaml` registry.

`--store <name>` (alias `--kb <name>`) narrows the search to a single registered knowledge base, resolved by name against the merged `kb.yaml` registry (user-global, user-local `kb.local.yaml`, and project): The helper does not run a `.kb/` discovery walk. A name that does not match any registry entry yields an empty result with an explanatory diagnostic.

Within each knowledge base, the helper searches every Markdown file outside `.kb/`, then keeps the hits on the records that the store's reader lists as observations. `@williamthorsen/kb`'s Records documentation (`docs/records.md`) states where each layout keeps them. In a store in the legacy layout, the helper also keeps a note that the reader does not list when the store's configured `targets`/`exclude` admit it (the same note set that `kb check` enforces) and its frontmatter declares the event record type.

<!-- include: ../../_partials/kb-standard-tags.md / -->

## Runtime dependencies

<!-- include: ../../_partials/kb-node-floor.md / -->

- **`ripgrep` (`rg`)**: The recall backend; the helper exits with a remediation hint when it is missing.

## Process

### 1. Run the recall helper

Invoke the co-located bundled helper with `node`, passing the query and any flags through verbatim:

```bash
node {harness_home_dir}/skills/kb-retrieve-events/kb-retrieve-events.mjs <query> [--all-kbs] [--store <name>] [--tag <tag>] [--exclude-tag <tag[,tag...]>] [--min-impact <level>]
```

Read a curated pool, leaving out the observations culled with a disposition tag:

```bash
node {harness_home_dir}/skills/kb-retrieve-events/kb-retrieve-events.mjs "flaky timer" --store <name> --exclude-tag obsolete,deferred
```

Triage the most consequential observations with an impact floor:

```bash
node {harness_home_dir}/skills/kb-retrieve-events/kb-retrieve-events.mjs "flaky timer" --store <name> --min-impact high
```

The helper prints a JSON object to stdout:

- `candidates`: An array of observation candidates, each with `path`, `summary` (the observation's `title`, which the legacy layout names `summary`, or the file basename when absent), `capturedAt` (its `created-at`, the ISO-8601 capture timestamp, or `null`), `tags`, `snippet`, and `kbName`. Each also has `occurrences` (a coarse recurrence count of how many query-matched observations share its `repo`) and, when present, `repo` (its `owner/name` repository), `addressedBy` (references recording what was done about the problem that it notes), and `impact` (the author's rating, one of `low` < `medium` < `high` < `critical`; absent when the observation is unrated).
- `scopedKbs`: The knowledge bases that were actually searched.
- `warnings`: An array (possibly empty) of registry-health and store-health problems, such as a record that could not be read, present even when candidates are returned.
- `unsearchedPrivateStores`: The registered `private` stores that the recall did not search, each with `name` and `path`; an array, possibly empty, present even when candidates are returned.
- `diagnostic`: Present only when scope is empty or the query did not match any observations.

### 2. Rank the candidates

Parse the JSON and rank the `candidates` by genuine relevance to the query's intent. Tag overlap with the query is **evidence**, not a term in a weighted sum. Read each `snippet` to judge whether the observation actually relates to the query rather than merely mentioning its terms.

Once relevance is established, rank by recurrence, then recency: A candidate with a higher `occurrences` count reflects a pattern seen repeatedly in the same `repo` and outranks a one-off of equal relevance; break ties by `capturedAt`, most recent first. Recurrence is a coarse count of query-matched observations sharing the group, not a precise cluster; treat it as a strong-but-soft signal.

Do not rank by `impact`. It is the author's subjective rating, orthogonal to a query's relevance, so it is shown to the reader and available as the `--min-impact` filter but never included in the ordering.

### 3. Present a ranked list

Present the ranked observations, each showing `summary`, `path`, `capturedAt`, and `snippet`, plus `impact` when the observation has one. Apply this annotation:

- **Addressed problems**: When a candidate has `addressedBy`, show its references so that a recurring-but-addressed problem reads as _addressed_ rather than _unaddressed_. The references are heterogeneous (a KB note, a commit, a PR/issue, or a URL), and the relation is neutral: It records what was done about the problem, not that the problem is verifiably resolved. The observation remains true and worth keeping.

### 4. Report empty results plainly

When the helper returns a `diagnostic` without any candidates, report the empty result plainly; do not treat it as an error. `diagnostic` explains **why the result is empty**:

- `no knowledge base configured or discovered`: The helper did not find a `.kb/` folder, and a `kb.yaml` registry is not configured.
- `store "<name>" is not registered in kb.yaml`: The named `--store` did not match any registry entry.
- `registry invalid: …`: The only configured `kb.yaml` registry failed to load; this is a setup problem to fix, not a missing-observations outcome.
- `the query did not match any notes`: The knowledge bases were searched but nothing matched; suggest broadening the query or adding `--all-kbs`.
- `all matches were filtered out`: Matches were found but every one was excluded by `--tag` or `--exclude-tag`; suggest dropping or loosening the filter.
- `all matches were below the --min-impact threshold of <level>`: Observations matched, but every one was rated below the `--min-impact` floor or was unrated; suggest lowering or dropping the filter.
- `matches were found but none are events; use kb-retrieve for assertion recall`: The query matched only non-observation records; the reader likely wants `kb-retrieve`.

### 5. Relay registry-health and store-health warnings

`warnings` is separate from `diagnostic`: It reports **what is wrong with the registry or a store**, and it is present even when candidates are returned. Always relay any warning to the user as a setup problem to fix, not as a failed query:

<!-- include: ../../_partials/kb-health-warnings.md / -->

### 6. Disclose partial recall

<!-- include: ../../_partials/kb-unsearched-private-stores.md / -->

## Completion

A ranked list of relevant observations with recurrence and addressed-by annotations, or a plain empty-result report, either one followed by the disclosure of any private store that the recall did not search.
