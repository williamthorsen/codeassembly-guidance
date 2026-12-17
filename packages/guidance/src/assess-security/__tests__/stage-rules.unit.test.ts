import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRulesManifest } from '../rules-manifest.ts';
import { type GitRunner, stageSemgrepRules } from '../stage-rules.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { SEMGREP_RULES_SOURCE } from '../tools.ts';

/** The checkout that the fake fetch produces: rule files, fixtures, and files outside the rules. */
const CHECKOUT: Readonly<Record<string, string>> = {
  'python/flask/tainted.yaml': buildRules([{ id: 'tainted', owasp: true }]),
  'python/flask/mixed.yml': buildRules([
    { id: 'mixed-owasp', owasp: true },
    { id: 'mixed-style', owasp: false },
  ]),
  'python/flask/style.yaml': buildRules([{ id: 'style', owasp: false }]),
  'python/flask/tainted.test.yaml': buildRules([{ id: 'fixture', owasp: true }]),
  'python/flask/tainted.fixed.yaml': buildRules([{ id: 'fixed', owasp: true }]),
  'stats/owasp.yaml': buildRules([{ id: 'stats', owasp: true }]),
  'apex/lang/security/sharing.yaml': buildRules([{ id: 'pro-only', owasp: true }]),
  'yaml/broken.yaml': 'rules: [unclosed',
  'template.yaml': 'name: not a rule file\n',
};

describe('stageSemgrepRules', () => {
  it('fetches the pinned commit and stages each OWASP-tagged rule at its relative path', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'home', 'rules');
    const calls: string[][] = [];

    const staged = stageSemgrepRules(buildOptions(scratch, rulesDir), buildGit(calls));

    expect(calls).toEqual([
      ['init', '--quiet'],
      ['remote', 'add', 'origin', SEMGREP_RULES_SOURCE.url],
      ['fetch', '--quiet', '--depth', '1', 'origin', SEMGREP_RULES_SOURCE.commit],
      ['checkout', '--quiet', 'FETCH_HEAD'],
    ]);
    expect(staged).toEqual({
      rulesDir,
      source: SEMGREP_RULES_SOURCE.url,
      commit: SEMGREP_RULES_SOURCE.commit,
      rules: 2,
      stagedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(readdirSync(path.join(rulesDir, 'python', 'flask')).toSorted()).toEqual(['mixed.yml', 'tainted.yaml']);
    expect(readRulesManifest(rulesDir)).toMatchObject({ commit: SEMGREP_RULES_SOURCE.commit, rules: 2 });
  });

  it('keeps only the tagged rules of a file that mixes them with untagged ones', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');

    stageSemgrepRules(buildOptions(scratch, rulesDir), buildGit([]));

    expect(parse(readFileSync(path.join(rulesDir, 'python', 'flask', 'mixed.yml'), 'utf8'))).toEqual({
      rules: [{ id: 'mixed-owasp', metadata: { owasp: ['A03:2021 - Injection'] } }],
    });
  });

  it('refuses a non-empty directory without --replace, and leaves it in place', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');
    mkdirSync(rulesDir);
    writeFileSync(path.join(rulesDir, 'mine.yaml'), 'rules: []\n');

    expect(() => stageSemgrepRules(buildOptions(scratch, rulesDir), buildGit([]))).toThrow(/pass --replace/);
    expect(existsSync(path.join(rulesDir, 'mine.yaml'))).toBe(true);
  });

  it('refuses to replace a directory that does not hold a staged ruleset', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');
    mkdirSync(rulesDir);
    writeFileSync(path.join(rulesDir, 'mine.yaml'), 'rules: []\n');

    expect(() => stageSemgrepRules({ ...buildOptions(scratch, rulesDir), replace: true }, buildGit([]))).toThrow(
      /does not contain a staged ruleset/,
    );
    expect(existsSync(path.join(rulesDir, 'mine.yaml'))).toBe(true);
  });

  it('replaces a staged ruleset with --replace', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');
    stageSemgrepRules(buildOptions(scratch, rulesDir), buildGit([]));
    writeFileSync(path.join(rulesDir, 'stale.yaml'), 'rules: []\n');

    stageSemgrepRules({ ...buildOptions(scratch, rulesDir), replace: true }, buildGit([]));

    expect(existsSync(path.join(rulesDir, 'stale.yaml'))).toBe(false);
  });

  it('removes its scratch checkout and creates no ruleset when the fetch fails', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');
    const tmpdir = path.join(scratch, 'tmp');
    mkdirSync(tmpdir);
    expect(() => stageSemgrepRules({ ...buildOptions(scratch, rulesDir), tmpdir }, failFetch)).toThrow(/fetch/);
    expect(readdirSync(tmpdir)).toEqual([]);
    expect(existsSync(rulesDir)).toBe(false);
  });
  it('keeps the staged ruleset when --replace meets a failing fetch', () => {
    const scratch = makeScratchDir('stage-rules-');
    const rulesDir = path.join(scratch, 'rules');
    stageSemgrepRules(buildOptions(scratch, rulesDir), buildGit([]));

    expect(() => stageSemgrepRules({ ...buildOptions(scratch, rulesDir), replace: true }, failFetch)).toThrow(/fetch/);
    expect(readRulesManifest(rulesDir)).toMatchObject({ commit: SEMGREP_RULES_SOURCE.commit, rules: 2 });
  });
});

