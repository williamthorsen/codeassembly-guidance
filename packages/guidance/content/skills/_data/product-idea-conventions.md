# Product-idea conventions

A product-idea ticket states an idea for a product that a round of competing prototypes explores before any design is settled. {skill?:start-ticket} routes a ticket that contains the `## Idea` section of the template below to the prototype round, per [entry points](entry-points.md), and {skill?:prepare-prototype-brief} reads it as the round's ticket.

## Product-idea ticket template

```markdown
# {Prototype …: the idea as an imperative task, per title voice}

## Idea

{The product idea, at any length: what it is, whom it serves, and the picture that motivates it.}

## Settled

{What is already decided and stays fixed in every prototype.}

## Out of scope

{What the prototypes do not explore.}

## What the reviewer looks for

{What the reviewer of the round judges the prototypes by.}

## Lenses

- **{Lens name}**: {One paragraph on the direction that this prototype takes.}

## Deliverable

{The kind of prototype, when it is not a self-contained HTML page.}

## Write allowance

{The files that a builder may write beyond its output file, or the dependencies that it may install.}
```

`## Idea` is the only required section. Each optional section supplies one input of {skill?:prepare-prototype-brief}, which applies the default stated in its own "Inputs" section to a section that the ticket omits:

- `## Settled`, `## Out of scope`, and `## What the reviewer looks for`: the parts of the developer's ask that state what is decided, what is out of scope, and what a reviewer will look for. When a ticket does not contain `## Settled`, {skill?:prepare-prototype-brief} settles the idea first, in its step 2, and with the developer's approval adds `## Settled` and `## Out of scope` to the ticket.
- `## Lenses`: the lenses.
- `## Deliverable`: the deliverable kind.
- `## Write allowance`: the write allowance.

Differences from the feature ticket: `Idea` replaces `Problem`, and the ticket does not have acceptance criteria, because the round's deliverables are the prototypes and the decision on each of their ideas, as {skill?:prepare-prototype-brief} defines them. The title follows [title voice](title-voice.md), as every ticket's does.
