import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { realProbeCommandRunner } from '../probe-command.ts';

const NOW = new Date('2027-01-01T00:00:00Z');
const SKILLS_DIR = path.join(import.meta.dirname, '../../../content/skills');

describe('rank with a policy that names a probe command', () => {
  it('accepts the output of any probe that emits the probe schema', async () => {
    const home = makeHarness(`
      const request = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
      process.stdout.write(JSON.stringify({
        probeVersion: 2, kind: request.kind, repository: request.repository, warnings: [],
        scopes: request.scopes.map((scope) => ({ scope, exists: true, lastRun: null, signals: {} })),
      }));
    `);

    const result = await rank(home);

    expect(result).toMatchObject({
      ok: true,
      entries: [{ repository: 'owner/repo', scope: '.', status: 'never-assessed' }],
    });
  });

  it('reports a non-conforming output and a failing probe as warnings', async () => {
    const malformed = await rank(makeHarness(`process.stdout.write(JSON.stringify({ probeVersion: 7 }));`));
    const failing = await rank(makeHarness(`process.stderr.write('boom'); process.exit(3);`));

    expect(malformed).toMatchObject({ ok: true, entries: [] });
    expect(JSON.stringify(malformed)).toContain('printed a non-conforming output');
    expect(JSON.stringify(failing)).toContain('exited 3: boom');
  });

  it('reports an output for another repository or kind than the request as non-conforming', async () => {
    const result = await rank(
      makeHarness(`
        process.stdout.write(JSON.stringify({
          probeVersion: 2, kind: 'other-kind', repository: 'someone/else', warnings: [],
          scopes: [{ scope: '.', exists: true, lastRun: null, signals: {} }],
        }));
      `),
    );

    expect(result).toMatchObject({ ok: true, entries: [] });
    expect(JSON.stringify(result)).toContain('repository: expected owner/repo, got someone/else');
    expect(JSON.stringify(result)).toContain('kind: expected fixture, got other-kind');
  });
});

describe('rank with the prose policy that revise-prose ships', () => {
  it('ranks a clone whose sweep record lacks a rule version as due, and skips a clone without a record', async () => {
    const home = makeScratchDir('probe-prose-');
    const skillDir = path.join(home, 'harness', 'skills', 'revise-prose');
    mkdirSync(skillDir, { recursive: true });
    for (const file of ['assessment-policy.json', 'revise-prose.mjs']) {
      copyFileSync(path.join(SKILLS_DIR, 'revise-prose', file), path.join(skillDir, file));
    }
    writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      '<!-- unit-version: plain-speech 9 -->\n<!-- rule: overused-word 1 -->\n',
    );
    const behind = path.join(home, 'behind');
    const unswept = path.join(home, 'unswept');
    mkdirSync(path.join(behind, '.agents'), { recursive: true });
    mkdirSync(unswept);
    writeFileSync(
      path.join(behind, '.agents', 'revise-prose.yaml'),
      "rules:\n  plain-speech:\n    version: '9'\n    swept-at: 2026-12-27\n    detected: true\n    roots: [.]\nrejections: []\n",
    );

    const result = await runCli(['rank', '--harness-dir', path.join(home, 'harness'), '--json'], {
      cwd: home,
      home,
      now: NOW,
      git: (cwd) => ({ ok: true, stdout: `https://github.com/owner/${path.basename(cwd)}.git` }),
      gh: () => ({ ok: true, stdout: '[]' }),
      runProbeCommand: realProbeCommandRunner,
      stdin: `${behind}\n${unswept}\n`,
    });

    expect(result).toMatchObject({
      ok: true,
      entries: [
        {
          repository: 'owner/behind',
          kind: 'prose',
          skill: 'revise-prose',
          scope: '.',
          status: 'scored',
          due: true,
          lastRun: { time: '2026-12-27' },
          lastRecord: null,
        },
      ],
      warnings: [],
    });
    expect(result.ok ? result['entries'] : undefined).toHaveLength(1);
  });
});

