import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { captureStdio } from '@williamthorsen/toolbelt.testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readPreferences, readProjectPreferences } from '../read-preferences.ts';

describe(readPreferences, () => {
  let workRoot: string;
  let projectDir: string;
  let homeDir: string;

  beforeEach(async () => {
    workRoot = makeScratchDir('derive-session-context-prefs-');
    projectDir = path.join(workRoot, 'project');
    homeDir = path.join(workRoot, 'home');
    await mkdir(projectDir, { recursive: true });
    await mkdir(homeDir, { recursive: true });
  });

  it('returns an empty preferences object when neither file exists', async () => {
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences).toEqual({});
    expect(result.sources).toEqual({});
  });

  it('reads project-only preferences', async () => {
    await writeProjectYaml(projectDir, 'project:\n  slug: my-project\n  ticket_ref_prefix: "#"\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.project).toEqual({ slug: 'my-project', ticket_ref_prefix: '#' });
    expect(result.sources.project).toBe(path.join(projectDir, '.agents', 'preferences.yaml'));
    expect(result.sources.global).toBeUndefined();
  });

  it('reads global-only preferences', async () => {
    await writeGlobalYaml(homeDir, 'scm: github\nproject:\n  slug: global-default\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.scm).toBe('github');
    expect(result.preferences.project?.slug).toBe('global-default');
    expect(result.sources.global).toBe(path.join(homeDir, '.agents', 'preferences.yaml'));
    expect(result.sources.project).toBeUndefined();
  });

  it('merges a section that both files contain key by key, with project values taking precedence', async () => {
    await writeGlobalYaml(homeDir, 'scm: github\nproject:\n  slug: global-default\n  ticket_ref_prefix: "#"\n');
    await writeProjectYaml(projectDir, 'project:\n  slug: my-project\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.scm).toBe('github');
    expect(result.preferences.project).toEqual({ slug: 'my-project', ticket_ref_prefix: '#' });
    expect(result.sources.project).toBeDefined();
    expect(result.sources.global).toBeDefined();
  });

  it('keeps a global ticket.base_url when the project ticket section sets other keys only', async () => {
    await writeGlobalYaml(homeDir, 'ticket:\n  base_url: https://org.atlassian.net/browse/\n');
    await writeProjectYaml(projectDir, "ticket:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.ticket).toEqual({ base_url: 'https://org.atlassian.net/browse/' });
  });

  it('takes an explicitly empty project value over a global one', async () => {
    await writeGlobalYaml(homeDir, 'ticket:\n  base_url: https://org.atlassian.net/browse/\n');
    await writeProjectYaml(projectDir, "ticket:\n  base_url: ''\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.ticket).toEqual({ base_url: '' });
  });

  it('replaces the global artifacts.paths whole with the project one', async () => {
    await writeGlobalYaml(
      homeDir,
      'artifacts:\n  base_dir: ~/global\n  paths:\n    chats: g-chats\n    plans: g-plans\n',
    );
    await writeProjectYaml(projectDir, 'artifacts:\n  paths:\n    chats: p-chats\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.artifacts).toEqual({ base_dir: '~/global', paths: { chats: 'p-chats' } });
  });

  it('replaces the global repository.default_remote whole with the project one', async () => {
    await writeGlobalYaml(homeDir, 'repository:\n  default_remote:\n    name: upstream\n    default_branch: trunk\n');
    await writeProjectYaml(projectDir, 'repository:\n  default_remote:\n    default_branch: main\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.repository).toEqual({ default_remote: { default_branch: 'main' } });
  });

  it('lets a project section that is not an object replace the global one and rejects it', async () => {
    await writeGlobalYaml(homeDir, 'ticket:\n  base_url: https://org.atlassian.net/browse/\n');
    await writeProjectYaml(projectDir, 'ticket: none\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(/'ticket' must be an object/);
  });

  it('throws with a file-anchored message on malformed YAML', async () => {
    await writeProjectYaml(projectDir, 'project:\n  slug: [unclosed list\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(/malformed YAML/);
  });

  it('attaches the YAML parse failure as the cause', async () => {
    await writeProjectYaml(projectDir, 'project:\n  slug: [unclosed list\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toHaveProperty(
      'cause',
      expect.any(Error),
    );
  });

  it('tolerates unknown top-level keys', async () => {
    await writeProjectYaml(projectDir, 'mystery_key: "mystery value"\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences).toEqual({});
  });

  it('tolerates unknown keys inside nested sections', async () => {
    await writeProjectYaml(projectDir, 'artifacts:\n  enabled: true\n  base_dir: ~/foo\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.artifacts).toEqual({ base_dir: '~/foo' });
  });

  it('tolerates a mix of unknown top-level and nested keys', async () => {
    await writeProjectYaml(
      projectDir,
      [
        'artifacts:',
        '  enabled: true',
        '  base_dir: ~/ai-artifacts',
        'merge_commit:',
        "  title_format: '[{ticket_ref}] {title}'",
        'scm: github',
        'project:',
        '  slug: my-project',
        'worktrees:',
        '  location: sibling',
        '',
      ].join('\n'),
    );
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences).toEqual({
      artifacts: { base_dir: '~/ai-artifacts' },
      scm: 'github',
      project: { slug: 'my-project' },
    });
  });

  it('throws with the offending key path when `scm` is outside the allowed enum', async () => {
    await writeProjectYaml(projectDir, 'scm: gitlab\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'scm' must be "github" or "bitbucket"/,
    );
  });

  it('falls back to the legacy `platform` key and warns when `scm` is absent', async () => {
    using stdio = captureStdio();
    await writeProjectYaml(projectDir, 'platform: bitbucket\n');

    const result = await readPreferences({ cwd: projectDir, home: homeDir });

    expect(result.preferences.scm).toBe('bitbucket');
    expect(stdio.stderr).toContain("'platform' key is deprecated");
  });

  it('warns once about the legacy `platform` key when both files set it', async () => {
    using stdio = captureStdio();
    await writeGlobalYaml(homeDir, 'platform: github\n');
    await writeProjectYaml(projectDir, 'platform: bitbucket\n');
    await readPreferences({ cwd: projectDir, home: homeDir });
    expect(stdio.stderr.split("'platform' key is deprecated")).toHaveLength(2);
  });

  it('prefers `scm` over the legacy `platform` key and does not warn', async () => {
    using stdio = captureStdio();
    await writeProjectYaml(projectDir, 'scm: bitbucket\nplatform: github\n');

    const result = await readPreferences({ cwd: projectDir, home: homeDir });

    expect(result.preferences.scm).toBe('bitbucket');
    expect(stdio.stderr).toBe('');
  });

  it('throws with the offending key path when a consumed string field has the wrong type', async () => {
    await writeProjectYaml(projectDir, 'artifacts:\n  base_dir: 42\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'artifacts\.base_dir' must be a string/,
    );
  });

  it('throws with the offending key path when a consumed nested string field has the wrong type', async () => {
    await writeProjectYaml(projectDir, 'repository:\n  default_remote:\n    name: 1234\n    default_branch: main\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'repository\.default_remote\.name' must be a string/,
    );
  });

  it('reads ticket.base_url', async () => {
    await writeProjectYaml(projectDir, 'ticket:\n  base_url: https://org.atlassian.net/browse/\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.ticket).toEqual({ base_url: 'https://org.atlassian.net/browse/' });
  });

  it('ignores ticket.title_format, which the deriver does not consume', async () => {
    await writeProjectYaml(projectDir, "ticket:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.ticket).toEqual({});
  });

  it('throws with the offending key path when ticket.base_url has the wrong type', async () => {
    await writeProjectYaml(projectDir, 'ticket:\n  base_url: 42\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'ticket\.base_url' must be a string/,
    );
  });

  it('takes merge.approval from the project file over the global file', async () => {
    await writeGlobalYaml(homeDir, 'merge:\n  approval: auto\n');
    await writeProjectYaml(projectDir, 'merge:\n  approval: ask\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.merge).toEqual({ approval: 'ask' });
  });

  it('keeps a global merge.approval when the project merge section sets other keys only', async () => {
    await writeGlobalYaml(homeDir, 'merge:\n  approval: auto\n');
    await writeProjectYaml(projectDir, "merge:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.merge).toEqual({ approval: 'auto' });
  });

  it('omits merge when neither file sets merge.approval', async () => {
    await writeProjectYaml(projectDir, "merge:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.merge).toBeUndefined();
  });

  it('throws with the offending key path when merge.approval is outside the allowed enum', async () => {
    await writeProjectYaml(projectDir, 'merge:\n  approval: never\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'merge\.approval' must be "ask" or "auto"/,
    );
  });

  it('takes merge.strategy and merge.deletion_strategy from the project file over the global file', async () => {
    await writeGlobalYaml(homeDir, 'merge:\n  strategy: rebase\n  deletion_strategy: none\n');
    await writeProjectYaml(projectDir, 'merge:\n  strategy: merge\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.merge).toEqual({ strategy: 'merge', deletion_strategy: 'none' });
  });

  it('throws with the file, the key path, and the accepted values when merge.strategy is invalid', async () => {
    await writeProjectYaml(projectDir, 'merge:\n  strategy: fast\n');
    const projectPath = path.join(projectDir, '.agents', 'preferences.yaml');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      `${projectPath}: preferences: 'merge.strategy' must be "merge", "rebase", or "squash" (got "fast")`,
    );
  });

  it('names the global file when its merge.deletion_strategy is invalid, even under a valid project value', async () => {
    await writeGlobalYaml(homeDir, 'merge:\n  deletion_strategy: all\n');
    await writeProjectYaml(projectDir, 'merge:\n  deletion_strategy: none\n');
    const globalPath = path.join(homeDir, '.agents', 'preferences.yaml');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      `${globalPath}: preferences: 'merge.deletion_strategy' must be "both", "none", or "remote" (got "all")`,
    );
  });

  it('takes pr.initial_state from the project file over the global file', async () => {
    await writeGlobalYaml(homeDir, 'pr:\n  initial_state: draft\n');
    await writeProjectYaml(projectDir, 'pr:\n  initial_state: ready\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.pr).toEqual({ initial_state: 'ready' });
  });

  it('keeps a global pr.initial_state when the project pr section sets other keys only', async () => {
    await writeGlobalYaml(homeDir, 'pr:\n  initial_state: ready\n');
    await writeProjectYaml(projectDir, "pr:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.pr).toEqual({ initial_state: 'ready' });
  });

  it('omits pr when neither file sets pr.initial_state', async () => {
    await writeProjectYaml(projectDir, "pr:\n  title_format: '{title}'\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.pr).toBeUndefined();
  });

  it('throws with the offending key path when pr.initial_state is outside the allowed enum', async () => {
    await writeProjectYaml(projectDir, 'pr:\n  initial_state: open\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'pr\.initial_state' must be "draft" or "ready"/,
    );
  });

  it('throws with the offending key path when the pr section is not an object', async () => {
    await writeProjectYaml(projectDir, 'pr: draft\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(/'pr' must be an object/);
  });

  it('reads the Linear team when Linear is the one enabled integration', async () => {
    await writeProjectYaml(
      projectDir,
      'integrations:\n  jira:\n    enabled: false\n  linear:\n    enabled: true\n    team: ABC\n',
    );
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.linear_team).toBe('ABC');
  });

  it('omits the Linear team when another integration is also enabled', async () => {
    await writeProjectYaml(
      projectDir,
      'integrations:\n  jira:\n    enabled: true\n  linear:\n    enabled: true\n    team: ABC\n',
    );
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.linear_team).toBeUndefined();
  });

  it('omits the Linear team when integrations.linear.team is empty', async () => {
    await writeProjectYaml(projectDir, "integrations:\n  linear:\n    enabled: true\n    team: ''\n");
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.linear_team).toBeUndefined();
  });

  it('ignores a Linear integration that only the global file enables', async () => {
    await writeGlobalYaml(homeDir, 'integrations:\n  linear:\n    enabled: true\n    team: ABC\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.linear_team).toBeUndefined();
  });

  it('throws with the offending key path when integrations.linear.team is not a string', async () => {
    await writeProjectYaml(projectDir, 'integrations:\n  linear:\n    enabled: true\n    team: 42\n');
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'integrations\.linear\.team' must be a string/,
    );
  });

  it('takes start_ticket.directive_skills from the project file', async () => {
    await writeProjectYaml(
      projectDir,
      'start_ticket:\n  directive_skills:\n    - review-skill-run\n    - plugin:skill\n',
    );
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.directive_skills).toEqual(['review-skill-run', 'plugin:skill']);
  });

  it('ignores start_ticket.directive_skills that only the global file declares', async () => {
    await writeGlobalYaml(homeDir, 'start_ticket:\n  directive_skills:\n    - review-skill-run\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.directive_skills).toBeUndefined();
  });

  it.each([
    [
      'a scalar',
      'start_ticket:\n  directive_skills: review-skill-run\n',
      /'start_ticket\.directive_skills' must be a list/,
    ],
    [
      'an empty entry',
      "start_ticket:\n  directive_skills:\n    - ''\n",
      /'start_ticket\.directive_skills\[0\]' must be/,
    ],
    [
      'a non-string entry',
      'start_ticket:\n  directive_skills:\n    - 42\n',
      /'start_ticket\.directive_skills\[0\]' must be/,
    ],
    ['a non-object section', 'start_ticket: yes\n', /'start_ticket' must be an object/],
  ])('throws with the offending key path on %s', async (_label, yaml, pattern) => {
    await writeProjectYaml(projectDir, yaml);
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(pattern);
  });

  it('takes triage_feedback.defer_days from the project file over the global file', async () => {
    await writeGlobalYaml(homeDir, 'triage_feedback:\n  defer_days: 30\n');
    await writeProjectYaml(projectDir, 'triage_feedback:\n  defer_days: 14\n');
    const result = await readPreferences({ cwd: projectDir, home: homeDir });
    expect(result.preferences.triage_feedback).toEqual({ defer_days: 14 });
  });

  it.each([0, 1.5, '30'])('throws with the offending key path when triage_feedback.defer_days is %j', async (value) => {
    await writeProjectYaml(projectDir, `triage_feedback:\n  defer_days: ${JSON.stringify(value)}\n`);
    await expect(readPreferences({ cwd: projectDir, home: homeDir })).rejects.toThrow(
      /'triage_feedback\.defer_days' must be a positive integer/,
    );
  });
});

describe(readProjectPreferences, () => {
  let workRoot: string;

  beforeEach(() => {
    workRoot = makeScratchDir('read-project-preferences-');
  });

  it('returns the repository file unprojected, including keys that the deriver does not consume', async () => {
    await writeProjectYaml(workRoot, 'integrations:\n  jira:\n    project_key: ABC\n');
    expect(await readProjectPreferences(workRoot)).toEqual({ integrations: { jira: { project_key: 'ABC' } } });
  });

  it('returns an empty object when the repository file is absent', async () => {
    expect(await readProjectPreferences(workRoot)).toEqual({});
  });
});

// region | Helpers

/** Writes `body` as the project's `.agents/preferences.yaml` under `projectDir`. */
async function writeProjectYaml(projectDir: string, body: string): Promise<void> {
  const agentsDir = path.join(projectDir, '.agents');
  await mkdir(agentsDir, { recursive: true });
  await writeFile(path.join(agentsDir, 'preferences.yaml'), body, 'utf8');
}

/** Writes `body` as the global `.agents/preferences.yaml` under `homeDir`. */
async function writeGlobalYaml(homeDir: string, body: string): Promise<void> {
  const agentsDir = path.join(homeDir, '.agents');
  await mkdir(agentsDir, { recursive: true });
  await writeFile(path.join(agentsDir, 'preferences.yaml'), body, 'utf8');
}

// endregion | Helpers
