Each type belongs to one tier. The parentheses after a type name its emoji and label, which head its group in a list of outcomes, and mark it **`!` allowed** when it takes the breaking marker `!` after the type, as in `feat!`, for a change that breaks consumers; every other type never takes the marker.

### Public tier

Consumer-facing.

- `feat` (🎉 Features, **`!` allowed**): A change that gives consumers a new capability or extends an existing one.
- `drop` (🪦 Removed, **`!` allowed**): A change that removes a capability or surface on which consumers depend.
- `deprecate` (🗑️ Deprecated): A change that marks a capability or surface for removal while the capability or surface keeps working.
- `fix` (🐛 Bug fixes, **`!` allowed**): A change that corrects a defect in the repository's own content that makes the behavior that consumers meet differ from what was intended, and not a failure caused by the environment, such as a dependency, runtime, or tool that a machine has not installed.
- `sec` (🔒 Security, **`!` allowed**): A change that closes a vulnerability or hardens a consumer-facing surface against attack.
- `perf` (⚡ Performance, **`!` allowed**): A change that reduces the time, memory, or other resources that consumer-facing work uses, without changing its result.

### Internal tier

Not consumer-facing.

- `internal` (🏗️ Internal features): A change that adds, extends, or repairs a capability that consumers do not use directly, such as a helper or an internal module.
- `refactor` (♻️ Refactoring): A change that restructures existing code without changing its behavior.
- `tests` (🧪 Tests): A change confined to tests, test fixtures, or test helpers, including one that unblocks a build or a type check.

### Process tier

Tooling and supporting work.

- `tooling` (⚙️ Tooling): A change to the tools used to develop the project: build, lint, formatting, and release configuration, and development scripts.
- `ci` (👷 CI): A change to continuous-integration workflows and their configuration.
- `deps` (📦 Dependencies): A change that adds, removes, or upgrades a dependency, including its lockfile and version-catalog entries.
- `ai` (🤖 Agentic support): A change to guidance on working in the repository itself, such as its `AGENTS.md` or a repo-local skill, or to the repository's agent configuration.
- `docs` (📚 Documentation): A change to documentation for human readers, such as a README, a guide, or a code comment.
- `fmt` (🎨 Formatting): A change to formatting alone, such as whitespace or line wrapping, that leaves the content unchanged.
