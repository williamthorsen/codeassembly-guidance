import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { CodebookSchema, type Theme } from '../coding-schemas.ts';
import { writeJsonFile } from '../run-files.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };

describe('CodebookSchema', () => {
  it('accepts themes of each kind, with a feature area or null', () => {
    const result = CodebookSchema.safeParse({
      version: 1,
      themes: [
        buildTheme({ id: 'T01', kind: 'problem', area: 'billing' }),
        buildTheme({ id: 'T02', name: 'Export reports', kind: 'task', area: null }),
        buildTheme({ id: 'T03', name: 'Dark mode', kind: 'request', area: null }),
      ],
    });

    expect(result.success).toBe(true);
  });

  it('refuses two themes that share an ID', () => {
    const result = CodebookSchema.safeParse({
      version: 1,
      themes: [buildTheme(), buildTheme({ name: 'Another name' })],
    });

    expect(result.error?.issues).toEqual([expect.objectContaining({ message: 'two themes share an ID' })]);
  });

  it('refuses two themes that share a name, whatever its case', () => {
    const result = CodebookSchema.safeParse({
      version: 1,
      themes: [buildTheme(), buildTheme({ id: 'T02', name: 'INVOICE ERRORS' })],
    });

    expect(result.error?.issues).toEqual([expect.objectContaining({ message: 'two themes share a name' })]);
  });

  it('refuses a kind outside the list', () => {
    const result = CodebookSchema.safeParse({ version: 1, themes: [{ ...buildTheme(), kind: 'praise' }] });

    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['themes', 0, 'kind'] })]);
  });
});

describe('schema', () => {
  it.each(['codebook', 'coding-assignments', 'codings', 'themes'])('accepts the kind %s', async (kind) => {
    const result = await runCli(['schema', '--kind', kind], CONTEXT);

    expect(result).toMatchObject({ ok: true, kind, schema: expect.objectContaining({ type: 'object' }) });
  });
});

describe('validate', () => {
  it('validates a codebook file against its kind', async () => {
    const file = path.join(makeScratchDir('coding-schemas-'), 'codebook.json');
    writeJsonFile(file, { version: 1, themes: [buildTheme()] });

    const result = await runCli(['validate', '--kind', 'codebook', '--file', file], CONTEXT);

    expect(result).toEqual({ ok: true, kind: 'codebook', file });
  });
});

// region | Helpers

/** Returns a codebook theme, a problem of the `billing` area, with any field replaced. */
function buildTheme(overrides: Partial<Theme> = {}): Theme {
  return {
    id: 'T01',
    name: 'Invoice errors',
    kind: 'problem',
    area: 'billing',
    definition: 'An invoice shows a wrong amount or line.',
    includes: 'Wrong totals, wrong taxes, missing lines.',
    excludes: 'Questions about how to read an invoice.',
    ...overrides,
  };
}

// endregion | Helpers
