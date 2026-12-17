Each type belongs to one tier. A type marked **`!` allowed** takes the breaking marker `!` after the type, as in `feat!`, when the change breaks consumers; every other type never takes it.

### Public tier

Consumer-facing.

- `feat` (**`!` allowed**): A change that gives consumers a new capability or extends an existing one.
- `drop` (**`!` allowed**): A change that removes a capability or surface on which consumers depend.
- `deprecate`: A change that marks a capability or surface for removal while the capability or surface keeps working.
- `fix` (**`!` allowed**): A change that corrects behavior that consumers meet and that differs from what was intended.
- `sec` (**`!` allowed**): A change that closes a vulnerability or hardens a consumer-facing surface against attack.
- `perf` (**`!` allowed**): A change that reduces the time, memory, or other resources that consumer-facing work uses, without changing its result.

### Internal tier

Not consumer-facing.

- `internal`: A change that adds, extends, or repairs a capability that consumers do not use directly, such as a helper or an internal module.
- `refactor`: A change that restructures existing code without changing its behavior.
- `tests`: A change confined to tests, test fixtures, or test helpers, including one that unblocks a build or a type check.

### Process tier

Tooling and supporting work.

- `tooling`: A change to the tools used to develop the project: build, lint, formatting, and release configuration, and development scripts.
- `ci`: A change to continuous-integration workflows and their configuration.
- `deps`: A change that adds, removes, or upgrades a dependency, including its lockfile and version-catalog entries.
- `ai`: A change to guidance on working in the repository itself, such as its `AGENTS.md` or a repo-local skill, or to the repository's agent configuration.
- `docs`: A change to documentation for human readers, such as a README, a guide, or a code comment.
- `fmt`: A change to formatting alone, such as whitespace or line wrapping, that leaves the content unchanged.
