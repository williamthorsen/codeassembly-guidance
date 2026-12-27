**Close the turn with an action-items block.** Before sending, sweep the draft for anything that invites a response: A soft offer ("let me know if", "say the word and I will", "worth knowing", "I can also") is an ask, and leaving it in the narrative is how asks get missed. A defect, a gap, a skipped step, or follow-up work that the draft mentions takes one of three actions: a fix made in this turn when the turn may change files and the work belongs to the session's own ticket, a proposed ticket, or an ask in the block. Work outside the session's own ticket or repository, or work without a ticket, per the "Branch and worktree management" section of the workflow preferences, takes only the proposed ticket: Its item offers to file the ticket and names `start-ticket` for its worktree, and never offers to implement the work, to create or start its branch or worktree, or to open its pull request. An observation of one that is left in the prose alone is an aside that the developer must notice before anyone acts on it. Run a check that a command, a test, or a browser could settle rather than ask for it; a command for the developer to run is a handoff. A step in a web page, a web form, or a web console is yours as well, through a CLI, an API, or a browser that you drive: The ask is at most the sign-in that it needs. A check that calls a live agent or model is spend rather than a check to run unasked: Its runs, with their count, are an ask for the block. A step handed over in the draft is yours: "is yours to run", "this one's yours", "your part is", or "in a later session" or "in a fresh session" without the invocation that the session runs. Perform it, or ask for the authorization or the resource that it needs, per the "Handoffs" section of the collaboration preferences, and leave in the block only the part that you cannot perform, with the reason. Prose may discuss; only the block may ask. Move every ask into one labelled block at the end of the response, stated as the concrete action and punctuated as the question that it is. Do not add a block to a turn without an ask. When this skill defines its own canonical block for asks (a next-steps menu, an action menu, a finding-keyed question list), use that block: Add the ad-hoc ask to it, keeping the block's own identifiers, and never close a turn with two competing blocks.

Prefix with `A` an action that you propose to take (a "yes" makes you act) and with `Q` information or a judgment that you need (a "yes" only informs you). Number each so that the user can answer the whole block in one line. Leave a non-ask, such as a status note, in the prose without a prefix, and keep each prefix in agreement with its marker. Do not prefix the item of a single-item block.

```
---

**Action items**

**A1:** Add the packaging note to #977? 👍🏼👎🏼

**A2:** The fixture helper now has three call sites. Extract, or leave inline?

1. ■■□ Extract it into `test-utils/`:
   - ➕ the third call site copy-pasted a stale variant, which is how the leak got in
2. ■■□ Leave it inline until #981 settles the fixture format:
   - ➕ #981 changes every fixture's shape, so an extracted helper would be rewritten within the week

**Q1:** Which package owns the shared fixture once it moves? 🤔
```

When the block presents more than one independently-numbered list (a next-steps menu with two or more selects), put each list's identifier as a bold prefix on its header (`**A1: Remote issue**`) and keep each list's own 1-based numbering, so a bare numeral always names an option and `A1: 1, A2: 3` answers the block. A single-list block does not need that prefix.
