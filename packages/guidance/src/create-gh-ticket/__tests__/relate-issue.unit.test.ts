import { describe, expect, it } from 'vitest';

import { relateIssue, type RelateRequest } from '../relate-issue.ts';
import { makeFakeGh } from '../test-utils/make-fake-gh.ts';

const REQUEST: RelateRequest = {
  blockedBy: undefined,
  blocking: undefined,
  number: 12,
  parent: undefined,
  repo: undefined,
};

describe(relateIssue, () => {
  it('applies every relationship with one call and lists each target', async () => {
    const { calls, deps } = makeFakeGh();

    const outcome = await relateIssue({ ...REQUEST, blockedBy: '#7, #8', blocking: '9', parent: '#5' }, deps.gh);

    expect(calls).toEqual([
      ['issue', 'edit', '12', '--parent', '#5', '--add-blocked-by', '#7, #8', '--add-blocking', '9'],
    ]);
    expect(outcome.output).toEqual({
      applied: [
        { relationship: 'parent', target: '#5' },
        { relationship: 'blocked-by', target: '#7' },
        { relationship: 'blocked-by', target: '#8' },
        { relationship: 'blocking', target: '9' },
      ],
      skipped: [],
    });
  });

  it('omits the flag of a relationship that the request does not name, and passes the target repository', async () => {
    const { calls, deps } = makeFakeGh();

    await relateIssue({ ...REQUEST, blockedBy: '#7', repo: 'acme/docs' }, deps.gh);

    expect(calls).toEqual([['issue', 'edit', '12', '--add-blocked-by', '#7', '--repo', 'acme/docs']]);
  });

  it('treats a relationship with an empty value as absent', async () => {
    const { calls, deps } = makeFakeGh();

    const outcome = await relateIssue({ ...REQUEST, blockedBy: '', blocking: ' ', parent: '#5' }, deps.gh);

    expect(calls).toEqual([['issue', 'edit', '12', '--parent', '#5']]);
    expect(outcome.output).toEqual({ applied: [{ relationship: 'parent', target: '#5' }], skipped: [] });
  });

  it('does not call gh when the request does not name a relationship', async () => {
    const { calls, deps } = makeFakeGh();

    const outcome = await relateIssue(REQUEST, deps.gh);

    expect(calls).toEqual([]);
    expect(outcome).toEqual({ exitCode: 0, output: { applied: [], skipped: [] }, stderr: '' });
  });

  it('exits 0 and reports every target skipped, with the error of gh, when the call fails', async () => {
    const { deps } = makeFakeGh(() => ({ exitCode: 1, stderr: 'unknown flag: --parent\n' }));

    const outcome = await relateIssue({ ...REQUEST, blocking: '9', parent: '#5' }, deps.gh);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.output).toEqual({
      applied: [],
      skipped: [
        { reason: 'unknown flag: --parent', relationship: 'parent', target: '#5' },
        { reason: 'unknown flag: --parent', relationship: 'blocking', target: '9' },
      ],
    });
  });
});
