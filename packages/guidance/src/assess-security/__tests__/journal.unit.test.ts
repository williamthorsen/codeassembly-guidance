import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { EntryDraft } from '@williamthorsen/readout-journal';
import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { appendTransition, findOpenStage, JOURNAL_FILE, JOURNAL_MARKDOWN_FILE, readJournal } from '../journal.ts';
import { renderJournal } from '../journal-markdown.ts';
import { EVENT_TYPES, JournalEntrySchema, type JournalEvents, type RunJournalEntry } from '../journal-schemas.ts';
import type { RunRecord } from '../run-record-schemas.ts';
import { BRIEF_VERSION } from '../schemas.ts';
import { SAMPLE_EVENT_DATA } from '../test-utils/sample-event-data.ts';

const AT = new Date('2026-01-01T00:00:00.000Z');

describe('appendTransition', () => {
  it('creates the record and the page, and numbers later entries after the recorded ones', () => {
    const runDir = makeScratchDir('security-journal-');
    append(runDir, [{ type: 'stage-started', subjects: [], data: { stage: '1' } }]);
    const appendedEntries = append(runDir, [
      { type: 'reading-guide-received', subjects: ['src/a.ts'], data: { stage: '5' } },
      { type: 'stage-ended', subjects: [], data: { stage: '1' } },
    ]);

    expect(appendedEntries.map(({ id }) => id)).toEqual(['entry-2', 'entry-3']);
    expect(readJournal(runDir).map(({ type }) => type)).toEqual([
      'stage-started',
      'reading-guide-received',
      'stage-ended',
    ]);
    const page = readFileSync(path.join(runDir, JOURNAL_MARKDOWN_FILE), 'utf8');
    expect(page.split('\n').filter((line) => line.startsWith('- '))).toEqual([
      '- `2026-01-01T00:00:00.000Z` stage 1: Stage 1 started',
      '- `2026-01-01T00:00:00.000Z` stage 5: Reading guide received for src/a.ts',
      '- `2026-01-01T00:00:00.000Z` stage 1: Stage 1 ended',
    ]);
  });

  it('writes nothing when the transition derives no entry', () => {
    const runDir = makeScratchDir('security-journal-');

    expect(append(runDir, [])).toEqual([]);
    expect(readJournal(runDir)).toEqual([]);
  });
});

describe('readJournal', () => {
  it('refuses a line that is not an entry', () => {
    const runDir = makeScratchDir('security-journal-');
    writeFileSync(path.join(runDir, JOURNAL_FILE), '{"type":"stage-started"}\n');

    expect(() => readJournal(runDir)).toThrow(expect.objectContaining({ code: 'invalid-journal' }));
  });
});

describe('findOpenStage', () => {
  it('returns the highest-numbered stage without an end, or null', () => {
    const record: RunRecord = { briefVersion: BRIEF_VERSION, stages: {} };

    expect(findOpenStage(record)).toBeNull();
    expect(findOpenStage({ ...record, stages: { '0': { start: 'a', end: 'b' }, '1': { start: 'c' } } })).toBe('1');
    expect(findOpenStage({ ...record, stages: { '0': { start: 'a', end: 'b' } } })).toBeNull();
  });
});

describe('renderJournal', () => {
  it('renders an entry of every event type, each of which the entry schema accepts', () => {
    const entries = EVENT_TYPES.map((type, index) => {
      const entry = { id: `entry-${index + 1}`, at: AT.toISOString(), type, subjects: ['M01'], data: findSample(type) };
      return JournalEntrySchema.parse(entry);
    });
    const lines = renderJournal(entries)
      .split('\n')
      .filter((line) => line.startsWith('- '));

    expect(lines).toHaveLength(EVENT_TYPES.length);
    expect(lines.every((line) => !line.includes('undefined'))).toBe(true);
  });

  it('states a visible count and flagged lines revealed only when they apply', () => {
    const at = AT.toISOString();
    const entries = [
      {
        type: 'scanner-ran',
        data: { stage: '1', name: 'personal-data', version: null, counts: { results: 3, visible: 2 } },
      },
      {
        type: 'scanner-ran',
        data: { stage: '1', name: 'personal-data', version: null, counts: { results: 3, visible: 0 } },
      },
      { type: 'tree-exported', data: { ...SAMPLE_EVENT_DATA['tree-exported'], revealFlagged: true } },
      { type: 'tree-exported', data: { ...SAMPLE_EVENT_DATA['tree-exported'], revealFlagged: false } },
    ].map((entry, index) => JournalEntrySchema.parse({ id: `entry-${index + 1}`, at, subjects: [], ...entry }));

    const lines = renderJournal(entries)
      .split('\n')
      .filter((line) => line.startsWith('- '));

    expect(lines.map((line) => line.includes('2 visible in show'))).toEqual([true, false, false, false]);
    expect(lines.map((line) => line.includes('with flagged lines revealed'))).toEqual([false, false, true, false]);
  });
});

// region | Helpers

/** Appends a transition whose derivation returns `drafts`. */
function append(runDir: string, drafts: readonly EntryDraft<JournalEvents>[]): RunJournalEntry[] {
  return appendTransition(runDir, { before: 0, action: drafts, after: 1, at: AT }, (_before, action) => action);
}

/** Returns the sample data of the event type that `type` names. */
function findSample(type: string): unknown {
  return Object.entries(SAMPLE_EVENT_DATA).find(([key]) => key === type)?.[1];
}

// endregion | Helpers
