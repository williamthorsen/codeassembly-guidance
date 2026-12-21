import { describe, expect, it } from 'vitest';

import { recordRepo, type RunThorJira, type ThorJiraResult } from '../record-repo.ts';

describe(recordRepo, () => {
  it('records the repo that thor-jira resolves, with one repo set call that names no repo', async () => {
    const thorJira = fakeThorJira({ exitCode: 0, stderr: '', stdout: 'Recorded ABC-12: widgets.\n' });

    const outcome = await recordRepo({ key: 'ABC-12' }, thorJira.run);

    expect(thorJira.calls).toEqual([['repo', 'set', 'ABC-12']]);
    expect(outcome).toEqual({ ok: true, result: { recorded: true, repo: 'widgets' } });
  });

  it('reads the repo for a key that thor-jira upper-cases', async () => {
    const thorJira = fakeThorJira({ exitCode: 0, stderr: '', stdout: 'Recorded ABC-12: widgets.\n' });

    const outcome = await recordRepo({ key: 'abc-12' }, thorJira.run);

    expect(outcome.result).toEqual({ recorded: true, repo: 'widgets' });
  });

  it('reports a null repo when the output does not name one', async () => {
    const thorJira = fakeThorJira({ exitCode: 0, stderr: '', stdout: 'Saved.\n' });

    const outcome = await recordRepo({ key: 'ABC-12' }, thorJira.run);

    expect(outcome).toEqual({ ok: true, result: { recorded: true, repo: null } });
  });

  it('skips when thor-jira is not installed', async () => {
    const thorJira = fakeThorJira(undefined);

    const outcome = await recordRepo({ key: 'ABC-12' }, thorJira.run);

    expect(outcome).toEqual({
      ok: true,
      result: { recorded: false, repo: null, skipped: 'thor-jira-not-installed' },
    });
  });

  it('reports the failure with thor-jira stderr when the call fails', async () => {
    const thorJira = fakeThorJira({ exitCode: 2, stderr: 'No repo to record for ABC-12: pass one.\n', stdout: '' });

    const outcome = await recordRepo({ key: 'ABC-12' }, thorJira.run);

    expect(outcome).toEqual({
      ok: false,
      result: { error: 'No repo to record for ABC-12: pass one.', recorded: false, repo: null },
    });
  });

  it('names the exit code when a failed call writes nothing to stderr', async () => {
    const thorJira = fakeThorJira({ exitCode: 3, stderr: '', stdout: '' });

    const outcome = await recordRepo({ key: 'ABC-12' }, thorJira.run);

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