describe('rank with the streamline policy that streamline-guidance ships', () => {
  it('ranks a reviewed file that grew past the threshold as due, and scores one that shrank 0', async () => {
    const home = makeScratchDir('probe-streamline-');
    const skillDir = path.join(home, 'harness', 'skills', 'streamline-guidance');
    mkdirSync(skillDir, { recursive: true });
    for (const file of ['assessment-policy.json', 'streamline-guidance.mjs']) {
      copyFileSync(path.join(SKILLS_DIR, 'streamline-guidance', file), path.join(skillDir, file));
    }
    const clone = path.join(home, 'guidance');
    mkdirSync(path.join(clone, '.agents'), { recursive: true });
    execFileSync('git', ['-C', clone, 'init', '--quiet']);
    const files = {
      'codeassembly-content.yaml': 'format: 2\n',
      'skills/grown/SKILL.md': 'x'.repeat(150),
      'skills/shrunk/SKILL.md': 'x'.repeat(80),
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(clone, file)), { recursive: true });
      writeFileSync(path.join(clone, file), content);
    }
    writeFileSync(
      path.join(clone, '.agents', 'streamline-guidance.yaml'),
      [
        'declined: []',
        'reviewed:',
        '  - file: skills/grown/SKILL.md',
        '    reviewed-at: 2026-11-07',
        '    deployed-bytes: 100',
        '  - file: skills/shrunk/SKILL.md',
        '    reviewed-at: 2026-11-15',
        '    deployed-bytes: 100',
        '',
      ].join('\n'),
    );

    const result = await runCli(['rank', '--harness-dir', path.join(home, 'harness'), '--json'], {
      cwd: home,
      home,
      now: NOW,
      git: () => ({ ok: true, stdout: 'https://github.com/owner/guidance.git' }),
      gh: () => ({ ok: true, stdout: '[]' }),
      runProbeCommand: realProbeCommandRunner,
      stdin: `${clone}\n`,
    });

    expect(result).toMatchObject({
      ok: true,
      entries: [
        {
          repository: 'owner/guidance',
          kind: 'streamline',
          skill: 'streamline-guidance',
          scope: 'skills/grown/SKILL.md',
          status: 'scored',
          score: 2,
          due: true,
          lastRun: { time: '2026-11-07' },
          lastRecord: null,
        },
        {
          scope: 'skills/shrunk/SKILL.md',
          status: 'scored',
          score: 0,
          due: false,
          lastRun: { time: '2026-11-15' },
        },
      ],
      warnings: [],
    });
  });
});

// region | Helpers

/** Builds a home whose harness holds a policy naming `probe.cjs`, a script with `body`, and a clone of owner/repo. */
function makeHarness(body: string): string {
  const home = makeScratchDir('probe-command-');
  const skillDir = path.join(home, 'harness', 'skills', 'assess-fixture');
  mkdirSync(skillDir, { recursive: true });
  mkdirSync(path.join(home, 'repo'));
  writeFileSync(path.join(home, 'repo', 'package.json'), '{"name": "repo"}');
  writeFileSync(path.join(skillDir, 'probe.cjs'), body);
  writeFileSync(
    path.join(skillDir, 'assessment-policy.json'),
    JSON.stringify({
      kind: 'fixture',
      skill: 'assess-fixture',
      inventory: 'repository',
      probe: { command: [process.execPath, '{skill_dir}/probe.cjs'] },
      signals: { churn: { threshold: 1 } },
    }),
  );
  return home;
}

/** Runs rank over the fixture clone with the real probe runner and stubbed git and gh. */
async function rank(home: string) {
  return runCli(['rank', '--harness-dir', path.join(home, 'harness'), '--json'], {
    cwd: home,
    home,
    now: NOW,
    git: () => ({ ok: true, stdout: 'https://github.com/owner/repo.git' }),
    gh: () => ({ ok: true, stdout: '[]' }),
    runProbeCommand: realProbeCommandRunner,
    stdin: path.join(home, 'repo'),
  });
}

// endregion | Helpers
