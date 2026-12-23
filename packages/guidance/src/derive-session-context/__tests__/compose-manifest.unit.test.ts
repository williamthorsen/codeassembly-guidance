import { describe, expect, it } from 'vitest';

import { composeManifest } from '../compose-manifest.ts';
import type { ProjectStage } from '../read-project-stage.ts';
import type { ResolvedPreferences } from '../types.ts';

const NOW = new Date('2026-05-26T02:07:41Z');
const HOME = '/Users/test';
const CWD = '/Users/test/repos/codeassembly';

const NO_STAGE: ProjectStage = { maturity: null, sensitivity: null, audience: null };

const DEFAULT_PATHS = { chats: 'chats', devlogs: 'devlogs', plans: 'plans' };

describe(composeManifest, () => {
  // The numbered cases below are the test oracle for the manifest composer; see
  // `_data/ticket-id-extraction.md` for the canonical extraction rules.

  it('1: structured branch with workspace and work-type segments', () => {
    const prefs: ResolvedPreferences = { project: { slug: 'configs-macos' } };
    const manifest = composeManifest({
      preferences: prefs,
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'MAC-130/agents/feat/branch-manifest',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-130');
    expect(manifest.ticket_ref).toBe('MAC-130');
    expect(manifest.project_slug).toBe('configs-macos');
    expect(manifest.branch_name).toBe('MAC-130/agents/feat/branch-manifest');
  });

  it('reports the project stage, null for each undeclared value', () => {
    const base = { preferences: {}, subdirectoryStages: [], branchName: 'main', cwd: CWD, home: HOME, now: NOW };
    const undeclared = composeManifest({ ...base, projectStage: NO_STAGE });
    expect(undeclared).toMatchObject({ project_maturity: null, project_sensitivity: null, project_audience: null });
    const declared = composeManifest({
      ...base,
      projectStage: { maturity: 'hobby', sensitivity: 'low', audience: 'owner' },
    });
    expect(declared).toMatchObject({
      project_maturity: 'hobby',
      project_sensitivity: 'low',
      project_audience: 'owner',
    });
  });

  it('reports the subdirectory stages, as an empty list when none is declared', () => {
    const base = { preferences: {}, projectStage: NO_STAGE, branchName: 'main', cwd: CWD, home: HOME, now: NOW };
    expect(composeManifest({ ...base, subdirectoryStages: [] }).project_stages).toEqual([]);
    const stages = [{ path: 'experiments', maturity: 'exploration', sensitivity: null, audience: null }] as const;
    expect(composeManifest({ ...base, subdirectoryStages: stages }).project_stages).toEqual(stages);
  });

  it('2: simple branch with description', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'PT-456/fix/login-redirect',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('PT-456');
    expect(manifest.ticket_ref).toBe('PT-456');
  });

  it('3: lowercase ticket ID is normalized to uppercase', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'configs-macos' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'mac-147',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-147');
    expect(manifest.branch_name).toBe('mac-147');
  });

  it('4: non-ticket branch produces null ticket fields', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'experiment/try-new-parser',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBeNull();
    expect(manifest.ticket_ref).toBeNull();
  });

  it('5: underscore-separated branch is equivalent to slash-separated', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'configs-macos' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'MAC-130_agents_feat_branch-manifest',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-130');
  });

  it('6: sub-ticket suffix is dropped from ticket_id but preserved in branch_name', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'NMR-567.2/fix/regression',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('NMR-567');
    expect(manifest.branch_name).toBe('NMR-567.2/fix/regression');
  });

  it('7: ticket-ID-only branch', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'MAC-200',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-200');
    expect(manifest.branch_name).toBe('MAC-200');
  });

  it('8: single-letter prefix is not a valid ticket ID', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'a-1-test',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBeNull();
    expect(manifest.ticket_ref).toBeNull();
  });

  it('9: bare-numeric branch with configured Jira-style prefix', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'configs-macos', ticket_ref_prefix: 'MAC-' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: '147/feat/improve-parser',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-147');
    expect(manifest.ticket_ref).toBe('MAC-147');
  });

  it('10: bare-numeric branch without configured prefix returns the bare number', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'example-project' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: '42_fix_login-redirect',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('42');
    expect(manifest.ticket_ref).toBe('42');
  });

  it('11: bare-numeric branch with # display prefix', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'codeassembly', ticket_ref_prefix: '#' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: '152',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('152');
    expect(manifest.ticket_ref).toBe('#152');
  });

  it('12: author-prefixed lowercase branch', () => {
    const manifest = composeManifest({
      preferences: { project: { slug: 'configs-macos' } },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'wt/mac-130',
      cwd: CWD,
      home: HOME,
      now: NOW,
    });
    expect(manifest.ticket_id).toBe('MAC-130');
    expect(manifest.branch_name).toBe('wt/mac-130');
  });

  it('13: custom artifact base directory (relative path) resolves against cwd', () => {
    const cwd = '/Users/william/repos/myproject';
    const manifest = composeManifest({
      preferences: {
        project: { slug: 'myproject' },
        artifacts: { base_dir: 'ai-artifacts' },
      },
      projectStage: NO_STAGE,
      subdirectoryStages: [],
      branchName: 'MAC-200/feat/new-feature',
      cwd,
      home: HOME,
      now: NOW,
    });
    expect(manifest.artifact_base_dir).toBe('/Users/william/repos/myproject/ai-artifacts');
  });

  describe('defaults and fallbacks', () => {
    it('defaults scm to github when not configured', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.scm).toBe('github');
    });

    it('defaults merge_approval to ask when the preferences do not set merge.approval', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.merge_approval).toBe('ask');
    });

    it('defaults directive_skills to an empty list and takes it from the preferences', () => {
      const input = {
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      };
      expect(composeManifest({ ...input, preferences: {} }).directive_skills).toEqual([]);
      expect(
        composeManifest({ ...input, preferences: { directive_skills: ['review-skill-run'] } }).directive_skills,
      ).toEqual(['review-skill-run']);
    });

    it('takes merge_approval from merge.approval', () => {
      const manifest = composeManifest({
        preferences: { merge: { approval: 'auto' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.merge_approval).toBe('auto');
    });

    it('defaults merge_strategy to squash and merge_deletion_strategy to remote when the preferences do not set them', () => {
      const manifest = composeManifest({
        preferences: { merge: { approval: 'auto' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.merge_strategy).toBe('squash');
      expect(manifest.merge_deletion_strategy).toBe('remote');
    });

    it('takes merge_strategy and merge_deletion_strategy from merge.strategy and merge.deletion_strategy', () => {
      const manifest = composeManifest({
        preferences: { merge: { strategy: 'rebase', deletion_strategy: 'none' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.merge_strategy).toBe('rebase');
      expect(manifest.merge_deletion_strategy).toBe('none');
    });

    it('defaults pr_initial_state to draft when the preferences do not set pr.initial_state', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.pr_initial_state).toBe('draft');
    });

    it('takes pr_initial_state from pr.initial_state', () => {
      const manifest = composeManifest({
        preferences: { pr: { initial_state: 'ready' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.pr_initial_state).toBe('ready');
    });

    it('defaults default_branch to origin/main when the preferences do not configure a remote', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.default_branch).toBe('origin/main');
    });

    it('uses configured repository.default_remote values', () => {
      const manifest = composeManifest({
        preferences: {
          project: { slug: 'x' },
          repository: { default_remote: { name: 'upstream', default_branch: 'trunk' } },
        },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.default_branch).toBe('upstream/trunk');
    });

    it('takes project_slug from the preferences, then the main checkout, then the working directory', () => {
      function compose(preferences: ResolvedPreferences, mainWorktreeDir?: string): string {
        return composeManifest({
          preferences,
          projectStage: NO_STAGE,
          subdirectoryStages: [],
          branchName: 'main',
          cwd: '/Users/test/repos/my-repo.worktrees/2',
          home: HOME,
          now: NOW,
          mainWorktreeDir,
        }).project_slug;
      }

      expect(compose({ project: { slug: 'project-slug' }, repository: { slug: 'repo-slug' } }, '/r/my-repo')).toBe(
        'project-slug',
      );
      expect(compose({ repository: { slug: 'repo-slug' } }, '/r/my-repo')).toBe('repo-slug');
      expect(compose({}, '/r/my-repo')).toBe('my-repo');
      expect(compose({})).toBe('2');
    });

    it("drops the .git suffix of a bare repository's directory from project_slug", () => {
      const manifest = composeManifest({
        preferences: {},
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: '/r/wt',
        home: HOME,
        now: NOW,
        mainWorktreeDir: '/r/my-repo.git',
      });
      expect(manifest.project_slug).toBe('my-repo');
    });

    it('expands ~ in artifact base_dir against home', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' }, artifacts: { base_dir: '~/custom-artifacts' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: '/Users/test',
        now: NOW,
      });
      expect(manifest.artifact_base_dir).toBe('/Users/test/custom-artifacts');
    });

    it('defaults artifact base_dir to ~/ai-artifacts when not configured', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: '/Users/test',
        now: NOW,
      });
      expect(manifest.artifact_base_dir).toBe('/Users/test/ai-artifacts');
    });

    it.each([
      { branchName: '100', ticketRefPrefix: undefined, ticketDir: 'tickets/100' },
      { branchName: '100', ticketRefPrefix: 'ABC-', ticketDir: 'tickets/ABC-100' },
      { branchName: 'PR-12', ticketRefPrefix: undefined, ticketDir: 'tickets/PR-12' },
    ])('composes ticket_dir for branch $branchName under prefix $ticketRefPrefix', (testCase) => {
      const manifest = composeManifest({
        preferences: {
          project:
            testCase.ticketRefPrefix === undefined
              ? { slug: 'x' }
              : { slug: 'x', ticket_ref_prefix: testCase.ticketRefPrefix },
        },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: testCase.branchName,
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.project_artifact_dir).toBe('/Users/test/ai-artifacts/projects/x');
      expect(manifest.ticket_dir).toBe(`/Users/test/ai-artifacts/projects/x/${testCase.ticketDir}`);
    });

    it('composes the ticket id, ref, and ticket_dir of a bare-number branch from the Linear team', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x', ticket_ref_prefix: '#' }, linear_team: 'ABC' },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: '357',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.ticket_id).toBe('ABC-357');
      expect(manifest.ticket_ref).toBe('ABC-357');
      expect(manifest.ticket_dir).toBe('/Users/test/ai-artifacts/projects/x/tickets/ABC-357');
    });

    it('emits a null ticket_dir and an absolute project_artifact_dir without a ticket', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' }, artifacts: { base_dir: 'artifacts' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.ticket_dir).toBeNull();
      expect(manifest.project_artifact_dir).toBe('/Users/test/repos/codeassembly/artifacts/projects/x');
    });

    it('defaults artifact_paths and merges configured overrides', () => {
      const withDefaults = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(withDefaults.artifact_paths).toEqual(DEFAULT_PATHS);

      const overridden = composeManifest({
        preferences: {
          project: { slug: 'x' },
          artifacts: { paths: { chats: 'transcripts' } },
        },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(overridden.artifact_paths).toEqual({ ...DEFAULT_PATHS, chats: 'transcripts' });
    });

    it('emits created_at as an ISO 8601 UTC string trimmed to seconds', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.created_at).toBe('2026-05-26T02:07:41Z');
    });

    it('seeds ticket_url and pr_url to null on a fresh compose', () => {
      const manifest = composeManifest({
        preferences: { project: { slug: 'x' } },
        projectStage: NO_STAGE,
        subdirectoryStages: [],
        branchName: 'main',
        cwd: CWD,
        home: HOME,
        now: NOW,
      });
      expect(manifest.ticket_url).toBeNull();
      expect(manifest.pr_url).toBeNull();
    });
  });
});
