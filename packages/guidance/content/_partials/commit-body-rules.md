**Body voice.** The body is a source that the tooling which drafts the change's entries reads, not an entry that a reader meets. Report what the commit did, completely and factually, and leave the selecting to that tooling: It drops what the change's reader would not act on. It also reads the diff, so what the body adds is the intent behind an edit, which the hunks do not show.

**People's names.** A commit message, title and body alike, does not name a person who did the work, asked for it, or raised it: Git history keeps the name permanently, and every reader of the repository sees it. When the work needs the name, the ticket's body states it. Two cases keep a name: a trailer that records attribution, such as `Co-authored-by`, and a change whose subject is the name itself, such as a `CODEOWNERS` entry. The rule covers the merge commit too, whose body is composed from the pull request's `## What`.

### Body mechanics

<!-- include: prose-line-breaks.md / -->

- **Punctuate list items.** Each bulleted item ends with a period, comma, or semicolon.
- **Use backticks for code identifiers.** Variable names, function names, class names, and file paths must be wrapped in backticks (e.g., `handleStateUpdate`, `AgentActor`, `src/lib/manifest.ts`).
- **Break up large paragraphs.** Use a blank line between paragraphs. Prefer short, focused paragraphs over walls of text.
