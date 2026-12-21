---
name: linear
description: Skills that act on Linear issues.
disposition: opt-in
members:
  skills:
    - create-linear-ticket
---

# Linear

Every member acts on Linear through the Linear MCP server. A consumer should declare this collection only if Linear is its tracker.

Artifacts outside this collection do not require any member. `create-ticket` reaches its member through its delegate slot, and reports that no Linear delegate is deployed when this collection is not declared.
