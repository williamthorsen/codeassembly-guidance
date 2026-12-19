# Ticket source resolution

Resolve a ticket source argument into ticket content and metadata. Skills that accept a ticket reference should use this shared resolution logic.

## Resolution table

| Input form                                                  | Resolution                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| URL to a known platform (GitHub, Jira, etc.)                | Use the platform CLI or a connected read tool if available; otherwise, fetch the URL content     |
| Other URL                                                   | Fetch the URL content                                                                            |
| Shorthand reference (`#99`, `issue 99`, `GitHub issue #99`) | Resolve platform (see below), then fetch per [platform-specific fetch](#platform-specific-fetch) |
| File path                                                   | Read the file, then read its remote comments per [Comments](#comments)                           |
| Plain text                                                  | Use as-is                                                                                        |
| _(no source provided)_                                      | Auto-resolve from environment (see [auto-resolve](#auto-resolve))                                |

**Persist the resolved URL.** After resolving by any form above (an explicitly supplied URL included, not only the auto-resolve path), store the resolved `ticket_url` in the branch manifest so that later sessions reuse it without re-resolving or re-pasting. On the default branch nothing is stored, and the deriver enforces that. See [Stored ticket URL](#stored-ticket-url).

## Auto-resolve

When the invocation does not provide a ticket source, attempt to derive the ticket from the current environment. This covers the common case in which the branch name encodes the ticket identity (e.g., branch `357` for GitHub issue #357, or branch `MAC-42/feat/foo` for Jira ticket MAC-42).

### Steps

1. **Get session context** by invoking the bundled session-context deriver (`node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs`) and reading the manifest JSON emitted on stdout. This JSON contains `ticket_id`, the persisted `ticket_url`, and `ticket_base_url` (the org-stable base mirrored from the `ticket.base_url` preference; see [Stored ticket URL](#stored-ticket-url)).

2. **Prefer the stored URL.** If `ticket_url` is a non-null string, fetch the ticket directly from that URL; skip the platform/identifier reconstruction below. If the stored URL does not yield the expected ticket, invalidate it per [Stored ticket URL](#stored-ticket-url) and continue with reconstruction.

3. **Otherwise reconstruct from `ticket_id`.** If `ticket_id` is `null`, auto-resolve fails; ask the user for a ticket source.

4. **Determine the platform and construct the fetch identifier:**

   a. **If `ticket_id` is purely numeric** (e.g., `357`): The ID is a platform issue number. Determine the platform using the [platform resolution cascade](#platform-resolution-cascade). The Fetch part of that platform's document states the form of its identifier.

   b. **If `ticket_id` contains a prefix** (e.g., `MAC-42`): The ID is a Jira-style key, which is also the form of a Linear issue identifier. Determine the platform using the [platform resolution cascade](#platform-resolution-cascade): Jira or Linear when the cascade yields it, and Jira when it yields GitHub or another code host. The deriver includes a configured `ticket_ref_prefix` other than `#` in `ticket_id`, so a bare-number branch under `MAC-` arrives here as `MAC-357`.

   c. If the platform still cannot be determined, ask the user.

   d. **Construct the URL from a base when one is available.** If a base URL is known (`ticket_base_url` from the manifest, or `ticket.base_url` from `.agents/preferences.yaml`), the ticket URL is the base joined to `ticket_id` with a single `/` (e.g. `https://org.atlassian.net/browse/` + `MAC-42` → `https://org.atlassian.net/browse/MAC-42`). This is the reconstruction path for a Jira-style key: It yields the URL consumed by a URL-taking Jira read tool, and the URL to present and persist when the content cannot be fetched.

5. **Fetch the ticket** per [platform-specific fetch](#platform-specific-fetch).

6. **Persist the resolved URL.** Once a ticket URL is in hand (whether reconstructed here, supplied by the user, or fetched), store it for future sessions per [Stored ticket URL](#stored-ticket-url).

### When auto-resolve fails

If the ticket ID is `null` or the platform cannot be determined, do not guess. Ask the user for an explicit ticket source. The cost of asking is low; the cost of fetching the wrong ticket is high.

A caller may substitute its own fallback for this "ask the user" terminal step when it has a sound default source. For example, `review-branch` falls back to the most recent local `*_ticket.md` snapshot instead of prompting, so an unattended review can still proceed against a reasonable contract.

## Platform resolution cascade

Determine which platform a ticket belongs to:

1. Check `.agents/preferences.yaml` → `integrations` (if exactly one enabled, use it; if multiple, ask)
2. Check `git remote get-url origin` (e.g., `github.com` → GitHub)
3. Ask the user

An enabled integration decides the platform before the git remote is read, so a project whose code is on GitHub and whose only enabled integration is `linear` resolves its tickets on Linear. The guidance package's `docs/preferences.md` documents the keys of each integration.

This cascade is used by both [shorthand reference resolution](#shorthand-reference-resolution) and [auto-resolve](#auto-resolve).

## Shorthand reference resolution

Determine which platform `#99` refers to using the [platform resolution cascade](#platform-resolution-cascade).

## Platform documents

A platform's commands, tool calls, and rules are in a document of its own. Once the platform is resolved, read that platform's document, and not the others.

| Platform | Document                                    |
| -------- | ------------------------------------------- |
| GitHub   | [GitHub tickets](ticket-platform-github.md) |
| Jira     | [Jira tickets](ticket-platform-jira.md)     |
| Linear   | [Linear tickets](ticket-platform-linear.md) |

Each document states three parts, under the headings `## Fetch`, `## Open blockers`, and `## Write`:

- **Fetch.** Takes the ticket's identifier or URL, and the fields that the calling skill requests. Returns the title, the body, the labels, the last-updated time when the platform has one, the comments oldest first, and the URL to persist. States the form of the identifier, the clients in rank order, and what to do when none of them can read the ticket.
- **Open blockers.** Takes the resolved ticket. Returns each open blocker's reference and title, or the reason that the read failed. States the test for an open blocker, and how to name one.
- **Write.** Takes the ticket and a composed whole body. Returns success, or a failure with the manual step that remains. A platform without an automated write says so under this heading.

The sections below state what holds on every platform, and what applies to a platform without a document.

## Platform-specific fetch

Perform the Fetch part of the resolved platform's document, per [Platform documents](#platform-documents). For a platform without a document, fetch the URL's content, as the [resolution table](#resolution-table) states.

## Comments

A ticket's comments are part of its content: A comment can record an assessment, a decision, a scope change, or a correction that the body does not contain. Each platform's Fetch returns them oldest first.

**The body stays the ticket of record.** A comment that extends or contradicts the body is a divergence. Report it through the divergence report that the reading skill already makes, and when the skill does not make one, name the comment and how it diverges in the skill's own output. Never apply such a comment silently, and never ignore it.

**A file.** A ticket artifact copies the body at one moment, so a comment posted after the copy is missing from it. When the file's frontmatter names a `ticket_ref`, read that remote ticket's comments per [platform-specific fetch](#platform-specific-fetch), as [Open blockers](#open-blockers) reads its blockers. A file without a `ticket_ref` does not have any comments to read.

## Open blockers

A ticket's open blockers are the tickets recorded natively as blocking it that are not yet done. Read them each time a skill resolves the ticket, even when the ticket is already in context, because a blocker can close or appear during a session.

Read them through the Open blockers part of the resolved platform's document, per [Platform documents](#platform-documents).

**A file.** A ticket artifact copies a remote ticket, so a ticket that resolved from a file is checked against the remote ticket that its frontmatter `ticket_ref` names, resolved per [shorthand reference resolution](#shorthand-reference-resolution). A file without a `ticket_ref` is not checked. [Comments](#comments) reads the same remote ticket's comments.

**Other sources.** A ticket that resolved from plain text or from a platform without a document is not checked, and the skill says nothing about blockers. Because a project hosted on Bitbucket keeps its tickets in Jira, its tickets are checked as Jira tickets.

**Report.** When the ticket has open blockers, report them in one line, each by reference and title: `⚠️ {ticket_ref} is blocked by {blocker_ref} ({title}), …`. When it has none, report nothing. When the read fails or no client can make it, report in one line that the blocker check did not run, and why; never report the ticket as unblocked. The calling skill states what follows the report.

## Platform-specific write

Write a revision back to the ticket of record, which the caller names; when the caller does not name a ticket, it is the ticket from which the revision's source came. The platform is `scm` from the session-context manifest, falling back to the [platform resolution cascade](#platform-resolution-cascade) when the manifest does not set `scm`. Under that default, a ticket that resolved from a file is written back to that file, and one that resolved from plain text does not have a write target.

**A partial revision is composed from the platform's current body.** When a skill revises one section of a ticket, it fetches the current body per [platform-specific fetch](#platform-specific-fetch) and applies the revision to that, so every section that it does not revise is carried over from the platform rather than from a local copy. A whole-ticket body approved by the user replaces the body outright.

**Nothing is reported as updated until the write succeeds.** A write that fails is reported as a failure, naming the manual step that remains.

Perform the Write part of the resolved platform's document, per [Platform documents](#platform-documents).

**A platform without an automated write.** An automated write is not available for a platform without a document, or for one whose document says so. Report that the ticket was not updated and present the composed body for the user to apply, rather than passing over the write in silence.

## Stored ticket URL

The branch manifest (`.agents/{branch}.branch-manifest.json`) persists a resolved `ticket_url` so that it is reused across sessions instead of being reconstructed or re-pasted each time. The manifest is the single store; a skill reads the stored URL from the manifest JSON emitted by the deriver, without an extra call, and makes every write through the deriver's mutation flags, never by hand-editing the JSON.

The manifest also includes `ticket_base_url`, mirroring the `ticket.base_url` preference. When a base and a `ticket_id` are both known, the deriver seeds `ticket_url` by joining them, so a bare Jira-style reference resolves to a URL without a supplied one. A platform whose Fetch returns the ticket's URL, such as Linear, does not need a base. An explicitly stored URL always overrides that constructed default.

- **Prefer**: Auto-resolve uses a stored `ticket_url` before reconstructing one from `ticket_id`.
- **Persist**: After a ticket URL is resolved (reconstructed, supplied by the user, or fetched), store it by running `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs --set-ticket-url "{url}"`.
- **Never on the default branch**: That branch is not derived from any ticket, so a URL stored against it is not its association but whichever ticket the last session happened to resolve, and a later session auto-resolving from it proceeds against an arbitrary one. The deriver enforces this: It refuses the write, reports on stderr, exits 0, and emits a manifest whose `ticket_url` is null. It clears a value already stored there for the same reason. A skill that decides the skip itself can report it in its own completion output instead of leaving it to a stderr line; `create-ticket` does. The same rule applies to `pr_url`; see [PR source resolution](pr-source-resolution.md#stored-pr-url).
- **Invalidate**: When the stored URL does not yield the expected ticket (the resource is not found at that URL, whether stale, wrong, moved, or deleted), clear it with `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs --clear-ticket-url`, then re-resolve. A cleared URL stays null, even across a preference change, until `--set-ticket-url` stores a new one. This rule is platform-agnostic: It does not exempt any platform. Re-resolution re-fetches through the platform's Fetch, and re-prompts the user only when that part says to.

## Resolved metadata

After resolution, store the following metadata for use by the calling skill:

- **Platform**: Which platform the ticket was resolved from (e.g., GitHub, Jira, Linear, file, plain text)
- **Repository**: The repository identifier (e.g., `owner/repo`), if applicable
- **Issue number**: The numeric identifier, if applicable
- **Last-updated date**: The ticket's last-modified timestamp, if available from the platform
- **Ticket content**: The title, body, labels, and any other retrieved fields
- **Comments**: Each comment's author, date, and body, oldest first, read per [Comments](#comments)
- **Open blockers**: For a skill that checks them, each open blocker's reference and title, read per [Open blockers](#open-blockers)
- **Ticket URL**: Persisted across sessions in the branch manifest's `ticket_url` field, written through the deriver's mutation flags; see [Stored ticket URL](#stored-ticket-url)
