import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import type { Report } from '../core/report.ts';
import { type CliIo, runCli } from '../run-cli.ts';

const REPORT: Report = {
  schemaVersion: 1,
  set: 'create-ticket',
  adapter: 'claude-code',
  ref: 'main',
  sha: 'a'.repeat(40),
  models: ['claude-sonnet-5-5'],
  startedAt: '2026-12-19T05:00:00Z',
  scenarios: [{ name: 'plain-github', trials: 3, passed: 3, failures: [] }],
};

describe(runCli, () => {
  it.each([
    ['run', ['--ref', '--scenarios', '--scenario', '--trials', '--adapter', '--model', '--output', '--json', '--help']],
    ['compare', ['--force', '--json', '--help']],
  ])('lists every option of %s in its help', async (command, options) => {
    const io = makeIo();

    expect(await runCli([command, '--help'], io)).toBe(0);

    for (const option of options) expect(io.out()).toContain(option);
  });

  it('prints the version', async () => {
    const io = makeIo();

    expect(await runCli(['--version'], io)).toBe(0);
    expect(io.out()).toMatch(/^\d+\.\d+\.\d+\n$/u);
  });

  it.each([
    [['run', '--bogus']],
    [['compare', '--bogus']],
    [['run', '--ref', 'main']],
    [['run', '--ref', 'main', '--scenarios', 'dir', '--trials', 'zero']],
    [['run', '--ref', 'main', '--scenarios', 'dir', '--adapter', 'none']],
    [['compare', 'one.json']],
    [['replay']],
    [[]],
  ])('exits 2 on the usage error %j', async (argv) => {
    const io = makeIo();

    expect(await runCli(argv, io)).toBe(2);
  });

  it('exits 0 when no rate fell, and 1 when one did', async () => {
    const dir = makeReports({ 'a.json': REPORT, 'b.json': withPassed(REPORT, 2) });
    const io = makeIo(dir);

    expect(await runCli(['compare', 'a.json', 'a.json'], io)).toBe(0);
    expect(await runCli(['compare', 'a.json', 'b.json'], io)).toBe(1);
    expect(io.out()).toContain('create-ticket/plain-github: fell from 3/3 to 2/3');
  });

  it('exits 2 on reports whose models differ, unless forced', async () => {
    const dir = makeReports({ 'a.json': REPORT, 'b.json': { ...REPORT, models: ['claude-opus-5-5'] } });
    const io = makeIo(dir);

    expect(await runCli(['compare', 'a.json', 'b.json'], io)).toBe(2);
    expect(io.err()).toContain('pass --force');
    expect(await runCli(['compare', 'a.json', 'b.json', '--force', '--json'], io)).toBe(0);
  });

  it('exits 2 on a report that does not match the schema', async () => {
    const dir = makeReports({ 'a.json': REPORT });
    writeFileSync(path.join(dir, 'bad.json'), '{"schemaVersion": 2}');

    expect(await runCli(['compare', 'a.json', 'bad.json'], makeIo(dir))).toBe(2);
  });
});

// region | Helpers

/** Returns an IO that records what the CLI writes. */
function makeIo(cwd = process.cwd()): CliIo & { out: () => string; err: () => string } {
  let stdout = '';
  let stderr = '';
  return {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    out: () => stdout,
    err: () => stderr,
  };
}

/** Writes report files into a scratch directory and returns it. */
function makeReports(reports: Record<string, Report>): string {
  const entries = Object.fromEntries(Object.entries(reports).map(([name, report]) => [name, JSON.stringify(report)]));
  return disposeOnTestFinished(createTempTree(entries, { prefix: 'skill-replay-cli-' })).dir;
}

/** Returns a report whose one scenario passed `passed` trials. */
function withPassed(report: Report, passed: number): Report {
  return { ...report, scenarios: report.scenarios.map((scenario) => ({ ...scenario, passed })) };
}

// endregion | Helpers
