import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { confirmClassification, requireConfirmedClassification } from '../classification.ts';
import type { Classification } from '../dump-schemas.ts';
import { writeJsonFile } from '../run-files.ts';
import { makeRunDir } from '../test-utils/run-fixture.ts';

const NOW = new Date('2026-12-20T12:00:00.000Z');

describe(requireConfirmedClassification, () => {
  it('refuses an absent classification', () => {
    const runDir = makeRunDir();

    expect(() => requireConfirmedClassification(runDir, 'app-dump')).toThrow(
      expect.objectContaining({ code: 'missing-classification' }),
    );
  });

  it('refuses an unconfirmed classification and returns a confirmed one', () => {
    const runDir = makeRunDir();
    writeClassification(runDir, buildClassification());

    expect(() => requireConfirmedClassification(runDir, 'app-dump')).toThrow(
      expect.objectContaining({ code: 'unconfirmed-classification' }),
    );

    confirmClassification({ runDir, source: 'app-dump', by: 'Dev', now: NOW });

    expect(requireConfirmedClassification(runDir, 'app-dump').confirmed).toEqual({ by: 'Dev', at: NOW.toISOString() });
  });
});

describe(confirmClassification, () => {
  it('refuses an invalid classification with the field named, and confirms nothing', () => {
    const runDir = makeRunDir();
    const classification = buildClassification();
    const file = writeClassification(runDir, {
      ...classification,
      fields: [{ ...classification.fields[0], class: 'secret' }],
    });
    const before = readFileSync(file, 'utf8');

    expect(() => confirmClassification({ runDir, source: 'app-dump', by: 'Dev', now: NOW })).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('fields.0.class') }),
    );
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses an empty --by', () => {
    const runDir = makeRunDir();
    writeClassification(runDir, buildClassification());

    expect(() => confirmClassification({ runDir, source: 'app-dump', by: ' ', now: NOW })).toThrow(
      expect.objectContaining({ code: 'invalid-args' }),
    );
  });
});

// region | Helpers

/** Returns an unconfirmed classification of one readable field. */
function buildClassification(): Classification {
  return {
    source: 'app-dump',
    proposedAt: NOW.toISOString(),
    confirmed: null,
    fields: [{ table: 'public.accounts', column: 'plan', class: 'readable', identifier: false, reason: 'no rule' }],
    keys: { user: null, account: null, references: [] },
  };
}

/** Writes a source's classification, valid or not, and returns its path. */
function writeClassification(runDir: string, value: unknown): string {
  const file = path.join(runDir, 'file/app-dump/classification.json');
  writeJsonFile(file, value);
  return file;
}

// endregion | Helpers
