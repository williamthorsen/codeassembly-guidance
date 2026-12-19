import { describe, expect, it } from 'vitest';

import { type CommentRequest, postComment } from '../post-comment.ts';
import { makeFakeGh } from '../test-utils/make-fake-gh.ts';

const REQUEST: CommentRequest = { body: 'The plan.', bodyFile: '/scratch/comment.md', number: 12, repo: 'acme/docs' };

describe(postComment, () => {
  it('posts the comment with one call', async () => {
    const { calls, deps } = makeFakeGh();

    const outcome = await postComment(REQUEST, deps);

    expect(outcome).toEqual({ exitCode: 0, output: { posted: true }, stderr: '' });
    expect(calls.filter((args) => args[0] === 'issue')).toEqual([
      ['issue', 'comment', '12', '--body-file', '/scratch/comment.md', '--repo', 'acme/docs'],
    ]);
  });

  it('refuses a comment that references a repository that is not public, before the write', async () => {
    const { calls, deps } = makeFakeGh();

    const outcome = await postComment({ ...REQUEST, body: 'Ports acme/app#3.' }, deps);

    expect(outcome).toMatchObject({ exitCode: 1, output: { refused: ['acme/app'] } });
    expect(calls.every((args) => args[0] === 'api')).toBe(true);
  });

  it.each([
    { name: 'the check cannot run', failing: 'api' },
    { name: 'gh fails', failing: 'issue' },
  ])('exits 0 and reports the comment as not posted when $name', async ({ failing }) => {
    const { deps } = makeFakeGh((args) => (args[0] === failing ? { exitCode: 1, stderr: 'HTTP 500\n' } : undefined));

    const outcome = await postComment(REQUEST, deps);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.output).toMatchObject({ posted: false, skipped: expect.stringContaining('HTTP 500') });
  });
});
