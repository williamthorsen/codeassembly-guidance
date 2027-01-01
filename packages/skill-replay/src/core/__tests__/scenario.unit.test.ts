import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import { loadScenarioSet, ScenarioError } from '../scenario.ts';

const SET_YAML = `skill: create-ticket
collections: [atlassian]
allow: [yq]
stubs:
  gh:
    - args: [auth, status]
      stdout: Logged in
trials: 2
`;

const PLAIN_YAML = `name: plain
prompt: /create-ticket Add a widget export
repo:
  files:
    README.md: overridden
stubs:
  gh:
    - args: [issue, create]
      stdout: https://github.com/example-org/example-repo/issues/12
      once: true
assertions:
  - called: { program: gh, args: [issue, create], hasFlag: [--body-file] }
  - output: { line: '^Created' }
maxTurns: 10
`;

describe(loadScenarioSet, () => {
  it('merges the base files, stubs, and defaults into each scenario', () => {
    const dir = makeSet({ 'plain.yaml': PLAIN_YAML });

    const set = loadScenarioSet(dir);

    expect(set.skill).toBe('create-ticket');
    expect(set.collections).toEqual(['atlassian']);
    expect(set.allow).toEqual(['yq']);
    const [scenario] = set.scenarios;
    expect(scenario?.repo).toEqual({
      branch: 'add-widget-export',
      origin: 'https://github.com/example-org/example-repo.git',
      files: { '.agents/preferences.yaml': 'project:\n  slug: demo\n', 'README.md': 'overridden' },
    });
    expect(scenario?.stubs['gh']?.map((rule) => rule.args)).toEqual([
      ['issue', 'create'],
      ['auth', 'status'],
    ]);
    expect(scenario?.stubs['gh']?.[0]).toMatchObject({ once: true, exitCode: 0, stderr: '' });
    expect(scenario).toMatchObject({ trials: 2, maxTurns: 10, timeoutSeconds: 600 });
    expect(scenario?.captureFlags).toEqual(['--body-file', '--fields-json-input', '--file']);
    expect(scenario?.assertions[0]).toEqual({
      called: { program: 'gh', args: ['issue', 'create'], hasFlag: ['--body-file'], lacksFlag: [], flagValue: {} },
    });
  });

  it('accepts a null origin for a repository without a remote', () => {
    const dir = makeSet({ 'local.yaml': PLAIN_YAML.replace('repo:\n', 'repo:\n  origin: null\n') });

    expect(loadScenarioSet(dir).scenarios[0]?.repo.origin).toBeNull();
  });

  it('names the file and the field of an unknown key', () => {
    const dir = makeSet({ 'bad.yaml': PLAIN_YAML.replace('maxTurns: 10', 'maxTurn: 10') });

    expect(() => loadScenarioSet(dir)).toThrow(ScenarioError);
    expect(() => loadScenarioSet(dir)).toThrow(/bad\.yaml: \(root\): Unrecognized key: "maxTurn"/u);
  });

  it('names the path of a bad field inside an assertion', () => {
    const dir = makeSet({ 'bad.yaml': PLAIN_YAML.replace('hasFlag: [--body-file]', 'hasFlag: --body-file') });

    expect(() => loadScenarioSet(dir)).toThrow(/bad\.yaml: assertions\.0/u);
  });

  it('rejects two scenarios with one name', () => {
    const dir = makeSet({ 'a.yaml': PLAIN_YAML, 'b.yaml': PLAIN_YAML });

    expect(() => loadScenarioSet(dir)).toThrow(/two scenarios are named plain/u);
  });

  it('reports YAML that does not parse', () => {
    const dir = makeSet({ 'broken.yaml': 'name: [unclosed\n' });

    expect(() => loadScenarioSet(dir)).toThrow(/broken\.yaml: /u);
  });
});

// region | Helpers

/** Creates a scenario set with a base preferences file and the given scenario files. */
function makeSet(scenarios: Record<string, string>): string {
  const tree = disposeOnTestFinished(
    createTempTree(
      {
        '_base/set.yaml': SET_YAML,
        '_base/.agents/preferences.yaml': 'project:\n  slug: demo\n',
        '_base/README.md': 'base',
        ...scenarios,
      },
      { prefix: 'skill-replay-scenario-' },
    ),
  );
  return tree.dir;
}

// endregion | Helpers
