/**
 * How the smoke test should invoke a bundle. Stdin is piped only when `stdin` is provided.
 *
 * A builder creates its fixture directories with `makeSmokeScratchDir`, and the smoke-test runner removes them when it
 * finishes, whether or not a smoke test failed.
 */
export interface SmokeTestInvocation {
  /** Names the run in the report, to tell apart the runs of a bundle that has more than one. */
  label?: string;
  /** Argv to pass to the bundled `.mjs`. Defaults to an empty argv. */
  args?: readonly string[];
  /** UTF-8 body to pipe on stdin. Defaults to leaving stdin closed (EOF immediately). */
  stdin?: string;
  /**
   * Working directory passed to `spawn`. Defaults to inheriting the parent's cwd. Bundles whose
   * output depends on the surrounding filesystem (preferences files, branch manifest) should
   * point this at a self-contained fixture directory so that the smoke test is hermetic.
   */
  cwd?: string;
  /**
   * Environment-variable overrides passed to `spawn`. Bundles that read the ambient `HOME` (e.g.,
   * to discover `~/.agents/preferences.yaml`) should set `HOME` here to keep the smoke test from
   * depending on the developer's actual home directory contents.
   */
  env?: NodeJS.ProcessEnv;
  /** Optional structural assertion run against the parsed stdout JSON. Throw to signal failure. */
  assertResult?: (result: unknown) => void;
}
