import { describe, expect, it } from 'vitest';

import { type CloseRequest, closeWorkItem, readFirstLine } from '../close-work-item.ts';
import { convertMarkdownToAdf } from '../convert-body.ts';
import type { CommandResult } from '../twg.ts';

// The shapes follow `twg`'s JSON output: `comment query` gives each body as ADF, with `pageInfo` at the top level, and
// `get` returns its work items as an array under `data`.
const NO_COMMENTS = commentsJson([]);

const REQUEST: CloseRequest = {
  doneStatus: 'Done',
  key: 'ABC-7',
  post: { firstLine: 'Conclusion of the spike', markdownPath: '/scratch/post.md' },
};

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
const VIEW_ARGS = ['jira', 'workitem', 'get', 'ABC-7', '--fields', 'status'];
const TRANSITION_ARGS = ['jira', 'workitem', 'transition', '--id', 'ABC-7', '--transition-id', 'Done'];

describe(closeWorkItem, () => {
  it('posts the conclusion and transitions an open work item', async () => {
    const twg = fakeTwg({ list: [ok(NO_COMMENTS)], view: ok(statusJson('In Progress', 'indeterminate')) });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS, VIEW_ARGS, TRANSITION_ARGS]);
    expect(outcome).toEqual({
      ok: true,
      result: {
        posted: 'made',
        status: { category: 'indeterminate', name: 'In Progress' },
        transitioned: 'made',
      },
    });
  });

  it('skips the post when a comment already opens with its first line', async () => {
    const twg = fakeTwg({
      list: [ok(commentsJson(['Unrelated note', 'Conclusion of  the spike', 'Each question is answered below.']))],
      view: ok(statusJson('In Progress', 'indeterminate')),
    });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS, VIEW_ARGS, TRANSITION_ARGS]);
    expect(outcome.result).toMatchObject({ posted: 'skipped', transitioned: 'made' });
  });

  it('follows the cursor to a later page and finds the post there', async () => {
    const twg = fakeTwg({
      list: [ok(commentsJson(['Unrelated note'], '1')), ok(commentsJson(['Conclusion of the spike']))],
      view: ok(statusJson('Done', 'done')),
    });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([[...LIST_ARGS], [...LIST_ARGS, '--after', '1'], VIEW_ARGS]);
    expect(outcome.result).toMatchObject({ posted: 'skipped', transitioned: 'skipped' });
  });

  it('stops before the post when a page reports another page without a cursor', async () => {
    const page = JSON.stringify({ data: [], pageInfo: { hasNextPage: true, nextCursor: null } });
    const twg = fakeTwg({ list: [ok(page)] });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS]);
    expect(outcome.result).toMatchObject({
      error: 'twg jira workitem comment query reported another page without a cursor',
      posted: 'not-run',
    });
  });

  it('stops when a page of the comment output has another shape', async () => {
    const twg = fakeTwg({ list: [ok('{"data":{"comments":[]}}')] });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS]);
    expect(outcome.result.error).toBe('could not read the output of twg jira workitem comment query');
  });

  it('skips the transition when the status category is done under another status name', async () => {
    const twg = fakeTwg({ list: [ok(NO_COMMENTS)], view: ok(statusJson('Resolved', 'done')) });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS, VIEW_ARGS]);
    expect(outcome).toEqual({
      ok: true,
      result: { posted: 'made', status: { category: 'done', name: 'Resolved' }, transitioned: 'skipped' },
    });
  });

  it('transitions without reading comments when no post is requested', async () => {
    const twg = fakeTwg({ view: ok(statusJson('To Do', 'new')) });

    const outcome = await closeWorkItem({ ...REQUEST, doneStatus: 'Closed', post: undefined }, twg.run);

    expect(twg.calls).toEqual([
      VIEW_ARGS,
      ['jira', 'workitem', 'transition', '--id', 'ABC-7', '--transition-id', 'Closed'],
    ]);
    expect(outcome.result).toMatchObject({ posted: 'not-requested', transitioned: 'made' });
  });

  it('stops before the post when the comments cannot be read', async () => {
    const twg = fakeTwg({ list: [failed('Issue does not exist')] });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS]);
    expect(outcome).toEqual({
      ok: false,
      result: {
        error: 'twg jira workitem comment query failed (exit 1): Issue does not exist',
        posted: 'not-run',
        status: null,
        transitioned: 'not-run',
      },
    });
  });

  it('stops before the transition when the status output has another shape', async () => {
    const twg = fakeTwg({ list: [ok(NO_COMMENTS)], view: ok('{"data":[{"key":"ABC-7"}]}') });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS, VIEW_ARGS]);
    expect(outcome).toEqual({
      ok: false,
      result: {
        error: 'could not read the output of twg jira workitem get',
        posted: 'made',
        status: null,
        transitioned: 'not-run',
      },
    });
  });

  it('does not retry a failed post or go on to the transition', async () => {
    const twg = fakeTwg({ create: failed('timeout'), list: [ok(NO_COMMENTS)] });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([LIST_ARGS, CREATE_ARGS]);
    expect(outcome.ok).toBe(false);
    expect(outcome.result).toMatchObject({ posted: 'not-run', transitioned: 'not-run' });
    expect(outcome.result.error).toContain('check the work item before posting again');
  });

  it('reports a failed transition after the post was made', async () => {
    const twg = fakeTwg({
      list: [ok(NO_COMMENTS)],
      transition: failed('no transition to Done'),
      view: ok(statusJson('In Progress', 'indeterminate')),
    });

    const outcome = await closeWorkItem(REQUEST, twg.run);

    expect(outcome.ok).toBe(false);
    expect(outcome.result).toMatchObject({
      error: 'twg jira workitem transition failed (exit 1): no transition to Done',
      posted: 'made',
      transitioned: 'not-run',
    });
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

/** Builds a `comment query` page whose comments have one paragraph each, with a next page when `nextCursor` is set. */
function commentsJson(texts: readonly string[], nextCursor?: string): string {
  const data = texts.map((text, index) => ({
    body: { content: [{ content: [{ text, type: 'text' }], type: 'paragraph' }], type: 'doc', version: 1 },
    id: String(10_000 + index),
  }));
  return JSON.stringify({ data, pageInfo: { hasNextPage: nextCursor !== undefined, nextCursor: nextCursor ?? null } });
}

/** Builds a failed `twg` result whose envelope reports `message`. */
function failed(message: string): CommandResult {
  return { exitCode: 1, stderr: '', stdout: JSON.stringify({ error: { message }, ok: false }) };
}

/** Builds a `twg` stand-in that records each call; `list` gives the comment pages in the order that they are read. */
function fakeTwg(results: {
  create?: CommandResult;
  list?: CommandResult[];
  transition?: CommandResult;
  view?: CommandResult;
}) {
  const calls: string[][] = [];
  const pages = [...(results.list ?? [])];
  function run(args: readonly string[]): Promise<CommandResult> {
    calls.push([...args]);
    const subcommand = args[2] === 'comment' ? args[3] : args[2];
    const result =
      subcommand === 'query'
        ? pages.shift()
        : subcommand === 'create'
          ? (results.create ?? ok('{"data":{"id":"10100"}}'))
          : subcommand === 'get'
            ? results.view
            : (results.transition ?? ok('{"data":{}}'));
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

/** Builds `get --fields status` output for a work item with the given status. */
function statusJson(name: string, category: string): string {
  return JSON.stringify({ data: [{ key: 'ABC-7', status: { name, statusCategory: { key: category } } }] });
}

// endregion | Helpers
