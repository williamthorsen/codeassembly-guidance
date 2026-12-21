# Security retest design

A retest is a later security review of a later commit of the same codebase. Its job includes following up every finding that the client already holds from an earlier run, and a retest can itself be followed by another retest, without limit. This document states how the runs of such a chain record what they find and rule, and how the helper derives each finding's status from those records. `src/assess-security/records-schemas.ts` defines the records' fields, and [the helper's documentation](assess-security-helper.md#records) states the commands that write and read them.

## Constraints

- A person disposes of every item. An agent may recommend an outcome, but only the reviewer decides one.
- The brief states the stages, and the helper enforces the records and refuses invalid input.
- The repository is public, so the design does not depend on anything specific to one client.

## Records

Each run directory contains `records.jsonl`, an append-only file of records. Each record names who wrote it, a person or an agent, and when. The helper only appends to the file and never rewrites a line, so a record states a fact once and a later record never reinterprets it.

| Record             | Written by                                   | States                                                                                                                                                                   |
| ------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Run manifest       | the run, first                               | the commit, the scope, and exactly one predecessor run, or none for a first review                                                                                       |
| Observation        | the lens merge, or the run for a carried one | a flaw at this run's commit, with its location, attack path, fix, and sources                                                                                            |
| Match              | the run                                      | a lens observation linked to an earlier finding, or an earlier finding outside this run's export                                                                         |
| Advisory records   | the refuter, the run, and the challenger     | a refutation, a recommendation, or a challenge on an observation; none of them decides                                                                                   |
| Observation ruling | the reviewer                                 | the observation confirmed at a likelihood × impact, with an optional condition, rejected, or consolidated into the observations that report the same flaw, with a reason |
| Follow-up          | the reviewer                                 | one outcome per earlier finding, with the linked observation or duplicate target and a reason                                                                            |
| Acceptance         | the reviewer, from the client                | the client's decision to accept an earlier finding's risk at a severity, or to withdraw an acceptance                                                                    |
| Finding text       | the reviewer                                 | the client-facing title, description, attack path, and fix of a confirmed observation's finding, approved before the seal                                                |
| Seal               | the helper                                   | the run's rulings and follow-ups are final, and the findings that the run mints                                                                                          |

**A linear chain.** A run names at most one predecessor, and the helper refuses a second run that names a predecessor which another run already follows. A fork would give one finding two histories, and the status of the finding would then depend on which branch a reader followed. A predecessor must be sealed before a run can follow it.

**Drafts until the seal.** Before the seal, the reviewer may supersede a ruling, a finding text, a follow-up, or an acceptance with a later record that names it, and both lines stay in the file. The seal makes the run's rulings and follow-ups final. A correction after the seal is a later run's follow-up, with its own reason.

**The seal mints the new findings.** A confirmed observation that no follow-up cites becomes a new finding when the run is sealed. A consolidated observation is neither a finding nor a rejection: The seal adds its locations to the evidence of each finding minted from an observation that absorbs it. The seal record lists each one with a copy of its observation, which is the finding's evidence at its origin commit, so that a later run can show the evidence without reading this run's commit. Minting in the seal gives the finding IDs a single writer, and the run's new findings exist exactly when its rulings become final. In a run begun under brief 24 or later, the seal also needs a finding text for each confirmed observation that it mints and each one that an `open` follow-up cites, so that each finding that the report shows from this run has the wording that the reviewer approved.

**Identifiers.** Finding IDs keep the `M` form with two or more digits, so that runs converted from the earlier machinery keep their IDs. A new finding takes the number of its observation, `M{nn}` for `O{nn}`, which is also the number of the observation's queue row, so that the queue, the report, and every later run name the finding by one ID. A run numbers its observations after the highest number that an earlier run of the chain gave to a finding or an observation, so that an ID never names two findings, or a finding and a rejected observation, and the seal refuses an observation whose number already names a finding. A seal written before this rule numbered its findings consecutively, and keeps the IDs that it recorded. Another run refers to an observation through its run's ID.

## Two questions, two rulings

A retest asks two questions, and each one gets its own ruling, so that no ruling has to answer both:

- **Observation ruling:** Is this observation a real flaw at this commit, and how severe is it? Severity is recorded only here.
- **Follow-up:** What became of earlier finding X?

A follow-up's outcome must agree with the evidence that it cites:

| Outcome          | Meaning                                                       | Evidence that the helper requires               |
| ---------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| `open`           | the flaw is still present, possibly at another severity       | a linked observation that the reviewer confirms |
| `fixed`          | the flaw is gone                                              | a linked observation that the reviewer rejects  |
| `false-positive` | the earlier finding was never a flaw                          | a linked observation that the reviewer rejects  |
| `not-retested`   | the retest could not check it, such as code outside its scope | a reason, and no observation                    |
| `duplicate-of`   | the earlier report gave one flaw two IDs                      | another finding of the chain as the target      |

The helper refuses any other combination: when the follow-up is appended, for what the follow-up itself states, and at the seal, for the ruling on its linked observation. A duplicate link that would form a cycle is refused. `duplicate-of` is terminal: A duplicate does not take a later follow-up and does not inherit its target's status.

## Every earlier finding gets an observation

The absence of a report does not show a fix, because a lens may miss a flaw. Each unresolved earlier finding therefore gets an observation in the retest. The matcher links lens observations to the findings of the chain by the flaw and the code rather than by the location, because a fix moves and rewrites code. Each unresolved finding that no lens observation matches gets a carried observation, the earlier flaw restated against the current code. Every observation, carried or not, then passes through the refuter, the recommendation, the challenger, and the queue's priority for a high or critical severity, so that a finding that is still present gets the same second checks as a new one. The lenses do not see the earlier findings, so that they report what the current code shows. #463 records each run's manifest and the lens observations; the `match` command in [the helper doc](assess-security-helper.md#commands) records the matching.

## Derived values

The helper's `status` command folds the chain into each finding's current state, and every reader that needs a status calls the same function: the queue, the report, the next retest, and the journal. None of these values is stored.

- **Status:** the latest follow-up's outcome, or `open` in the run that minted the finding.
- **Severity:** for an open finding, the severity of the observation that its latest follow-up cites, or of the observation that minted it; for a finding that was not retested, the last known severity; and none for a finding that is fixed, a false positive, or a duplicate. The previous run's severity is reported beside it, so that the report can show the earlier and the current severity.
- **Regression:** a finding that is open after an earlier run found it fixed, skipping runs that did not retest it.
- **Unresolved:** a finding that is open or not retested. A seal is refused while an unresolved finding of the chain lacks a follow-up in the run, so that a later retest follows up every unresolved finding under its original ID.
- **Text:** the finding text on the confirmed observation on which the status rests, or else the latest that an earlier run recorded, so that a finding not retested, or found fixed, keeps the wording that the reviewer last approved. A retest reads an earlier finding's text from the records, never from a report. A text may also state the locations and the weakness that the client was given: A reader takes them from the text that the run holding its evidence recorded on that observation, not from the text in force, which a later run replaces. The reader shows the locations in place of the evidence's, so that a retest follows up every location that the client holds, and the report shows the weakness in place of the entry's CWEs. `resolveFindingLocations` in `src/assess-security/locations.ts` is the function that each reader calls.
- **Drafts:** an unsealed run is folded only as the head of the chain, with its current drafts, and each finding that a draft affects is marked as a draft.

## Risk acceptance

Risk acceptance is the client's business decision, not a verification result, so it is not an outcome. The reviewer transcribes it from the client into an acceptance record that names the finding, the decision (`accepted` or `withdrawn`), who made it, the date, and for `accepted` the severity level accepted.

**Recorded in the next run.** The client decides after reading a sealed run's report, so the record goes into the retest that follows that run, before its seal. An append to the sealed run would change a delivered report, and the statuses of a run that already follows it. The record therefore names a finding that the chain before the run leaves open or not retested, and a first review takes none.

**An overlay on the status.** The fold derives the acceptance beside the status and stores nothing. In each run it applies the run's acceptances and then its follow-ups: The latest decision for a finding is in force, a `withdrawn` removes it, and a follow-up that resolves the finding ends it for good, so that a regression is not shown as accepted. An acceptance in force is held while the finding's current severity level is the one accepted, and stale while the two differ. The comparison is of levels, not of likelihood × impact, because the level is the rating that the client accepted. An acceptance does not change the set of unresolved findings, so the seal still needs a follow-up for an accepted finding, and the finding still counts as risk.

**Not in the queue.** A follow-up row does not show the acceptance, because the reviewer's outcome is a verification result, which the client's decision must not influence.

## The reviewer's flow

Before ruling, the reviewer sees which observations concern earlier findings, what each earlier finding was, and which outcomes the evidence allows. The queue lists every missing or contradictory follow-up and every observation without a ruling, so that the reviewer is asked for them there rather than learning of them from the seal's refusal. The seal is the gate that the queue's list anticipates. #475 implements these rulings in the queue.

## The report

A retest's report is rendered only after the seal, and names each finding by its ID in the chain. Its summary of findings lists every finding of the chain, and its detailed findings cover each one that is unresolved or that the run resolved. Both show the finding's status (open, risk accepted, not retested, fixed, false positive, or duplicate), a regression label, and the earlier and the current severity. A finding with a stale acceptance keeps its status, marked as such, and a detailed entry states the severity accepted, who decided, and when. The earlier severity is the last one that the finding had in an earlier run, not the previous run's, so that a regression shows its severity before the fix. Fixed, false-positive, and duplicate findings do not count as current risk in the risk matrix, the most urgent findings, or the overall risk. An open finding that no lens observed says so, and shows its location at its origin commit, its attack path, and its fix. A first review has no follow-ups and renders as before. A finding with a text shows its title and the approved wording in place of the lens's, and its category and severity from the evidence, and its locations and references from the evidence unless the text states approved ones. #465 implements the report, and #430 the finding texts.

## Earlier runs

A run finished before the records has no findings that a retest can follow up. The helper's `convert` command, which `docs/assess-security-helper.md` states, writes such a run's findings and their history into a new run directory that contains only records, and a retest names that directory as its predecessor. The conversion writes a new directory rather than adding records to the old one, so that the delivered run stays unchanged, and the `assess-security` skill places it inside the retest's run directory, because a sibling of the old run would become its ticket's newest run. The converter reads consolidations and approved client-facing text from files in the library's shapes, which the agent translates once from the files in which the earlier run recorded them, so that the public converter does not parse one client's files. A brief 13 or 14 retest is refused, because its follow-ups lack what the seal requires.

## Known costs

- The refuter's and the challenger's work grows with the number of unresolved findings, because each one gets an observation.
- Unlinking a wrong link sends the earlier finding back through the refuter as a carried observation.
- Telling a fix from a false positive may need a read of the earlier commit.
- Every call to `status` reads every run of the chain, so a missing or corrupt predecessor stops every later run until it is restored.
