import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { buildHelp, buildRecordHelp, type CommandContext, runCli } from '../cli.ts';
import type { GitRunner } from '../sync.ts';

const NOW = new Date('2027-01-01T15:26:27.500Z');

describe(runCli, () => {
  it('writes a new record to the configured store and syncs it', async () => {
    const { context, store, calls } = await makeContext();
    const rulebook = await writeGuidance(
      'cli-conventions.md',
      '<!-- rulebook:cli-conventions -->\n<!-- rulebook-version: 12 -->\n',
    );
    const consultSkill = await writeGuidance(
      'consult-shell-conventions.md',
      '<!-- codeassembly-rulebook:shell-conventions -->\n<!-- rulebook-version: 4 -->\n',
    );
    const skill = await writeGuidance('testing-conventions.md', '# Testing conventions\n');

    const result = await runCli(
      [
        ...recordArgs(context.home),
        '--rulebook',
        rulebook,
        '--rulebook',
        consultSkill,
        '--rulebook',
        skill,
        '--rulebook-version',
        'old-rules=2',
      ],
      context,
    );

    const file = path.join(
      store,
      'content/assessment-runs/owner/repo/code-health/packages%2Fguidance/20270101-152627Z.json',
    );
    expect(result).toMatchObject({ ok: true, path: file, skippedRulebooks: [skill], sync: { committed: true } });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      time: '2027-01-01T15:26:27Z',
      findings: '~/ai-artifacts/findings.md',
      rulebooks: [
        { slug: 'cli-conventions', version: '12' },
        { slug: 'old-rules', version: '2' },
        { slug: 'shell-conventions', version: '4' },
      ],
      outcome: { findings: 3 },
    });
    expect(calls).toContainEqual(expect.arrayContaining(['commit']));
  });

  it('prints the record and its path under --dry-run without writing or syncing', async () => {
    const { context, calls } = await makeContext();
    const result = await runCli([...recordArgs(context.home), '--dry-run'], context);
    expect(result).toMatchObject({ ok: true, dryRun: true, store: 'assessment-records' });
    expect(result.ok && typeof result['path'] === 'string' && existsSync(result['path'])).toBe(false);
    expect(calls).toEqual([]);
  });

  it('refuses a second record for the same scope and time', async () => {
    const { context } = await makeContext();
    await runCli(recordArgs(context.home), context);
    expect(await runCli(recordArgs(context.home), context)).toMatchObject({ ok: false, error: 'record-exists' });
  });

  it('refuses an invalid record, naming each issue, and writes nothing', async () => {
    const { context, store } = await makeContext();
    const withoutCommit = recordArgs(context.home).slice(0, -2);
    const result = await runCli(replaceFlag(withoutCommit, '--scope', './packages'), context);
    expect(result).toMatchObject({ ok: false, error: 'invalid-record' });
    expect(result.ok ? '' : result.message).toMatch(/scope: .*commit: /);
    expect(existsSync(path.join(store, 'content'))).toBe(false);
  });

  it('reports a missing store preference, a missing flag, and an unknown command', async () => {
    const { context } = await makeContext('');
    expect(await runCli(recordArgs(context.home), context)).toMatchObject({ ok: false, error: 'store-not-configured' });
    expect(await runCli(['record', '--kind', 'code-health'], context)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(await runCli(['rank'], context)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('refuses a rulebook file that cannot be read', async () => {
    const { context } = await makeContext();
    const result = await runCli([...recordArgs(context.home), '--rulebook', '/missing/SKILL.md'], context);
    expect(result).toMatchObject({ ok: false, error: 'rulebook-unreadable' });
  });
});

describe('help', () => {
  it('names every record flag in the record help, and the record command in the helper help', () => {
    const help = buildRecordHelp();
    for (const flag of [
      'kind',
      'repository',
      'scope',
      'ticket',
      'findings',
      'findings-count',
      'accepted-count',
      'commit',
      'target',
      'time',
      'rulebook',
      'rulebook-version',
      'dry-run',
    ]) {
      expect(help).toContain(`--${flag} `);
    }
    expect(buildHelp()).toContain('record');
  });
});

// region | Helpers

/**
 * Creates a scratch home that registers a store and, unless `storeName` is empty, names it in the preferences, and
 * returns a context over the home with a recording git runner.
 */
async function makeContext(
  storeName = 'assessment-records',
): Promise<{ context: CommandContext; store: string; calls: string[][] }> {
  const home = makeScratchDir('assessment-runs-cli-');
  const store = path.join(home, 'kb');
  await mkdir(path.join(home, '.agents'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'kb.yaml'), `kbs:\n  assessment-records:\n    path: ${store}\n`, 'utf8');
  const preferences = storeName === '' ? '' : `assessment_records:\n  store: ${storeName}\n`;
  await writeFile(path.join(home, '.agents', 'preferences.yaml'), preferences, 'utf8');
  const calls: string[][] = [];
  const git: GitRunner = (_cwd, args) => {
    calls.push([...args]);
    return { ok: true, stdout: args[0] === 'rev-parse' && args[1] === '--show-toplevel' ? store : '0' };
  };
  return {
    context: {
      cwd: home,
      home,
      now: NOW,
      git,
      gh: () => ({ ok: false, message: 'gh is not available in this test' }),
      runProbeCommand: () => ({ ok: false, message: 'probes are not available in this test' }),
      stdin: '',
    },
    store,
    calls,
  };
}

/** Returns the arguments of a valid `record` call whose findings file is under `home`. */
function recordArgs(home: string): string[] {
  return [
    'record',
    '--kind',
    'code-health',
    '--repository',
    'owner/repo',
    '--scope',
    'packages/guidance',
    '--ticket',
    'https://github.com/owner/repo/issues/1',
    '--findings',
    path.join(home, 'ai-artifacts', 'findings.md'),
    '--findings-count',
    '3',
    '--commit',
    'a'.repeat(40),
  ];
}

/** Returns `args` with the value of `flag` replaced by `value`. */
function replaceFlag(args: readonly string[], flag: string, value: string): string[] {
  return args.map((arg, index) => (args[index - 1] === flag ? value : arg));
}

/** Writes a guidance file named `name` with `text` to a scratch directory and returns its path. */
async function writeGuidance(name: string, text: string): Promise<string> {
  const file = path.join(makeScratchDir('assessment-runs-guidance-'), name);
  await writeFile(file, text, 'utf8');
  return file;
}

// endregion | Helpers
