**The derivation**: The repository root's workspace directories are those that the `packages` patterns of `pnpm-workspace.yaml` match, negative patterns honored; each is named by its basename. The repository root is never one of them, even when `pnpm-workspace.yaml` declares it as a package (`'.'`), so a path in a root package resolves to `root` rather than to the checkout directory's name. The repository adds scope directories of its own under `project.scopes` in its `.agents/preferences.yaml`, each named by its `name` or else by its basename. A path's scope is the name of the longest of those directories that contains it, so a nested directory wins over the one enclosing it, whether either is a package or a declared directory. A path outside every scope directory resolves to `root`.

```yaml
project:
  scopes:
    - path: apps/dashboard
    - path: tools/ios-shell
      name: ios
```
