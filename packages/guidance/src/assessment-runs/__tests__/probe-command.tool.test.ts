import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { realProbeCommandRunner } from '../probe-command.ts';

const NOW = new Date('2027-01-01T00:00:00Z');

describe('rank with a policy that names a probe command', () => {
  it('accepts the output of any probe that emits the probe schema', async () => {
    const home = makeHarness(`
      const request = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
      process.stdout.write(JSON.stringify({
        probeVersion: 1, kind: request.kind, repository: request.repository, warnings: [],
        scopes: request.scopes.map((scope) => ({ scope, exists: true, lastRecord: null, signals: {} })),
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
          probeVersion: 1, kind: 'other-kind', repository: 'someone/else', warnings: [],
          scopes: [{ scope: '.', exists: true, lastRecord: null, signals: {} }],
        }));
      `),
    );

    expect(result).toMatchObject({ ok: true, entries: [] });
    expect(JSON.stringify(result)).toContain('repository: expected owner/repo, got someone/else');
    expect(JSON.stringify(result)).toContain('kind: expected fixture, got other-kind');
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
