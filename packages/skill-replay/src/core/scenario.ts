import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

/** The programs that every trial stubs, so that any call to one is logged whether or not a rule answers it. */
export const ALWAYS_STUBBED = ['acli', 'gh', 'thor-jira'] as const;

/** The flags whose file a stub copies into the call log when a scenario does not name its own. */
export const DEFAULT_CAPTURE_FLAGS = ['--body-file', '--description-file', '--file'] as const;

/** The name of the file in a set's `_base/` directory that configures the set rather than the repository. */
export const SET_FILE = 'set.yaml';

const argMatcherSchema = z.union([z.string(), z.strictObject({ regex: z.string() })]);

const stubRuleSchema = z.strictObject({
  args: z.array(argMatcherSchema).default([]),
  stdout: z.string().default(''),
  stderr: z.string().default(''),
  exitCode: z.int().min(0).max(255).default(0),
  once: z.boolean().default(false),
});

const stubsSchema = z.record(z.string().min(1), z.array(stubRuleSchema));

const callMatcherSchema = z.strictObject({
  program: z.string().min(1),
  args: z.array(argMatcherSchema).default([]),
});

const assertionSchema = z.union([
  z.strictObject({
    called: callMatcherSchema.extend({
      times: z.int().min(1).optional(),
      hasFlag: z.array(z.string()).default([]),
      lacksFlag: z.array(z.string()).default([]),
      flagValue: z.record(z.string(), argMatcherSchema).default({}),
    }),
  }),
  z.strictObject({ notCalled: callMatcherSchema }),
  z.strictObject({ order: z.strictObject({ before: callMatcherSchema, after: callMatcherSchema }) }),
  z.strictObject({
    bodyFile: callMatcherSchema.extend({
      flag: z.string().default('--body-file'),
      contains: z.array(z.string()).default([]),
      lacks: z.array(z.string()).default([]),
    }),
  }),
  z.strictObject({
    artifact: z.strictObject({ glob: z.string().min(1), contains: z.array(z.string()).default([]) }),
  }),
  z.strictObject({ output: z.strictObject({ line: z.string(), present: z.boolean().default(true) }) }),
]);

const repoSchema = z.strictObject({
  branch: z.string().min(1).default('add-widget-export'),
  origin: z.string().nullable().default('https://github.com/example-org/example-repo.git'),
  files: z.record(z.string(), z.string()).default({}),
});

const scenarioFileSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u, 'Use a kebab-case name'),
  description: z.string().optional(),
  prompt: z.string().min(1),
  repo: repoSchema.prefault({}),
  stubs: stubsSchema.default({}),
  captureFlags: z.array(z.string()).optional(),
  assertions: z.array(assertionSchema).min(1),
  trials: z.int().min(1).optional(),
  maxTurns: z.int().min(1).optional(),
  timeoutSeconds: z.int().min(1).optional(),
});

const setFileSchema = z.strictObject({
  skill: z.string().min(1),
  collections: z.array(z.string().min(1)).default([]),
  allow: z.array(z.string().min(1)).default([]),
  stubs: stubsSchema.default({}),
  trials: z.int().min(1).default(3),
  maxTurns: z.int().min(1).default(40),
  timeoutSeconds: z.int().min(1).default(600),
});

export type Assertion = z.infer<typeof assertionSchema>;
export type CallMatcher = z.infer<typeof callMatcherSchema>;
export type StubRule = z.infer<typeof stubRuleSchema>;
export type Stubs = z.infer<typeof stubsSchema>;

/** One scenario with the set's shared files and defaults applied. */
export interface Scenario {
  name: string;
  description?: string | undefined;
  prompt: string;
  repo: { branch: string; origin: string | null; files: Record<string, string> };
  /** Rules per program: the scenario's own, then the set's, so that a scenario rule matches first. */
  stubs: Stubs;
  captureFlags: string[];
  assertions: Assertion[];
  trials: number;
  maxTurns: number;
  timeoutSeconds: number;
}

/** A directory of scenarios that exercise one skill. */
export interface ScenarioSet {
  skill: string;
  /** Collections that the set's skill needs, beyond those that the reference environment declares. */
  collections: string[];
  /** Programs that the set's skill needs, beyond the harness's allowlist. */
  allow: string[];
  scenarios: Scenario[];
}

/** Reports a scenario file that does not parse, naming the file and the bad field. */
export class ScenarioError extends Error {
  override name = 'ScenarioError';
}

/** Reads a scenario set: `_base/set.yaml`, the other files under `_base/` as repository files, and each `*.yaml`. */
export function loadScenarioSet(dir: string): ScenarioSet {
  const baseDir = path.join(dir, '_base');
  const setPath = path.join(baseDir, SET_FILE);
  const set = parseWith(setFileSchema, setPath);
  const baseFiles = readTree(baseDir, [SET_FILE]);

  const scenarioFiles = readdirSync(dir)
    .filter((entry) => entry.endsWith('.yaml'))
    .toSorted();
  const scenarios = scenarioFiles.map((entry) => {
    const file = parseWith(scenarioFileSchema, path.join(dir, entry));
    return resolveScenario(file, set, baseFiles);
  });

  const seen = new Set<string>();
  for (const scenario of scenarios) {
    if (seen.has(scenario.name)) throw new ScenarioError(`${dir}: two scenarios are named ${scenario.name}`);
    seen.add(scenario.name);
  }
  return { skill: set.skill, collections: set.collections, allow: set.allow, scenarios };
}

// region | Helpers

/** Parses a YAML file with `schema`, throwing a `ScenarioError` that names the file and the path of each bad field. */
function parseWith<T>(schema: z.ZodType<T>, filePath: string): T {
  let raw: unknown;
  try {
    raw = parseYaml(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ScenarioError(`${filePath}: ${describeError(error)}`);
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${filePath}: ${field}: ${issue.message}`;
  });
  throw new ScenarioError(problems.join('\n'));
}

/** Returns every file under `dir`, keyed by its path relative to `dir`, except the top-level names in `skip`. */
function readTree(dir: string, skip: ReadonlyArray<string>): Record<string, string> {
  const files: Record<string, string> = {};
  const entries = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  for (const entry of entries) {
    if (skip.includes(entry)) continue;
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isFile()) files[entry.split(path.sep).join('/')] = readFileSync(fullPath, 'utf8');
  }
  return files;
}

/** Applies the set's files, stubs, and defaults to one scenario file. */
function resolveScenario(
  file: z.infer<typeof scenarioFileSchema>,
  set: z.infer<typeof setFileSchema>,
  baseFiles: Record<string, string>,
): Scenario {
  const stubs: Stubs = {};
  const programs = new Set([...Object.keys(file.stubs), ...Object.keys(set.stubs)]);
  for (const program of programs) {
    stubs[program] = [...(file.stubs[program] ?? []), ...(set.stubs[program] ?? [])];
  }
  return {
    name: file.name,
    description: file.description,
    prompt: file.prompt,
    repo: { ...file.repo, files: { ...baseFiles, ...file.repo.files } },
    stubs,
    captureFlags: file.captureFlags ?? [...DEFAULT_CAPTURE_FLAGS],
    assertions: file.assertions,
    trials: file.trials ?? set.trials,
    maxTurns: file.maxTurns ?? set.maxTurns,
    timeoutSeconds: file.timeoutSeconds ?? set.timeoutSeconds,
  };
}

// endregion | Helpers
