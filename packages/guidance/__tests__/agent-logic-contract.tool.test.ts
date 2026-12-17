import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { makeScratchDir } from '../src/test-utils/make-scratch-dir.ts';

// The parts of the `codeassembly-agent-logic` CLI on which the convert-agent-prompt skill's procedure relies. A failure
// here means that the skill's procedure needs review against the installed release before the upgrade lands.
const CITED_RULES_SECTIONS = [
  'Ambient instructions',
  'Findings',
  'Passages you cannot convert',
  'Quotes',
  'Rule tables',
  'What to extract',
];
const FIXTURES_DIR = path.join(import.meta.dirname, 'fixtures', 'agent-logic');
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const PROMPT_PATH = path.join(FIXTURES_DIR, 'prompt.md');
const SKILL_PATH = path.join(PACKAGE_ROOT, 'content', 'skills', 'convert-agent-prompt', 'SKILL.md');

// The fields of the output config that the skill's report reads; every other field is left unchecked.
const transitionSchema = z.object({ meta: z.object({ inferred: z.boolean().optional() }).optional() });
const outputConfigSchema = z.object({
  meta: z.object({ ambient: z.unknown(), unconverted: z.unknown() }),
  states: z.record(
    z.string(),
    z.object({
      always: z.array(transitionSchema).optional(),
      on: z.record(z.string(), z.array(transitionSchema)).optional(),
    }),
  ),
});

const binPath = resolveAgentLogicBin();

describe('codeassembly-agent-logic contract of the convert-agent-prompt skill', () => {
  let scratch: string;

  beforeEach(() => {
    scratch = makeScratchDir('agent-logic-contract-');
  });

  describe('rules', () => {
    const headings = new Set(
      runAgentLogic(['rules'])
        .stdout.split('\n')
        .filter((line) => line.startsWith('#'))
        .map((line) => line.replace(/^#+\s*/, '')),
    );

    it.each(CITED_RULES_SECTIONS)('prints the cited section "%s"', (section) => {
      expect(headings.has(section), `\`rules\` no longer prints the section "${section}"`).toBe(true);
    });

    it.each(CITED_RULES_SECTIONS)('is cited by the skill as "%s"', (section) => {
      expect(readFileSync(SKILL_PATH, 'utf8'), `SKILL.md no longer cites "${section}"`).toContain(`"${section}"`);
    });
  });

  it.each(['convert', 'check-coverage', 'rules'])('offers the %s command', (command) => {
    expect(runAgentLogic(['--help']).stdout, `the CLI no longer offers \`${command}\``).toMatch(
      new RegExp(String.raw`^\s+${command}\s`, 'm'),
    );
  });

  it('offers the --problems-file option of convert', () => {
    expect(runAgentLogic(['convert', '--help']).stdout, '`convert` no longer offers `--problems-file`').toContain(
      '--problems-file',
    );
  });

  describe('convert', () => {
    it('exits 0 and writes the config for a valid draft', () => {
      const outputPath = path.join(scratch, 'out.json');

      expect(convert('draft.valid.json', outputPath).status, '`convert` exit code 0').toBe(0);
      expect(existsSync(outputPath)).toBe(true);
    });

    it('writes the output fields that the skill reports from', () => {
      const outputPath = path.join(scratch, 'out.json');
      convert('draft.valid.json', outputPath);
      const output = outputConfigSchema.parse(JSON.parse(readFileSync(outputPath, 'utf8')));
      const transitions = Object.values(output.states).flatMap((state) => [
        ...Object.values(state.on ?? {}).flat(),
        ...(state.always ?? []),
      ]);

      expect(Array.isArray(output.meta.unconverted), 'the output no longer has `meta.unconverted`').toBe(true);
      expect(Array.isArray(output.meta.ambient), 'the output no longer has `meta.ambient`').toBe(true);
      expect(
        transitions.some((transition) => transition.meta?.inferred === true),
        'no transition of the output has `meta.inferred`',
      ).toBe(true);
    });

    it('exits 1 and writes the problems file for a draft with problems', () => {
      const problemsPath = path.join(scratch, 'problems.json');

      expect(convert('draft.problems.json', path.join(scratch, 'out.json'), problemsPath).status).toBe(1);
      expect(existsSync(problemsPath), '`--problems-file` was not written on exit 1').toBe(true);
    });

    it('exits 2 for a missing draft file', () => {
      expect(convert(path.join(scratch, 'missing.json'), path.join(scratch, 'out.json')).status).toBe(2);
    });

    it('exits 3 and writes nothing for an out-of-scope draft', () => {
      const outputPath = path.join(scratch, 'out.json');

      expect(convert('draft.out-of-scope.json', outputPath).status, '`convert` exit code 3').toBe(3);
      expect(existsSync(outputPath)).toBe(false);
    });
  });

  describe('check-coverage', () => {
    it('exits 0 for a map that covers every block', () => {
      expect(checkCoverage('coverage-map.complete.json').status).toBe(0);
    });

    it('exits 1 and lists the unmapped block as `line <N>: <opening words>`', () => {
      const result = checkCoverage('coverage-map.incomplete.json');

      expect(result.status).toBe(1);
      expect(result.stdout).toMatch(/^line 1: You reset passwords/m);
    });

    it('exits 2 for a missing map file', () => {
      expect(checkCoverage(path.join(scratch, 'missing.json')).status).toBe(2);
    });
  });
});

// region | Helpers

/** Runs `check-coverage` on the fixture prompt with the map named by a fixture name or an absolute path. */
function checkCoverage(map: string): CliResult {
  return runAgentLogic(['check-coverage', PROMPT_PATH, path.resolve(FIXTURES_DIR, map)]);
}

/** Runs `convert` on the fixture prompt with the draft named by a fixture name or an absolute path. */
function convert(draft: string, outputPath: string, problemsPath?: string): CliResult {
  const options = problemsPath === undefined ? [] : ['--problems-file', problemsPath];
  return runAgentLogic(['convert', ...options, PROMPT_PATH, path.resolve(FIXTURES_DIR, draft), outputPath]);
}

/** Returns the path of the `agent-logic` bin of the installed package. */
function resolveAgentLogicBin(): string {
  const manifestPath = path.join(PACKAGE_ROOT, 'node_modules', 'codeassembly-agent-logic', 'package.json');
  const manifest = z
    .object({ bin: z.object({ 'agent-logic': z.string() }) })
    .parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  return path.join(path.dirname(manifestPath), manifest.bin['agent-logic']);
}

/** Runs the installed `agent-logic` CLI. */
function runAgentLogic(args: ReadonlyArray<string>): CliResult {
  const result = spawnSync(process.execPath, [binPath, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout };
}

/** The exit status and standard output of one CLI run. */
interface CliResult {
  status: number | null;
  stdout: string;
}

// endregion | Helpers
