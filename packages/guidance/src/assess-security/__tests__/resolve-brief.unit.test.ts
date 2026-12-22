import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CommandError } from '../command-error.ts';
import { resolveBrief } from '../resolve-brief.ts';
import type { RunRecord } from '../run-record-schemas.ts';
import { BRIEF_VERSION } from '../schemas.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const MISSING = path.join(path.dirname(BRIEF_FILE), 'missing-brief.md');

describe(resolveBrief, () => {
  it('returns the recorded brief when none is given', () => {
    expect(resolveBrief(buildRecord(BRIEF_FILE), undefined)).toBe(BRIEF_FILE);
  });

  it('returns the given brief in place of the recorded one', () => {
    expect(resolveBrief(buildRecord(MISSING), BRIEF_FILE)).toBe(BRIEF_FILE);
  });

  it.each([
    ['neither records nor is given a brief', undefined, undefined, null],
    ['records a brief that does not exist', MISSING, undefined, MISSING],
    ['is given a brief that does not exist', BRIEF_FILE, MISSING, MISSING],
  ])('refuses a run that %s, naming --brief', (_label, recorded, given, expectedPath) => {
    const error = catchError(() => resolveBrief(buildRecord(recorded), given));

    expect(error).toBeInstanceOf(CommandError);
    expect(error).toMatchObject({ code: 'missing-brief', details: { path: expectedPath } });
    expect(error).toHaveProperty('message', expect.stringContaining('--brief'));
  });
});

// region | Helpers

/** Returns a run record that records `brief`, or none when it is undefined. */
function buildRecord(brief: string | undefined): RunRecord {
  return { briefVersion: BRIEF_VERSION, stages: {}, ...(brief !== undefined && { brief }) };
}

/** Returns what `run` throws. */
function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

// endregion | Helpers