describe('stage-semgrep-rules command', () => {
  it('stages into --rules-dir and reports the manifest', () => {
    const scratch = makeScratchDir('stage-rules-');
    const context = buildContext(scratch, {
      tmpdir: scratch,
      tree: { git: buildGit([]), archive: () => {} },
    });

    const result = runCli(['stage-semgrep-rules', '--rules-dir', 'rules'], context);

    expect(result).toMatchObject({ ok: true, rulesDir: path.join(scratch, 'rules'), rules: 2 });
  });

  it('reports invalid-args for a non-empty directory without --replace', () => {
    const scratch = makeScratchDir('stage-rules-');
    mkdirSync(path.join(scratch, 'rules'));
    writeFileSync(path.join(scratch, 'rules', 'mine.yaml'), '');

    const result = runCli(['stage-semgrep-rules', '--rules-dir', 'rules'], buildContext(scratch, { tmpdir: scratch }));

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Builds a fake git that records each call and writes the fixture checkout on `checkout`. */
function buildGit(calls: string[][]): GitRunner {
  return (args, root) => {
    calls.push([...args]);
    if (args[0] === 'checkout') {
      for (const [relative, content] of Object.entries(CHECKOUT)) {
        mkdirSync(path.join(root, path.dirname(relative)), { recursive: true });
        writeFileSync(path.join(root, relative), content);
      }
    }
    return '';
  };
}

/** Builds staging options with a scratch tmpdir, a fixed clock, and `--replace` off. */
function buildOptions(scratch: string, rulesDir: string) {
  return { rulesDir, tmpdir: scratch, replace: false, now: new Date('2026-01-01T00:00:00.000Z') };
}

/** Serializes rule entries as a semgrep rule file, tagging with `metadata.owasp` those marked `owasp`. */
function buildRules(rules: ReadonlyArray<{ id: string; owasp: boolean }>): string {
  const lines = ['rules:'];
  for (const rule of rules) {
    lines.push(
      `  - id: ${rule.id}`,
      rule.owasp ? `    metadata:\n      owasp:\n        - 'A03:2021 - Injection'` : '    metadata: {}',
    );
  }
  return `${lines.join('\n')}\n`;
}

/** A git whose fetch fails, as on a machine without network access. */
function failFetch(args: readonly string[]): string {
  if (args[0] === 'fetch') throw new Error('git fetch failed: could not resolve host');
  return '';
}

// endregion | Helpers
