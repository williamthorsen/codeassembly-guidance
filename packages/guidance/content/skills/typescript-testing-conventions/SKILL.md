---
name: typescript-testing-conventions
description: TypeScript testing patterns with proper assertions and type narrowing for Vitest- and Jest-based projects
user-invocable: false
---

# TypeScript testing rules

Rules for writing robust, maintainable tests in TypeScript projects.

## Test structure

### Never use conditional expect statements

**❌ Incorrect: Conditional expects**

```typescript
it('should handle optional values', () => {
  const result = someFunction();

  if (result) {
    expect(result.value).toBe('expected');
    expect(result.status).toBe('success');
  }
});
```

**✅ Correct: Use runtime assertions**

```typescript
import { assert } from '~src/utils/types/type-guards';

it('should handle optional values', () => {
  const result = someFunction();

  assert(result, 'Function should return a result');
  expect(result.value).toBe('expected');
  expect(result.status).toBe('success');
});
```

### Why conditional expects are problematic

1. **Silent failures**: If condition is false, the test does not run any assertions and passes incorrectly
2. **Unclear intent**: Ambiguous whether condition failing should pass or fail
3. **Reduced coverage**: Conditional paths may not be tested consistently
4. **Debugging difficulty**: Hard to determine why a test passed when it should have failed

### Use runtime assertions for type narrowing

**✅ Preferred patterns**

```typescript
// For nullable values
assert(value !== null, 'Value should not be null');
expect(value.property).toBe('expected');

// For optional properties
assert(obj.optionalProp, 'Optional property should be defined');
expect(obj.optionalProp.nested).toBe('value');

// For array length
assert(array.length > 0, 'Array should not be empty');
expect(array[0]).toBe('first item');
```

## Test reliability

### Every test should have deterministic assertions

- Each test should always run the same number of assertions
- Use `assert()` or similar runtime guards to ensure preconditions
- Fail fast with clear error messages when preconditions aren't met

### Prefer explicit failure over silent success

```typescript
// ❌ May silently pass if array is empty
if (results.length > 0) {
  expect(results[0]).toBe('expected');
}

// ✅ Explicitly fails if array is empty
assert(results.length > 0, 'Results array should not be empty');
expect(results[0]).toBe('expected');
```

## Type safety in tests

- Import and use project-specific assertion utilities
- Use TypeScript's type narrowing after assertions
- Ensure tests fail clearly when type assumptions are violated

```typescript
import { assert, assertIsNonNullable } from '~src/utils/types/type-guards';

it('processes user data correctly', () => {
  const user = getUserData();

  assertIsNonNullable(user, 'User data should be available');
  // TypeScript now knows user is non-null
  expect(user.name).toBe('John Doe');
});
```

## DOM environment

A test that renders into a DOM runs under happy-dom, which starts and runs faster than jsdom. Under Vitest, set `environment: 'happy-dom'` or open the file with the `// @vitest-environment happy-dom` pragma; under Jest, use the `@happy-dom/jest-environment` package. A test that constructs a window directly uses happy-dom's `Window` rather than `JSDOM`.

Use jsdom only for a test that depends on a behavior that happy-dom lacks, and name that behavior in a comment at the opt-in, so that a reader can check whether happy-dom has since gained it.

```typescript
// ✅ Good: The opt-in names what happy-dom lacks
// @vitest-environment jsdom
// happy-dom lacks <the behavior on which this test depends>.

// ❌ Avoid: jsdom by habit
// @vitest-environment jsdom
```

## External programs

The `testing-conventions` skill states the rule: Code calls an external program through an adapter, and its tests pass a fake. In TypeScript, the adapter is a type, the code takes it as a parameter whose default is the real adapter, and the test passes an object literal. Prefer the parameter to module mocking (`vi.mock`), which leaves the dependency out of the signature and lets the code keep calling the program directly.

