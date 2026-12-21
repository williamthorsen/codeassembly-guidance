// Entry point of every stub: `node stub-bin.ts call <program> [args...]` from a shim, or
// `node stub-bin.ts missing <program> [args...]` from the trial shell's missing-program handler.
import { answerCall, recordMissing, STUB_ENV, type StubPaths } from './stub.ts';

const [mode, program = '', ...argv] = process.argv.slice(2);
const paths: StubPaths = {
  logPath: readEnv(STUB_ENV.log),
  rulesPath: readEnv(STUB_ENV.rules),
  statePath: readEnv(STUB_ENV.state),
};

if (mode === 'missing') {
  process.stderr.write(recordMissing(program, argv, process.cwd(), paths.logPath));
  process.exitCode = 127;
} else {
  const response = answerCall(program, argv, process.cwd(), paths);
  process.stdout.write(response.stdout);
  process.stderr.write(response.stderr);
  process.exitCode = response.exitCode;
}

// region | Helpers

/** Returns a required environment variable, exiting with a usage error when the trial did not set it. */
function readEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    process.stderr.write(`skill-replay stub: ${name} is not set\n`);
    process.exit(2);
  }
  return value;
}

// endregion | Helpers
