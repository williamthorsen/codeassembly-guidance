import { describe, expect, it } from 'vitest';

import { deriveRepoName, recordRepo, type RunThorJira, type ThorJiraResult } from '../record-repo.ts';

describe(deriveRepoName, () => {
  it.each([
    ['https://github.com/acme/widgets', 'widgets'],
    ['https://github.com/acme/widgets.git', 'widgets'],
    ['https://github.com/acme/widgets/', 'widgets'],
    ['git@github.com:acme/widgets.git', 'widgets'],
    ['ssh://git@bitbucket.org/acme/widgets.git', 'widgets'],
  ])('derives the name from %s', (url, name) => {
    expect(deriveRepoName(url)).toBe(name);
  });

  it('returns undefined for a URL without a path segment', () => {
    expect(deriveRepoName('/')).toBeUndefined();
  });
});

describe(recordRepo, () => {
  it('records the repo with one repo set call', async () => {
    const thorJira = fakeThorJira({ exitCode: 0, stderr: '', stdout: 'Recorded ABC-12: widgets.\n' });

    const outcome = await recordRepo({ key: 'ABC-12', remoteUrl: 'git@github.com:acme/widgets.git' }, thorJira.run);

    expect(thorJira.calls).toEqual([['repo', 'set', 'ABC-12', 'widgets']]);
    expect(outcome).toEqual({ ok: true, result: { recorded: true, repo: 'widgets' } });
  });

  it('skips without calling thor-jira when the repo has no origin', async () => {
    const thorJira = fakeThorJira({ exitCode: 0, stderr: '', stdout: '' });

    const outcome = await recordRepo({ key: 'ABC-12', remoteUrl: undefined }, thorJira.run);

    expect(thorJira.calls).toEqual([]);
    expect(outcome).toEqual({ ok: true, result: { recorded: false, repo: null, skipped: 'no-origin' } });
  });

  it('skips when thor-jira is not installed', async () => {
    const thorJira = fakeThorJira(undefined);

    const outcome = await recordRepo({ key: 'ABC-12', remoteUrl: 'https://github.com/acme/widgets' }, thorJira.run);

    expect(outcome).toEqual({
      ok: true,
      result: { recorded: false, repo: 'widgets', skipped: 'thor-jira-not-installed' },
    });
  });

  it('reports the failure with thor-jira stderr when the call fails', async () => {
    const thorJira = fakeThorJira({ exitCode: 1, stderr: 'EPERM: operation not permitted\n', stdout: '' });

    const outcome = await recordRepo({ key: 'ABC-12', remoteUrl: 'https://github.com/acme/widgets' }, thorJira.run);

    expect(outcome).toEqual({
      ok: false,
      result: { error: 'EPERM: operation not permitted', recorded: false, repo: 'widgets' },
    });
  });

  it('names the exit code when a failed call writes nothing to stderr', async () => {
    const thorJira = fakeThorJira({ exitCode: 3, stderr: '', stdout: '' });

    const outcome = await recordRepo({ key: 'ABC-12', remoteUrl: 'https://github.com/acme/widgets' }, thorJira.run);

    expect(outcome.result).toMatchObject({ error: 'thor-jira exited 3' });
  });
});

// region | Helpers

/** Returns a `thor-jira` runner that answers every call with `result` and records each call's arguments. */
function fakeThorJira(result: ThorJiraResult | undefined): { calls: string[][]; run: RunThorJira } {
  const calls: string[][] = [];
  return {
    calls,
    run: (args) => {
      calls.push([...args]);
      return Promise.resolve(result);
    },
  };
}

// endregion | Helpers
