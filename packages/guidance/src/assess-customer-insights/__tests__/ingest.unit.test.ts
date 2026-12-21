import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ingestAnswers, isIngested } from '../ingest.ts';
import { getRoundDir } from '../run-files.ts';
import { buildAnswer, buildQuestion, makeRunDir, writeInputs, writeRound } from '../test-utils/run-fixture.ts';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe(ingestAnswers, () => {
  it('ingests answers without personal data', () => {
    const { runDir, roundDir } = makeRound('Paying accounts at the end of June: 120\n');

    const record = ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: false, now: NOW });

    expect(record).toEqual({ ingested: true, acceptedVisible: false, hits: [], scannedAt: NOW.toISOString() });
    expect(isIngested(roundDir)).toBe(true);
  });

  it('records a hit by line and class, never by value, and does not ingest it', () => {
    const { runDir, roundDir } = makeRound('Largest account:\nowner jane.doe@example.org\n');

    const record = ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: false, now: NOW });

    expect(record.ingested).toBe(false);
    expect(record.hits).toEqual([{ line: 2, class: 'email' }]);
    expect(readFileSync(path.join(roundDir, 'ingest.json'), 'utf8')).not.toContain('jane.doe');
  });

  it('ingests the hits that the developer accepts', () => {
    const { runDir } = makeRound('owner jane.doe@example.org\n');

    expect(ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: true, now: NOW })).toMatchObject({
      ingested: true,
      acceptedVisible: true,
    });
  });

  it('clears earlier hits when a scan after a redaction finds nothing', () => {
    const { runDir, roundDir } = makeRound('owner jane.doe@example.org\n');
    ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: false, now: NOW });
    writeFileSync(path.join(roundDir, 'answers.md'), 'owner [redacted]\n');

    expect(ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: false, now: NOW })).toMatchObject({
      ingested: true,
      hits: [],
    });
  });

  it.each([
    ['a file source', 'app-dump', 'not-relay-source'],
    ['a source that the inputs do not list', 'support', 'unknown-source'],
  ])('refuses %s', (_case, source, code) => {
    const runDir = makeRunDir();
    writeInputs(runDir, [
      '{ id: app-dump, kind: file, domain: application, name: App database dump, access: ~/dumps/app.pgsql }',
    ]);

    expect(() => ingestAnswers({ runDir, source, round: 1, acceptVisible: false, now: NOW })).toThrow(
      expect.objectContaining({ code }),
    );
  });

  it('refuses a round without saved answers', () => {
    const runDir = makeRunDir();

    expect(() => ingestAnswers({ runDir, source: 'billing', round: 1, acceptVisible: false, now: NOW })).toThrow(
      expect.objectContaining({ code: 'missing-answers' }),
    );
  });
});

// region | Helpers

/** Writes a round whose saved answers contain `text`, and returns the run's and the round's directories. */
function makeRound(text: string): { runDir: string; roundDir: string } {
  const runDir = makeRunDir();
  const question = buildQuestion();
  writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });
  const roundDir = getRoundDir(runDir, 'billing', 1);
  writeFileSync(path.join(roundDir, 'answers.md'), text);
  return { runDir, roundDir };
}

// endregion | Helpers
