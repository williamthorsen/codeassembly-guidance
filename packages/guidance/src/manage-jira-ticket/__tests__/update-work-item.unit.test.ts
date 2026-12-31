import { describe, expect, it } from 'vitest';

import type { CommandResult } from '../twg.ts';
import { updateWorkItem } from '../update-work-item.ts';

const UPDATE_ARGS = ['jira', 'workitem', 'update', '--id', 'ABC-7', '--fields-json-input', '/scratch/fields.json'];

describe(updateWorkItem, () => {
  it('replaces the description through one update call', async () => {
    const calls: string[][] = [];

    const outcome = await updateWorkItem('ABC-7', '/scratch/fields.json', (args) => {
      calls.push([...args]);
      return Promise.resolve({ exitCode: 0, stderr: '', stdout: '{"data":{}}' });
    });

    expect(calls).toEqual([UPDATE_ARGS]);
    expect(outcome).toEqual({ ok: true });
  });

  it('reports a failed update without retrying it', async () => {
    const calls: string[][] = [];
    const failure: CommandResult = {
      exitCode: 1,
      stderr: '',
      stdout: JSON.stringify({ error: { message: 'field description cannot be set' }, ok: false }),
    };

    const outcome = await updateWorkItem('ABC-7', '/scratch/fields.json', (args) => {
      calls.push([...args]);
      return Promise.resolve(failure);
    });

    expect(calls).toEqual([UPDATE_ARGS]);
    expect(outcome).toEqual({
      error: 'twg jira workitem update failed (exit 1): field description cannot be set',
      ok: false,
    });
  });
});
