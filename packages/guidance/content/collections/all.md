---
name: all
description: The whole content library (every rulebook, skill, and subagent), computed automatically.
members: '@library'
---

# All

The whole-catalog collection. `members: '@library'` resolves to every rulebook, skill, and subagent in the content library, computed at resolution time so that the resolver includes a newly added artifact automatically, without an edit here. Collections are excluded: The resolver never emits them, and "every collection" would be self-referential.

This collection bridges the migration off the previous delivery mechanism, which deployed every file in a folder: A consumer that relied on that mechanism declares `all` to keep deploying what it deployed before, until it declares the collections whose dispositions it wants. Once consumers have made that move, `all` is expected to go unused. It does not make any claim about its members: It deploys the vetted, the unexamined, and the artifacts deliberately left out of every collection alike, and it includes a newly added artifact before anyone has read it.
