import { describe, expect, it } from 'vitest';

import { createIssue, type CreateRequest } from '../create-issue.ts';
import { makeFakeGh } from '../test-utils/make-fake-gh.ts';

const ISSUE_URL = 'https://github.com/acme/site/issues/12';

const REQUEST: CreateRequest = {
  body: 'Adds an export command.',
  bodyFile: '/scratch/body.md',
  labels: [],
  refPrefix: '#',
  repo: undefined,
  title: 'Add an export command',
};

describe(createIssue, () => {
  it('creates the issue with one call and returns its ID, number, and URL', async () => {
    const { calls, deps } = makeFakeGh(answerCreate);

    const outcome = await createIssue(REQUEST, deps);

    expect(outcome).toEqual({
      exitCode: 0,
      output: { labelsSkipped: [], number: 12, ticketId: '12', url: ISSUE_URL },
      stderr: '',
    });
    expect(listWrites(calls)).toEqual([
      ['issue', 'create', '--title', 'Add an export command', '--body-file', '/scratch/body.md'],
    ]);
  });

  it('passes each label once and the target repository to gh, without any other call', async () => {
    const { calls, deps } = makeFakeGh(answerCreate);

    await createIssue({ ...REQUEST, labels: ['feature', 'scope:cli', 'feature'], repo: 'acme/docs' }, deps);

    expect(listWrites(calls)).toEqual([
      ['issue', 'create', '--title', REQUEST.title, '--body-file', REQUEST.bodyFile]
        .concat(['--label', 'feature', '--label', 'scope:cli'])
        .concat(['--repo', 'acme/docs']),
    ]);
  });

  it('returns a fallback without creating the label when the repository lacks one', async () => {
    const { calls, deps } = makeFakeGh((args) =>
      args[0] === 'issue' ? { exitCode: 1, stderr: "could not add label: 'triage' not found\n" } : undefined,
    );

    const outcome = await createIssue({ ...REQUEST, labels: ['triage'] }, deps);

    expect(outcome).toMatchObject({ exitCode: 1, output: { fallback: 'create-failed' } });
    expect(calls.some((args) => args[0] === 'label')).toBe(false);
  });

  it.each([
    { refPrefix: '', ticketId: '12' },
    { refPrefix: 'ABC-', ticketId: 'ABC-12' },
  ])('builds the ticket ID $ticketId under the prefix "$refPrefix"', async ({ refPrefix, ticketId }) => {
    const outcome = await createIssue({ ...REQUEST, refPrefix }, makeFakeGh(answerCreate).deps);

    expect(outcome.output).toMatchObject({ ticketId });
  });

  it.each([
    { part: 'title', request: { ...REQUEST, title: 'Port acme/app#3' } },
    { part: 'body', request: { ...REQUEST, body: 'See https://github.com/acme/app/issues/3.' } },
  ])('refuses a $part that references a repository that is not public, before any write', async ({ request }) => {
    const { calls, deps } = makeFakeGh(answerCreate);

    const outcome = await createIssue({ ...request, labels: ['triage'] }, deps);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.output).toEqual({ refused: ['acme/app'] });
    expect(outcome.stderr).toContain('create-gh-ticket: acme/app is UNVERIFIED, and acme/site is public;');
    expect(calls.every((args) => args[0] === 'api')).toBe(true);
  });

  it('returns a fallback without a write when the target cannot be read', async () => {
    const { calls, deps } = makeFakeGh((args) =>
      args[0] === 'api' ? { exitCode: 1, stderr: 'HTTP 401\n' } : undefined,
    );

    const outcome = await createIssue(REQUEST, deps);

    expect(outcome).toMatchObject({ exitCode: 1, output: { fallback: 'target-unreadable' } });
    expect(outcome.output['warning']).toContain('HTTP 401');
    expect(listWrites(calls)).toEqual([]);
  });

  it('returns a fallback with the error of gh when the create call fails', async () => {
    const { deps } = makeFakeGh((args) => (args[0] === 'issue' ? { exitCode: 1, stderr: 'HTTP 422\n' } : undefined));

    const outcome = await createIssue(REQUEST, deps);

    expect(outcome).toMatchObject({ exitCode: 1, output: { fallback: 'create-failed', warning: 'HTTP 422' } });
  });

  it('exits 1 with the raw output when gh does not print an issue URL', async () => {
    const { deps } = makeFakeGh((args) => (args[0] === 'issue' ? { stdout: 'created\n' } : undefined));

    const outcome = await createIssue(REQUEST, deps);

    expect(outcome).toMatchObject({ exitCode: 1, output: { number: null, rawOutput: 'created\n', url: null } });
    expect(outcome.stderr).toContain('do not run create again');
  });
});

// region | Helpers

/** Answers `gh issue create` with the URL of the created issue. */
function answerCreate(args: readonly string[]): { stdout: string } | undefined {
  return args[0] === 'issue' ? { stdout: `${ISSUE_URL}\n` } : undefined;
}

/** Returns the calls that write to GitHub: every call but the check's lookups. */
function listWrites(calls: readonly string[][]): string[][] {
  return calls.filter((args) => args[0] !== 'api');
}

// endregion | Helpers
