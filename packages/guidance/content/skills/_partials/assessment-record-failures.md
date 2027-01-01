[Assessment runs](../_data/assessment-runs.md) states the store, the git rules, and the results. The run's findings do not depend on the record, so a failure here does not stop the skill:

- On `store-not-configured`, report in one line that the run was not recorded because `assessment_records.store` is not set.
- On any other `ok: false`, report its `error` and `message`.
- When `sync.pushed` is false, report `sync.reason`, and `sync.detail` when present, in one line.
- When `skippedRulebooks` is not empty, name those paths in one line as not recorded, because they do not contain any rulebook marker.
