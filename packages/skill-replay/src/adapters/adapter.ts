/** What an adapter receives for one trial. */
export interface TrialContext {
  /** The scenario's scratch repository, in which the agent runs. */
  repoDir: string;
  /** The trial `HOME`: the deployed reference environment. */
  home: string;
  /** The trial shell, which runs its one argument as a command in the trial environment. */
  shellPath: string;
  /** The bash that the trial shell runs, for an adapter that must name a shell to its harness. */
  bashPath: string;
  prompt: string;
  /** Directory for the trial's raw output, such as the harness's event stream. */
  trialDir: string;
  /** The model to request, when the run names one. */
  model?: string | undefined;
}

/** Bounds on one trial. */
export interface TrialLimits {
  maxTurns: number;
  timeoutSeconds: number;
}

/** What an adapter reports about one trial. */
export interface TrialOutcome {
  finalText: string;
  endReason: 'completed' | 'turn-limit' | 'timeout' | 'harness-error';
  turns: number;
  model?: string | undefined;
  costUsd?: number | undefined;
  harnessVersion?: string | undefined;
  /** What went wrong, when `endReason` is `harness-error`. */
  error?: string | undefined;
}

/** Launches trials on one agent harness; the only harness-specific surface of the replay harness. */
export interface HarnessAdapter {
  /** Adapter id that `--adapter` selects, such as `claude-code`. */
  readonly name: string;
  /** Value passed to `codeassembly sync --global --harness`, such as `claude`. */
  readonly codeassemblyHarness: string;
  /** Places the deployed guidance where the harness loads it, and only there. */
  prepare(trial: TrialContext): Promise<void>;
  /** Runs the prompt headless with commands routed through `trial.shellPath`, within the limits. */
  run(trial: TrialContext, limits: TrialLimits): Promise<TrialOutcome>;
}

/** Reports that the harness's CLI is not installed, which the CLI maps to exit code 127. */
export class AgentNotFoundError extends Error {
  override name = 'AgentNotFoundError';
}
