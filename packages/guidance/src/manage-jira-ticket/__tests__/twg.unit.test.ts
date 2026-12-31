import { describe, expect, it } from 'vitest';

import { bindTwg, buildTwgArgs, describeTwgFailure, parseEnvelope } from '../twg.ts';

describe(buildTwgArgs, () => {
  it('appends the site and the JSON flags after the subcommand', () => {
    expect(buildTwgArgs(['jira', 'workitem', 'get', 'ABC-1'], 'example.atlassian.net')).toEqual([
      'jira',
      'workitem',
      'get',
      'ABC-1',
      '--site',
      'example.atlassian.net',
      '-o',
      'json',
      '--output-summary',
      'none',
    ]);
  });

  it('omits --site when the site is unknown', () => {
    expect(buildTwgArgs(['access'], undefined)).toEqual(['access', '-o', 'json', '--output-summary', 'none']);
  });
});

describe(bindTwg, () => {
  it('passes the built arguments to the runner', async () => {
    const calls: Array<readonly string[]> = [];
    const run = bindTwg((args) => {
      calls.push(args);
      return Promise.resolve({ exitCode: 0, stderr: '', stdout: '{}' });
    }, 'example.atlassian.net');

    await run(['access']);

    expect(calls).toEqual([buildTwgArgs(['access'], 'example.atlassian.net')]);
  });
});

describe(parseEnvelope, () => {
  it('reads data and pageInfo from a success, which does not contain ok', () => {
    const stdout = JSON.stringify({ data: [{ id: '1' }], pageInfo: { hasNextPage: false, nextCursor: null } });

    expect(parseEnvelope({ exitCode: 0, stderr: '', stdout })).toEqual({
      data: [{ id: '1' }],
      ok: true,
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
  });

  it('reads the code and message of a failure envelope', () => {
    const stdout = JSON.stringify({
      error: { code: 'TWG_TOOL_EXECUTION_FAILED', message: 'Issue does not exist', statusCode: 404 },
      ok: false,
    });

    expect(parseEnvelope({ exitCode: 1, stderr: 'human text', stdout })).toEqual({
      code: 'TWG_TOOL_EXECUTION_FAILED',
      exitCode: 1,
      message: 'Issue does not exist',
      ok: false,
      remediation: null,
    });
  });

  it('reads the summary and remedy of a sign-in failure', () => {
    const stdout = JSON.stringify({
      error: {
        code: 'AUTH_REQUIRED',
        message: 'token missing',
        remediation: { command: 'twg login --force' },
        summary: 'Not signed in to TWG.',
      },
      ok: false,
    });

    expect(parseEnvelope({ exitCode: 77, stderr: '', stdout })).toMatchObject({
      code: 'AUTH_REQUIRED',
      exitCode: 77,
      message: 'Not signed in to TWG.',
      remediation: 'twg login --force',
    });
  });

  it('treats ok: false as a failure even when the exit code is 0', () => {
    const stdout = JSON.stringify({ error: { message: 'partial failure' }, ok: false });

    expect(parseEnvelope({ exitCode: 0, stderr: '', stdout })).toMatchObject({
      exitCode: 0,
      message: 'partial failure',
      ok: false,
    });
  });

  it('falls back to stderr when the output is not JSON', () => {
    expect(parseEnvelope({ exitCode: 2, stderr: 'unknown option\n', stdout: '' })).toEqual({
      code: null,
      exitCode: 2,
      message: 'unknown option',
      ok: false,
      remediation: null,
    });
  });

  it('reports a zero exit whose output is not JSON as a failure', () => {
    expect(parseEnvelope({ exitCode: 0, stderr: '', stdout: 'done' })).toMatchObject({
      message: 'could not read the output as JSON',
      ok: false,
    });
  });
});

describe(describeTwgFailure, () => {
  it('names the call, the exit code, the message, and the remedy', () => {
    expect(
      describeTwgFailure('access', {
        code: 'AUTH_REQUIRED',
        exitCode: 77,
        message: 'Not signed in to TWG.',
        ok: false,
        remediation: 'twg login --force',
      }),
    ).toBe('twg access failed (exit 77): Not signed in to TWG. Run `twg login --force`.');
  });
});
