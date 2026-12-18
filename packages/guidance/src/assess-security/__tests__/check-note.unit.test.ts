import { rmSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkNote, countCharacters } from '../check-note.ts';
import { runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildRun } from '../test-utils/build-run.ts';

const CONTEXT = buildContext('/nowhere');

describe('checkNote', () => {
  it.each([
    ['personal data', 'Mailed jane.doe@example.org about it.'],
    ['a generated token', 'The key q7vn2kd9w3mx8pzr5tl1yb4hc6fj0sa2 is live.'],
    ['a value from a flagged line', 'The value hunter2-plain is a test value.'],
  ])('refuses a note that contains %s, without echoing it', (_label, note) => {
    const runDir = buildFlaggedRun();

    expect(() => checkNote(note, runDir, readRunRecord(runDir))).toThrow(
      expect.objectContaining({ code: 'sensitive-note', message: expect.not.stringContaining(note) }),
    );
  });

  it('clears a plain note, and applies every check while the exported tree exists', () => {
    const runDir = buildFlaggedRun();
    const note = 'Kept M01 and M02 apart: config/app.env:2 needs a separate fix.';

    expect(checkNote(note, runDir, readRunRecord(runDir))).toEqual([
      'personal-data',
      'generated-token',
      'flagged-lines',
    ]);
  });

  it('accepts a git commit ID, and skips the flagged-line check once the exported tree is gone', () => {
    const runDir = buildFlaggedRun();
    const record = readRunRecord(runDir);
    rmSync(record.export?.out ?? '', { recursive: true });

    expect(checkNote(`The hit is at ${'0123456789abcdef'.repeat(2)}01234567.`, runDir, record)).toEqual([
      'personal-data',
      'generated-token',
    ]);
  });
});

describe('countCharacters', () => {
  it('counts each user-perceived character once, an emoji and an accented letter included', () => {
    expect(countCharacters('ok 👍🏼 é')).toBe(6);
  });
});

describe('journal', () => {
  it('appends the agent entry with its subjects and note, stamped with the open stage', () => {
    const runDir = buildFlaggedRun();
    runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'start'], CONTEXT);
    const result = runCli(
      ['journal', '--run-dir', runDir, '--type', 'notice-sent', '--subject', 'gitleaks-01', '--note', 'Pushed it.'],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: true, id: 'entry-2', stage: '1', type: 'notice-sent' });
    expect(readJournal(runDir).at(-1)).toMatchObject({
      type: 'notice-sent',
      subjects: ['gitleaks-01'],
      data: { stage: '1', note: 'Pushed it.' },
    });
  });

  it.each([
    ['a helper type', ['--type', 'stage-started', '--note', 'x']],
    ['an empty note', ['--type', 'ruling', '--note', ' ']],
    ['a note over 500 characters', ['--type', 'ruling', '--note', 'x'.repeat(501)]],
    ['a subject with a space', ['--type', 'ruling', '--note', 'x', '--subject', 'a b']],
  ])('refuses %s and appends nothing', (_label, flags) => {
    const runDir = buildFlaggedRun();

    expect(runCli(['journal', '--run-dir', runDir, ...flags], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(readJournal(runDir)).toEqual([]);
  });

  it('refuses a sensitive note and appends nothing', () => {
    const runDir = buildFlaggedRun();
    const flags = ['--type', 'correction', '--note', 'Use hunter2-plain.'];

    expect(runCli(['journal', '--run-dir', runDir, ...flags], CONTEXT)).toMatchObject({
      ok: false,
      error: 'sensitive-note',
    });
    expect(readJournal(runDir)).toEqual([]);
  });
});

// region | Helpers

/** Builds a run whose gitleaks tree scan flags line 2 of `config/app.env`. */
function buildFlaggedRun(): string {
  return buildRun({
    files: { 'config/app.env': 'NAME=app\npassword = "hunter2-plain"\n' },
    results: {
      gitleaks: [
        {
          id: 'gitleaks-01',
          tool: 'gitleaks',
          rule: 'generic-password',
          file: 'config/app.env',
          startLine: 2,
          endLine: 2,
          commit: null,
          reference: null,
          severity: null,
          detail: 'tree',
          disposition: 'lead',
          reason: null,
        },
      ],
    },
  });
}

// endregion | Helpers
