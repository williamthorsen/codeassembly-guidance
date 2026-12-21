import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { STANDARD_VOCABULARY } from '../vocabulary.ts';

const ASSESSOR_PATH = new URL('../../../content/subagents/usability-assessor.md', import.meta.url);

describe('STANDARD_VOCABULARY', () => {
  it('defines each effect and kind as the usability-assessor subagent does', () => {
    const assessor = readAssessorDefinitions();
    const terms = [...STANDARD_VOCABULARY.effects, ...STANDARD_VOCABULARY.kinds];

    expect(Object.fromEntries(terms.map((term) => [term.id, term.definition]))).toEqual(assessor);
  });

  it('labels each term with its id, capitalized', () => {
    for (const term of [...STANDARD_VOCABULARY.effects, ...STANDARD_VOCABULARY.kinds]) {
      expect(term.label).toBe(term.id.charAt(0).toUpperCase() + term.id.slice(1));
    }
  });
});

// region | Helpers

/** Returns the definition of each term that the assessor's `- **id**: definition` lines state, keyed by id. */
function readAssessorDefinitions(): Record<string, string> {
  const text = readFileSync(ASSESSOR_PATH, 'utf8');
  const definitions: Record<string, string> = {};
  for (const match of text.matchAll(/^- \*\*([a-z]+)\*\*: (.+)$/gm)) {
    const [, id, definition] = match;
    if (id !== undefined && definition !== undefined) {
      definitions[id] = definition;
    }
  }
  return definitions;
}

// endregion | Helpers