```typescript
// ✅ Good: The code receives git, and the test supplies its answers
export interface Git {
  listTrackedFiles(root: string): string[];
}

export const realGit: Git = {
  listTrackedFiles: (root) =>
    execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean),
};

export function findSkillFiles(root: string, git: Git = realGit): string[] {
  return git.listTrackedFiles(root).filter((path) => path.endsWith('/SKILL.md'));
}

it('returns only the tracked SKILL.md files', () => {
  const git: Git = { listTrackedFiles: () => ['a/SKILL.md', 'a/notes.md'] };
  expect(findSkillFiles('/repo', git)).toStrictEqual(['a/SKILL.md']);
});

// ❌ Avoid: The test builds a real repository to produce the same input
it('returns only the tracked SKILL.md files', () => {
  execFileSync('git', ['init'], { cwd: scratch });
  // ...write the files, then `git add` and `git commit`...
  expect(findSkillFiles(scratch)).toStrictEqual(['a/SKILL.md']);
});
```

Only `realGit` has a test that runs git, and that test checks that `listTrackedFiles` parses the output of `git ls-files`.

## Console and stream output

The `testing-conventions` skill states the rule: A passing test prints nothing beyond the runner's report. These are the TypeScript techniques for applying it. Each helper restores what it replaced when its `using` scope ends.

- **Console calls under Vitest:** `silenceConsole` from `@williamthorsen/toolbelt.vitest` silences the named console methods and returns a spy for each one. To assert on the output, pass a spy to `listConsoleLines` from `@williamthorsen/toolbelt.vitest/candidate`, which returns one line per call.
- **Rendered stream output:** `captureStdio` from `@williamthorsen/toolbelt.testing` buffers what is written to stdout and stderr, including format specifiers and inspected objects. Pass `includeConsole: true` when the code reports through `console`.

```typescript
import { silenceConsole } from '@williamthorsen/toolbelt.vitest';
import { listConsoleLines } from '@williamthorsen/toolbelt.vitest/candidate';

it('if a deprecated option is passed, warns once', () => {
  using silent = silenceConsole(['warn']);
  parseOptions({ legacy: true });
  expect(listConsoleLines(silent.warn)).toStrictEqual([expect.stringContaining('deprecated')]);
});
```

When the project does not depend on these packages, spy on the method with the runner, and restore the spy in `afterEach` or through the runner's `restoreMocks` option:

```typescript
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
```

Under Jest, `jest.spyOn` takes the same form.

## Time-driven behavior

The `testing-conventions` skill states the rule: A test of time-driven behavior controls the clock. Under Vitest, call `vi.useFakeTimers()` in `beforeEach` and `vi.useRealTimers()` in `afterEach`, and move time with `vi.advanceTimersByTimeAsync`. Prefer it to `vi.advanceTimersByTime`, because it also settles the promises that the fired timers start, so that code that awaits between ticks keeps pace with the clock. Jest takes the same calls on `jest`.

```typescript
// ✅ Good: The test advances the clock past the next tick and asserts the count
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('when stopped, does not poll again', async () => {
  const fetchStatus = vi.fn();
  const poller = startPolling(fetchStatus, { intervalMs: 20 });
  await vi.advanceTimersByTimeAsync(20);
  expect(fetchStatus).toHaveBeenCalledTimes(1);

  poller.stop();
  await vi.advanceTimersByTimeAsync(40);
  expect(fetchStatus).toHaveBeenCalledTimes(1);
});

// ❌ Avoid: The test sleeps on real time, and fails when load delays a tick past the sleep
it('when stopped, does not poll again', async () => {
  const fetchStatus = vi.fn();
  const poller = startPolling(fetchStatus, { intervalMs: 20 });
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(fetchStatus).toHaveBeenCalledTimes(1);

  poller.stop();
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(fetchStatus).toHaveBeenCalledTimes(1);
});
```

## Running under load

To read a test's duration on an idle machine, run its file with `vitest run <file> --reporter=verbose`, which prints every test's duration. The default reporter prints a duration only for a test slower than `slowTestThreshold`.

To run a changed test under load, start several copies of `vitest run <file> --repeats <n>` at once, so that they compete for the CPU. Run Vitest directly: A wrapper that runs one heavy command at a time on the machine, such as nmr's machine lock, makes the copies wait for each other, and the machine never comes under load. A project whose tests run against a repo-root config passes the same `--config` that its test script passes.

Vitest fails a test at its timeout but does not stop the test's body: The body keeps running and can act on the next test's render or state, which is the cascade that `testing-conventions` describes. Vitest aborts the `signal` of the test's context at the timeout, so a body that passes that signal to the work that it awaits stops with the test.
