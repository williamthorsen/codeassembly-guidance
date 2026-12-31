import { describe, expect, it } from 'vitest';

import { type CreateRequest, createWorkItem } from '../create-work-item.ts';
import type { CommandResult } from '../twg.ts';

const REQUEST: CreateRequest = {
  fieldsPath: '/scratch/fields.json',
  issueType: 'Task',
  parent: undefined,
  projectKey: 'ABC',
  subtaskIssueType: 'Subtask',
  summary: 'Add the thing',
};

const VIEW_ARGS = ['jira', 'workitem', 'get', 'ABC-1', '--fields', 'issuetype'];

const CREATE_ARGS = [
  'jira',
  'workitem',
  'create',
  '--space',
  'ABC',
  '--type',
  'Task',
  '--summary',
  'Add the thing',
  '--fields-json-input',
  '/scratch/fields.json',
];

const NOT_FOUND = JSON.stringify({ error: { code: 'TWG_TOOL_EXECUTION_FAILED', message: 'not found' }, ok: false });

describe(createWorkItem, () => {
  it('creates the work item once and reads the key from the JSON output', async () => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-12')) });

    const outcome = await createWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([CREATE_ARGS]);
    expect(outcome).toEqual({
      diagnostics: [],
      ok: true,
      result: { issueType: 'Task', key: 'ABC-12', parentSkipped: false, rawOutput: createOutput('ABC-12') },
    });
  });

  it('creates a child of an epic with its own issue type', async () => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-13')), view: ok(viewOutput(1)) });

    const outcome = await createWorkItem({ ...REQUEST, parent: 'ABC-1' }, twg.run);

    expect(twg.calls).toEqual([VIEW_ARGS, [...CREATE_ARGS, '--parent', 'ABC-1']]);
    expect(outcome.result).toEqual({
      issueType: 'Task',
      key: 'ABC-13',
      parentSkipped: false,
      rawOutput: createOutput('ABC-13'),
    });
  });

  it('creates a child of a level-0 parent as a subtask', async () => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-13')), view: ok(viewOutput(0)) });

    const outcome = await createWorkItem({ ...REQUEST, parent: 'ABC-1' }, twg.run);

    expect(twg.calls).toEqual([
      VIEW_ARGS,
      [...CREATE_ARGS.map((arg) => (arg === 'Task' ? 'Subtask' : arg)), '--parent', 'ABC-1'],
    ]);
    expect(outcome.result).toMatchObject({ issueType: 'Subtask', parentSkipped: false });
  });

  it('creates the work item without a parent that the pre-flight rejects, and reports the skip', async () => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-14')), view: { exitCode: 1, stderr: '', stdout: NOT_FOUND } });

    const outcome = await createWorkItem({ ...REQUEST, parent: 'ABC-1' }, twg.run);

    expect(twg.calls).toEqual([VIEW_ARGS, CREATE_ARGS]);
    expect(outcome.ok).toBe(true);
    expect(outcome.result).toEqual({
      issueType: 'Task',
      key: 'ABC-14',
      parentSkipped: true,
      rawOutput: createOutput('ABC-14'),
    });
    expect(outcome.diagnostics).toEqual([
      expect.stringContaining('parent ABC-1 rejected; creating without it: twg jira workitem get failed (exit 1)'),
    ]);
  });

  it('skips a parent whose get output is not JSON, as a rejected parent', async () => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-17')), view: ok('ABC-1: Parent') });

    const outcome = await createWorkItem({ ...REQUEST, parent: 'ABC-1' }, twg.run);

    expect(twg.calls).toEqual([VIEW_ARGS, CREATE_ARGS]);
    expect(outcome.result).toMatchObject({ parentSkipped: true });
    expect(outcome.diagnostics).toEqual([expect.stringContaining('could not read the output as JSON')]);
  });

  it.each([
    ['missing the issue type', '{"data":[{"key":"ABC-1"}]}'],
    ['a level that is not an integer', '{"data":[{"key":"ABC-1","issuetype":{"hierarchyLevel":"0"}}]}'],
    ['a view with the issue type under fields', '{"key":"ABC-1","fields":{"issuetype":{"hierarchyLevel":0}}}'],
  ])('skips a parent whose view is %s', async (_label, stdout) => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-17')), view: ok(stdout) });

    const outcome = await createWorkItem({ ...REQUEST, parent: 'ABC-1' }, twg.run);

    expect(twg.calls).toEqual([VIEW_ARGS, CREATE_ARGS]);
    expect(outcome.result).toMatchObject({ issueType: 'Task', parentSkipped: true });
    expect(outcome.diagnostics).toEqual([
      expect.stringContaining('could not read the hierarchy level of parent ABC-1'),
    ]);
  });

  it.each([
    ['a subtask', REQUEST, -1],
    ['an initiative', REQUEST, 2],
    ['an umbrella under a level-0 parent', { ...REQUEST, issueType: 'Epic', subtaskIssueType: undefined }, 0],
  ])('skips a parent that cannot take %s', async (_label, request, level) => {
    const twg = fakeTwg({ create: ok(createOutput('ABC-18')), view: ok(viewOutput(level)) });

    const outcome = await createWorkItem({ ...request, parent: 'ABC-1' }, twg.run);

    expect(twg.calls[1]).not.toContain('--parent');
    expect(outcome.result).toMatchObject({ issueType: request.issueType, parentSkipped: true });
    expect(outcome.diagnostics).toEqual([expect.stringContaining(`at hierarchy level ${String(level)}`)]);
  });

  it('reports unparseable create output without running the create again', async () => {
    const twg = fakeTwg({ create: ok('✓ Work item ABC-15 created') });

    const outcome = await createWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([CREATE_ARGS]);
    expect(outcome.ok).toBe(false);
    expect(outcome.result).toEqual({
      issueType: 'Task',
      key: null,
      parentSkipped: false,
      rawOutput: '✓ Work item ABC-15 created',
    });
  });

  it('reports JSON output without data.issue.key as unparsed', async () => {
    const twg = fakeTwg({ create: ok('{"key":"ABC-16"}') });

    const outcome = await createWorkItem(REQUEST, twg.run);

    expect(twg.calls).toHaveLength(1);
    expect(outcome.result.key).toBeNull();
  });

  it('reports a failed create without running it again', async () => {
    const twg = fakeTwg({
      create: { exitCode: 1, stderr: '', stdout: '{"ok":false,"error":{"message":"issue type not found"}}' },
    });

    const outcome = await createWorkItem(REQUEST, twg.run);

    expect(twg.calls).toEqual([CREATE_ARGS]);
    expect(outcome.ok).toBe(false);
    expect(outcome.diagnostics).toEqual([
      'twg jira workitem create failed (exit 1): issue type not found; check Jira before creating again',
    ]);
  });
});

// region | Helpers

/** Builds `twg`'s create output for a work item created as `key`. */
function createOutput(key: string): string {
  return JSON.stringify({ data: { issue: { id: '10001', key } } });
}

/** Builds a `twg` stand-in that records each call and returns the given results for `get` and `create`. */
function fakeTwg(results: { create: CommandResult; view?: CommandResult }) {
  const calls: string[][] = [];
  function run(args: readonly string[]): Promise<CommandResult> {
    calls.push([...args]);
    const result = args[2] === 'get' ? results.view : results.create;
    if (result === undefined) {
      return Promise.reject(new Error(`unexpected twg call: ${args.join(' ')}`));
    }
    return Promise.resolve(result);
  }
  return { calls, run };
}

/** Builds a successful `twg` result with the given stdout. */
function ok(stdout: string): CommandResult {
  return { exitCode: 0, stderr: '', stdout };
}

/** Builds `twg`'s `get` output for a parent whose issue type is at `hierarchyLevel`. */
function viewOutput(hierarchyLevel: number): string {
  return JSON.stringify({ data: [{ issuetype: { hierarchyLevel, name: 'Parent type' }, key: 'ABC-1' }] });
}

// endregion | Helpers
