# GitHub tickets

GitHub's fetch, blocker read, and write, per the interface that [ticket source resolution](ticket-source-resolution.md#platform-documents) states.

## Fetch

The identifier is the issue number.

```
gh issue view --json number,title,body,comments,labels,updatedAt {number}
```

Skills may request a subset of these fields, and a subset that includes `body` also includes `comments`. The `updatedAt` field is needed by skills that perform temporal analysis (e.g., staleness checks) and may be omitted by skills that only need the ticket content.

## Open blockers

A blocker is open while its `state` is `OPEN`, so one closed as not planned counts as resolved. A blocker can be in another repository:

```
gh issue view {number} --json blockedBy --jq '.blockedBy.nodes[] | select(.state == "OPEN") | [.url, .title] | @tsv'
```

Name a blocker `#N` when its URL has the same `owner/repo` as the ticket's, and `owner/repo#N` otherwise.

## Write

Write the body to a scratch file per [gh body file](#gh-body-file), naming it `gh-body-issue{number}-{timestamp}.md`, then:

```bash
body_path="{absolute path from the write step}"
node {harness_home_dir}/scripts/check-public-references.mjs --body-file "$body_path" >/dev/null || exit 1
gh issue edit {number} --body-file "$body_path"
```

<!-- include: ../_partials/gh-body-file.md / -->
