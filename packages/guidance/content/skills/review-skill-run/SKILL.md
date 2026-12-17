---
name: review-skill-run
description: Review the run of a skill that just finished for the problems that nobody corrected -- a missing input, an ambiguous step, a guess, a failed command -- and turn each into a proposed fix to the skill's own text or a feedback record. Use as a skill's closing step, or after any skill run that went less smoothly than its text implies.
user-invocable: true
dependencies:
  skills:
    - streamline-guidance
---

# Review skill run

Turn the problems of one skill run into lessons before the session ends. A correction from the developer reaches {skill:capture-feedback} on its own; a problem that the agent met and worked around does not, and this review is where it gets recorded. A problem in the calling skill's own text becomes a proposed diff to that text, and every other problem becomes a feedback record.

**Announce at start:** "Using review-skill-run to review the run of `{slug}`."

## Arguments

| Argument                    | Description                                                                                                                                    | Required |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `--skill <slug>`            | The skill whose run is reviewed. Without it, the most recent skill invoked in the session, which the announcement names.                       | No       |
| `--exclude "<description>"` | The content that a lesson must never contain, such as the code under review or a client's data, described in words. The calling skill sets it. | No       |

## The exclusion

Keep the excluded content out of every diff, ticket title, ticket body, feedback summary, and feedback body that this review writes or shows. State a lesson in terms of the skill's own steps and inputs, never in terms of what the run read: "Stage 1 does not say which lockfiles the audit covers", not the name of a lockfile in the reviewed repository. Check each draft against the exclusion before showing it. The exclusion is a description rather than a list of strings, so the check is a reading: When a draft cannot state its lesson without the excluded content, drop the draft and say in the report that one lesson was withheld.

## Process

### 1. List the problems

From the run as this session saw it, list each problem in these categories:

- An input that was missing or unreadable.
- A step whose text allowed more than one reading.
- A step that you completed by guessing what the text left open.
- A command or helper that failed, and how the run worked around it.
- A correction from the developer that the session did not already pass to {skill:capture-feedback}. Skip one that it did, because a second record would duplicate it.

State each problem in one line, as the behavior that the run showed and the text or input that caused it. When the list is empty, report `No problems in the run of {slug}.` and stop.

### 2. Classify each problem

Classify each problem as **in the skill's text**, when a change to the calling skill's own files would have prevented it, or **general**, when it concerns guidance that other skills share, the environment, or the agent's behavior across skills. Give the reason in one line.

### 3. Draft the fixes

For the problems in the skill's text, locate the skill's source per [deployed-file provenance](../_data/deployed-file-provenance.md). When the source is in the current repository, confirm it with:

```bash
node {harness_home_dir}/skills/streamline-guidance/streamline-guidance.mjs resolve {deployed or source path}
```

and stop drafting for any target that it reports `dirty`. When the source or its owning repository cannot be determined, reclassify the problem as general.

Draft one diff per problem against the source, under "Adding guidance" in the content specification: the fewest surfaces that plausibly account for the problem.

Choose the destination of the approved diffs:

- **The working tree**, when the current branch's ticket, resolved through `node {harness_home_dir}/skills/derive-session-context/derive-session-context.mjs`, has the calling skill as the subject of its work. State the reason.
- **One ticket** in the repository that owns the source otherwise, including when the branch does not encode a ticket. The ticket collects every approved diff of the run.

Show the problems, their classes, each diff, and the destination at one approval gate. The approval covers writing the approved diffs, or filing the ticket, and the feedback records of step 4.

### 4. Apply

- **Approved diffs, working tree**: Write them. Do not commit; the current ticket's own commit takes them.
- **Approved diffs, ticket**: File one ticket with {skill:create-ticket}, passing `--repo {OWNER/REPO}` of the repository that owns the source when that repository is not the current one. Its proposed solution contains the diffs, and its problem states what the run showed.
- **Declined diffs**: Record each through {skill:capture-feedback} with `--skill {slug}`.
- **General problems**: Record each through {skill:capture-feedback}.

### 5. Report

Report each problem with its outcome: written, filed as `{ticket ref}`, or recorded as `{event id}`. Report that the exclusion check ran when an exclusion was set, and each lesson that it withheld.

<!-- include: ../_partials/action-items.md / -->
