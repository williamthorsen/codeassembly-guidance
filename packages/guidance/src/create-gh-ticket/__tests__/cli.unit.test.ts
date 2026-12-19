import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCommand } from '../cli.ts';
import { makeFakeGh } from '../test-utils/make-fake-gh.ts';

describe(runCommand, () => {
  it('routes create to gh issue create and prints the result as JSON', async () => {
    const body = writeBody('Adds an export command.');
    const { calls, deps } = makeFakeGh((args) =>
      args[0] === 'issue' ? { stdout: 'https://github.com/acme/site/issues/12\n' } : undefined,
    );

    const output = await runCommand(
      ['create', '--title', 'Add export', '--body-file', body, '--ref-prefix', '#'],
      deps,
    );

    expect(output.exitCode).toBe(0);
    expect(JSON.parse(output.stdout)).toMatchObject({ number: 12, ticketId: '12' });
    expect(calls.at(-1)).toEqual(['issue', 'create', '--title', 'Add export', '--body-file', body]);
  });

  it('routes relate and comment to the issue that the ticket ID and prefix name', async () => {
    const body = writeBody('The plan.');
    const { calls, deps } = makeFakeGh();

    await runCommand(['relate', '--ticket-id', 'ABC-12', '--ref-prefix', 'ABC-', '--parent', '#5'], deps);
    await runCommand(['comment', '--ticket-id', '12', '--ref-prefix', '#', '--body-file', body], deps);

    expect(calls.filter((args) => args[0] === 'issue').map((args) => args.slice(0, 3))).toEqual([
      ['issue', 'edit', '12'],
      ['issue', 'comment', '12'],
    ]);
  });

  it.each([['--help'], ['create', '--help']])('prints the usage and exits 0 for %s', async (...argv) => {
    const output = await runCommand(argv, makeFakeGh().deps);

    expect(output).toMatchObject({ exitCode: 0, stderr: '' });
    expect(output.stdout).toContain('usage:');
  });

  it.each([
    { name: 'a missing subcommand', argv: [], message: 'missing subcommand' },
    { name: 'an unknown subcommand', argv: ['close'], message: "unknown subcommand 'close'" },
    { name: 'a flag of another subcommand', argv: ['relate', '--ticket-id', '12', '--title', 'x'], message: '--title' },
    { name: 'a missing title', argv: ['create', '--body-file', 'BODY'], message: '--title is required' },
    {
      name: 'a missing body file',
      argv: ['create', '--title', 'x', '--body-file', '/nonexistent/b.md'],
      message: 'file not found',
    },
    { name: 'an empty body file', argv: ['create', '--title', 'x', '--body-file', 'EMPTY'], message: 'file is empty' },
    {
      name: 'a relative body file',
      argv: ['create', '--title', 'x', '--body-file', 'body.md'],
      message: 'absolute path',
    },
    { name: 'a malformed --repo', argv: ['relate', '--ticket-id', '12', '--repo', 'docs'], message: '--repo takes' },
    {
      name: 'a ticket ID without its prefix',
      argv: ['relate', '--ticket-id', '12', '--ref-prefix', 'ABC-'],
      message: '--ticket-id 12',
    },
    {
      name: 'a repeated --parent',
      argv: ['relate', '--ticket-id', '12', '--parent', '1', '--parent', '2'],
      message: '--parent may be given once',
    },
  ])('exits 2 on $name, before any gh call', async ({ argv, message }) => {
    const paths: Record<string, string> = { BODY: writeBody('A body.'), EMPTY: writeBody(' \n') };
    const { calls, deps } = makeFakeGh();

    const output = await runCommand(
      argv.map((arg) => paths[arg] ?? arg),
      deps,
    );

    expect(output.exitCode).toBe(2);
    expect(output.stdout).toBe('');
    expect(output.stderr).toContain(message);
    expect(output.stderr).toContain('usage:');
    expect(calls).toEqual([]);
  });
});

// region | Helpers

/** Writes `body` to a file in a scratch directory and returns its absolute path. */
function writeBody(body: string): string {
  const bodyPath = path.join(makeScratchDir('create-gh-ticket-'), 'body.md');
  writeFileSync(bodyPath, body);
  return bodyPath;
}

// endregion | Helpers
