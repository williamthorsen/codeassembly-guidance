---
name: recommended
description: The vetted, generally applicable set (artifacts any project can declare).
disposition: public
members:
  rulebooks:
    - accessibility-conventions
    - cli-conventions
    - command-output-conventions
    - cross-repo-migration-conventions
    - generated-content-policy
    - machine-readable-output-conventions
    - readme-conventions
    - shared-data-conventions
    - ui-copy-conventions
    - visual-design-conventions
  skills:
    - capture-event
    - capture-feedback
    - record-external-operation
---

# Recommended

The public collection. Membership claims that an artifact was examined and found generally applicable: It names nothing specific to one author's environment, does not state any personal doctrine, declares its prerequisites where a reader looks before invoking, and deploys only where it works.

Membership is per-artifact and enumerated in full rather than by dependency root, so the closure check notices every member that an artifact's dependency edges would add.

The skills belong here on different grounds. A rulebook of the personal collection names `capture-feedback` in a body token, and `capture-feedback` names `capture-event` in another. Because a collection cannot be closed over an artifact of lesser standing, both were promoted. `capture-event`'s promotion was forced by that chain rather than chosen on its own merits. It is the one member to re-examine first. `capture-feedback` qualifies on its own terms: It does not name any store, declares the registry needed by a capture, and sends a record to the store that the registry's `feedback_kb` names.

`cross-repo-migration-conventions` qualifies on its own terms as well. Each rule that it states follows from a mechanism that any migration across repositories meets, such as a ticket body that freezes once work starts, a session that ends at merge, and a shared host that runs the checks of every repository that uses it, rather than from a preference, and it does not name any author, repository, host, or tracker. Its body does not contain any invocation token, so its closure is empty.

`generated-content-policy` qualifies on its own terms too: What it states is a mechanism that every consumer meets, not a preference, and the guidance that a reader needs beyond the trigger is in the linked reference rather than in the ambient body loaded by every session.

`accessibility-conventions` also qualifies on its own terms. It states WCAG 2.2 AA, an external standard, and adds floors and rules for interactive controls that do not name any author, repository, or tool. Its body does not contain any invocation token, so its closure is empty.

`cli-conventions` qualifies on its own terms as well. What it asks of a CLI's options, configuration, help, exit codes, errors, JSON output, progress reports, and check results, and of the split between its logic and its presentation, follows from who reads them, a person at a terminal that cannot follow a link and a script or an agent that reads the exit code and the streams, rather than from a preference. It does not name any author, repository, language, or tool. Its body does not contain any invocation token, so its closure is empty.

`command-output-conventions` qualifies on its own terms too. What it states follows from mechanisms that every agent session meets, the context-window space that retained output takes up, the fragility of parsing text written for a person, and the completion notification that a stalled operation never sends, rather than from a preference. It does not name any host or store, and it names one harness's tools only as examples of a rule stated for every harness. Its body does not contain any invocation token, so its closure is empty.

`machine-readable-output-conventions` qualifies on its own terms as well. What it asks of a result shown to a person (one object under every renderer, canonical values, structured data beside the result, redacted sensitive fields, and a journal that a test reads) follows from who reads the result, a person and an agent or a script that drives the program, rather than from a preference, and it does not name any author, repository, library, or tool. Its invocation tokens name one artifact, `cli-conventions`, which is already a member, so admitting it does not add any other artifact to what this collection deploys.

`readme-conventions` qualifies on its own terms as well. It does not name any repository, tool, or path belonging to one author, and what it asks of a README follows from who reads the file rather than from a preference about how a README should read. Its body does not contain any invocation token, so its closure is empty and admitting it does not add any other artifact to what this collection deploys.

Adding a skill that declares a guidance hook has a drawback that the current members do not have. A project declaring this collection deploys its own copy of that skill, and that copy shadows the user's home-bound one. Because guidance-hook bindings do not cross the boundary between the user-global and project domains, guidance bound globally by the developer goes missing in that repository until the project binds it too. Weigh that against the general applicability claimed by membership before admitting such a skill.

`shared-data-conventions` qualifies on its own terms too. It states a standard practice, expand, migrate, contract, the rule that unmerged code does not write to shared state, and the checks that a skill writing to shared state needs before merge, and it does not name any author, platform, or store: Each repository's `AGENTS.md` names its own. Its body does not contain any invocation token, so its closure is empty.

`ui-copy-conventions` qualifies on its own terms as well. What it asks of the text on a page follows from who reads that text, the person who returns to the page every week, rather than from a preference, and it does not name any author, repository, product, or tool. A project that has content guidelines of its own names them, and they take precedence. Its invocation tokens name one artifact, `accessibility-conventions`, which is already a member, so admitting it does not add any other artifact to what this collection deploys.

`record-external-operation` qualifies on its own terms too. What it asks of a record of operations on hosted services (one document per service, the current state beside a history, credentials by name and location, and a scan for secret-shaped values) follows from who reads the record, a later session or person who must find what exists and how to undo it, rather than from a preference, and it does not name any author, repository, or store. Because the shared agent instructions name it, a consumer that declares this collection deploys the skill to which those instructions point. Its body does not contain any invocation token, so its closure is empty.

`visual-design-conventions` qualifies on its own terms as well. What it asks of a page's marks, spacing, alignment, and roles follows from how a reader sees a page's structure before reading its text, rather than from a preference, and it leaves taste to each author's own rulebooks. Its rule that an app shows which build it is running follows from a need that every deployed app meets: Without it, neither the developer nor a user can tell which build a device runs. It names the build-info packages only as where an implementation can start, and the rule remains the contract whether or not an app uses them; otherwise it does not name any author, repository, product, or tool, and a project's design system takes precedence. Its invocation tokens name one artifact, `accessibility-conventions`, which is already a member, so admitting it does not add any other artifact to what this collection deploys.
