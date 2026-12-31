import { describe, expect, it } from 'vitest';

import { postComment, type PostRequest, readFirstLine } from '../comment-work-item.ts';
import { convertMarkdownToAdf } from '../convert-body.ts';
import type { CommandResult } from '../twg.ts';

const POST: PostRequest = { firstLine: 'Conclusion of the spike', markdownPath: '/scratch/post.md' };

const LIST_ARGS = ['jira', 'workitem', 'comment', 'query', '--issue-id', 'ABC-7', '--first', '100'];
const CREATE_ARGS = [
  'jira',
  'workitem',
  'comment',
  'create',
  '--issue-id',
  'ABC-7',
  '--body-file',
  '/scratch/post.md',
  '--body-format',
  'markdown',
];

describe(postComment, () => {
  it('posts the comment and reads back the id of the newest comment that opens with its first line', async () => {
    const twg = fakeTwg([
      ok(commentsJson([])),
      ok(commentsJson(['Unrelated note', 'Conclusion of the spike', 'Conclusion of the spike\n\nBody.'])),
    ]);

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: true });

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS, LIST_ARGS]);
    expect(outcome).toEqual({ diagnostic: null, ok: true, result: { commentId: '10002', posted: 'made' } });
  });

  it('skips the post and returns the id of the comment that already opens with its first line', async () => {
    const twg = fakeTwg([ok(commentsJson(['Unrelated note', 'Conclusion of  the spike']))]);

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: true });

    expect(twg.calls).toEqual([LIST_ARGS]);
    expect(outcome).toEqual({ diagnostic: null, ok: true, result: { commentId: '10001', posted: 'skipped' } });
  });

  it('does not read the comments again without readBack', async () => {
    const twg = fakeTwg([ok(commentsJson([]))]);

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: false });

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS]);
    expect(outcome).toEqual({ diagnostic: null, ok: true, result: { commentId: null, posted: 'made' } });
  });

  it('reports a posted comment that the read-back does not find, without posting again', async () => {
    const twg = fakeTwg([ok(commentsJson([])), ok(commentsJson(['Unrelated note']))]);

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: true });

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS, LIST_ARGS]);
    expect(outcome).toEqual({
      diagnostic: 'the comment was posted, but the comments read after the post did not contain it; do not post again',
      ok: true,
      result: { commentId: null, posted: 'made' },
    });
  });

  it('reports a failed create without retrying it', async () => {
    const twg = fakeTwg([ok(commentsJson([]))], failed('rate limited'));

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: true });

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS]);
    expect(outcome).toEqual({
      error: 'twg jira workitem comment create failed (exit 1): rate limited; check the work item before posting again',
      ok: false,
    });
  });

  it('reports a failed comment read without posting', async () => {
    const twg = fakeTwg([failed('not found')]);

    const outcome = await postComment('ABC-7', POST, twg.run, { readBack: true });

    expect(twg.calls).toEqual([LIST_ARGS]);
    expect(outcome).toEqual({ error: 'twg jira workitem comment query failed (exit 1): not found', ok: false });
  });
});

describe(readFirstLine, () => {
  it('reads the first block as plain text, without its Markdown marks', () => {
    const adf = convertMarkdownToAdf('**Conclusion** of the `spike`\n\nSecond paragraph.\n');

    expect(readFirstLine(adf)).toBe('Conclusion of the spike');
  });

  it('reads a heading or a list item as the first block', () => {
    expect(readFirstLine(convertMarkdownToAdf('## Spike  findings\n\nBody.\n'))).toBe('Spike findings');
    expect(readFirstLine(convertMarkdownToAdf('- first item\n- second item\n'))).toBe('first item second item');
  });

  it('reads a hard break as a space', () => {
    const adf = {
      content: [
        {
          content: [{ text: 'one', type: 'text' }, { type: 'hardBreak' }, { text: 'two', type: 'text' }],
          type: 'paragraph',
        },
      ],
      type: 'doc',
      version: 1,
    };

    expect(readFirstLine(adf)).toBe('one two');
  });

  it('returns an empty string for a document without a block', () => {
    expect(readFirstLine({ content: [], type: 'doc', version: 1 })).toBe('');
  });
});

// region | Helpers

/** Builds a `comment query` page whose comments have one paragraph each and ids from 10000 in order. */
function commentsJson(texts: readonly string[]): string {
  const data = texts.map((text, index) => ({
    body: { content: [{ content: [{ text, type: 'text' }], type: 'paragraph' }], type: 'doc', version: 1 },
    id: String(10_000 + index),
  }));
  return JSON.stringify({ data, pageInfo: { hasNextPage: false, nextCursor: null } });
}

/** Builds a failed `twg` result whose envelope reports `message`. */
function failed(message: string): CommandResult {
  return { exitCode: 1, stderr: '', stdout: JSON.stringify({ error: { message }, ok: false }) };
}

/** Builds a `twg` stand-in that records each call and answers the comment reads with `pages` in order. */
function fakeTwg(pages: CommandResult[], create: CommandResult = ok('{"data":{"id":"10100"}}')) {
  const calls: string[][] = [];
  const remaining = [...pages];
  function run(args: readonly string[]): Promise<CommandResult> {
    calls.push([...args]);
    const result = args[3] === 'query' ? remaining.shift() : args[3] === 'create' ? create : undefined;
    return result === undefined
      ? Promise.reject(new Error(`unexpected twg call: ${args.join(' ')}`))
      : Promise.resolve(result);
  }
  return { calls, run };
}

/** Builds a successful `twg` result. */
function ok(stdout: string): CommandResult {
  return { exitCode: 0, stderr: '', stdout };
}

// endregion | Helpers
