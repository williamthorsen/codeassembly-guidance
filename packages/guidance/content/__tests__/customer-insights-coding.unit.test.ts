import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CODERS } from '../../src/assess-customer-insights/coding-schemas.ts';
import { CONTENT_ROOT } from '../test-utils/content-root.ts';

// The second coder's agreement with the first is evidence only when another reader produced it, and a coder that
// follows the session's model changes its reader when a run resumes in another session. Neither fault fails at
// runtime: The theme file still reports a kappa.

const SKILL_PATH = path.join(CONTENT_ROOT, 'skills', 'assess-customer-insights', 'SKILL.md');

/** The model that the skill sets on the dispatch of an entry of `coding-status` with that coder. */
const CODER_MODEL = /`(?<model>[a-z0-9-]+)` for an entry whose `coder` is `(?<coder>[a-z]+)`/g;

describe('assess-customer-insights coder models', () => {
  it('names one model for each coder, and a different one for each', async () => {
    const skill = await readFile(SKILL_PATH, 'utf8');
    const models = new Map(
      skill.matchAll(CODER_MODEL).map((match) => [match.groups?.['coder'], match.groups?.['model']]),
    );

    expect(models.keys().toArray().toSorted()).toEqual([...CODERS].toSorted());
    expect(new Set(models.values()).size).toBe(CODERS.length);
    expect(models.values().toArray()).not.toContain('inherit');
  });
});
