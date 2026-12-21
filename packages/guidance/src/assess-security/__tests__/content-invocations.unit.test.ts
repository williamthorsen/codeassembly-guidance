import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { COMMAND_SPECS, type CommandSpec, isCommandName } from '../command-specs.ts';

const CONTENT_DIR = path.join(import.meta.dirname, '..', '..', '..', 'content');

/** The files written for the helper, whose bare `{command} --flag` spans are its invocations. */
const OWN_FILES = [
  path.join(CONTENT_DIR, 'skills', 'assess-security', 'SKILL.md'),
  ...readdirSync(path.join(CONTENT_DIR, 'subagents'))
    .filter((name) => name.startsWith('security-') && name.endsWith('.md'))
    .map((name) => path.join(CONTENT_DIR, 'subagents', name)),
  ...listMarkdown(path.join(CONTENT_DIR, 'skills', '_data', 'security-review')),
];

/** Files that also invoke other helpers, in which only a span naming `assess-security.mjs` is an invocation. */
const SHARED_FILES = [path.join(CONTENT_DIR, 'skills', '_data', 'entry-points.md')];

describe('helper invocations in the library content', () => {
  const invocations = [
    ...OWN_FILES.flatMap((file) => findInvocations(file, readFileSync(file, 'utf8'), true)),
    ...SHARED_FILES.flatMap((file) => findInvocations(file, readFileSync(file, 'utf8'), false)),
  ];

  it('finds invocations to check', () => {
    expect(invocations.length).toBeGreaterThan(20);
  });

  it('passes each command only the flags that it declares', () => {
    expect(invocations.flatMap(findUndeclaredFlags)).toEqual([]);
  });
});

describe(findInvocations, () => {
  it('reads inline spans and fenced lines, with or without the bundle path, and skips placeholder commands', () => {
    const text = [
      'Run `clock --stage 1 --nope` and `merge`, then `{command} {flags}`.',
      '```bash',
      'node {harness_home_dir}/skills/assess-security/assess-security.mjs show --run-dir {run-dir} [--from {line}]',
      '```',
    ].join('\n');

    expect(findInvocations('f.md', text, true)).toEqual([
      { file: 'f.md', command: 'clock', flags: ['stage', 'nope'] },
      { file: 'f.md', command: 'show', flags: ['run-dir', 'from'] },
    ]);
  });

  it('reads only spans that name the bundle in a shared file', () => {
    const text = 'Run `status --feed`, then `node x/assess-security.mjs locate-run --ticket-dir {dir}`.';

    expect(findInvocations('f.md', text, false)).toEqual([
      { file: 'f.md', command: 'locate-run', flags: ['ticket-dir'] },
    ]);
  });

  it('reports a flag that the command does not declare', () => {
    expect(findUndeclaredFlags({ file: 'f.md', command: 'clock', flags: ['stage', 'nope'] })).toEqual([
      'f.md: clock --nope',
    ]);
  });
});

// region | Helpers

/** One invocation of the helper that a content file contains. */
interface Invocation {
  file: string;
  command: string;
  flags: string[];
}

/**
 * Finds the helper invocations in a Markdown text's inline code spans and fenced lines. In a file of the helper's own,
 * a span that starts with a command name and a flag counts; elsewhere, only a span that names the bundle.
 */
function findInvocations(file: string, text: string, ownFile: boolean): Invocation[] {
  const fenced: string[] = [];
  const prose = text.replaceAll(/^```[^\n]*\n([\s\S]*?)^```/gm, (_block, body: string) => {
    fenced.push(...body.split('\n'));
    return '';
  });
  const spans = [...prose.matchAll(/`([^`\n]+)`/g).map((match) => match[1] ?? ''), ...fenced];
  const pattern = ownFile ? /^(?:.*assess-security\.mjs )?([a-z-]+)( --.*)$/ : /assess-security\.mjs ([a-z-]+)(.*)$/;
  const invocations: Invocation[] = [];
  for (const span of spans) {
    const match = pattern.exec(span.trim());
    const command = match?.[1];
    if (command === undefined || !isCommandName(command)) continue;
    const flags = (match?.[2] ?? '')
      .matchAll(/(?:^|[\s[])--([a-z][a-z-]*)/g)
      .map((flag) => flag[1] ?? '')
      .toArray();
    invocations.push({ file, command, flags });
  }
  return invocations;
}

/** Lists an invocation's flags that its command does not declare, each as `{file}: {command} --{flag}`. */
function findUndeclaredFlags(invocation: Invocation): string[] {
  if (!isCommandName(invocation.command)) return [];
  const spec: CommandSpec = COMMAND_SPECS[invocation.command];
  return invocation.flags
    .filter((flag) => spec.flags.every((declared) => declared.name !== flag))
    .map((flag) => `${path.basename(invocation.file)}: ${invocation.command} --${flag}`);
}

/** Lists the Markdown files under a directory, recursively. */
function listMarkdown(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.md'))
    .map((name) => path.join(directory, name));
}

// endregion | Helpers
