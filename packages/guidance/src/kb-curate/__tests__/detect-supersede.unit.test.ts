import { describe, expect, it } from 'vitest';

import type { StoreAssertion, StoreAssertions } from '../../kb-shared/read-store-assertions.ts';
import { detectSupersede } from '../detect-supersede.ts';

const ROOT = '/vault';
const DIR = `${ROOT}/content/assertions`;

describe('detectSupersede in a legacy store', () => {
  it("doesn't produce any finding for a clean symmetric supersession", () => {
    const old = legacyNote('Old', { supersededBy: 'New.md' });
    const fresh = legacyNote('New', { supersedes: 'Old.md' });

    expect(detectLegacy([old, fresh])).toEqual([]);
  });

  it('resolves a store-relative reference, as kb records it, against the store root', () => {
    const old = legacyNote('Old', { supersededBy: 'content/assertions/New.md' });
    const fresh = legacyNote('New', { supersedes: 'content/assertions/Old.md' });

    expect(detectLegacy([old, fresh])).toEqual([]);
  });

  it('flags supersede.dangling when superseded-by points outside the store', () => {
    const findings = detectLegacy([legacyNote('Old', { supersededBy: 'Missing.md' })]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe('supersede.dangling');
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('Missing.md');
  });

  it('flags supersede.dangling referencing the supersedes field when supersedes points outside the store', () => {
    const findings = detectLegacy([legacyNote('New', { supersedes: 'Gone.md' })]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe('supersede.dangling');
    expect(findings[0]?.message).toContain('supersedes');
  });

  it('does not flag a reference to an assertion file that the reader could not map', () => {
    const findings = detectSupersede({
      storePath: ROOT,
      store: {
        ...store('legacy', [legacyNote('New', { supersedes: 'Broken.md' })]),
        problems: [{ path: `${DIR}/Broken.md`, relativePath: 'content/assertions/Broken.md', errors: ['bad'] }],
      },
    });

    expect(findings).toEqual([]);
  });

  it('flags supersede.asymmetric when the successor does not point back', () => {
    const findings = detectLegacy([legacyNote('Old', { supersededBy: 'New.md' }), legacyNote('New')]);

    expect(findings.map((finding) => finding.rule)).toEqual(['supersede.asymmetric']);
    expect(findings[0]?.severity).toBe('warning');
  });

  it('flags supersede.cycle on every member of a superseded-by loop', () => {
    const findings = detectLegacy([
      legacyNote('A', { supersededBy: 'B.md' }),
      legacyNote('B', { supersededBy: 'A.md' }),
    ]);
    const cycleFindings = findings.filter((finding) => finding.rule === 'supersede.cycle');

    expect(cycleFindings).toHaveLength(2);
    expect(cycleFindings.every((finding) => finding.severity === 'error')).toBe(true);
  });

  it('does not flag a cycle through a dangling edge', () => {
    expect(detectLegacy([legacyNote('A', { supersededBy: 'Gone.md' })]).map((finding) => finding.rule)).toEqual([
      'supersede.dangling',
    ]);
  });
});

describe('detectSupersede in a memex store', () => {
  const OLD_ID = '01JA0000000000000000000000';
  const NEW_ID = '01JB0000000000000000000000';

  it("doesn't produce any finding for a supersession, whose superseded-by the graph derives", () => {
    const findings = detectMemex([memexNote('old', OLD_ID), memexNote('new', NEW_ID, `old--${OLD_ID}`)]);

    expect(findings).toEqual([]);
  });

  it('resolves a bare-ULID reference', () => {
    expect(detectMemex([memexNote('old', OLD_ID), memexNote('new', NEW_ID, OLD_ID)])).toEqual([]);
  });

  it('leaves a reference that does not resolve to kb check', () => {
    expect(detectMemex([memexNote('new', NEW_ID, 'gone--01JC0000000000000000000000')])).toEqual([]);
  });

  it('flags supersede.cycle on every member of a supersedes loop', () => {
    const findings = detectMemex([memexNote('a', OLD_ID, `b--${NEW_ID}`), memexNote('b', NEW_ID, `a--${OLD_ID}`)]);

    expect(findings.map((finding) => finding.rule)).toEqual(['supersede.cycle', 'supersede.cycle']);
  });
});

// region | Helpers

/** Runs the detector over legacy assertions. */
function detectLegacy(assertions: StoreAssertion[]) {
  return detectSupersede({ storePath: ROOT, store: store('legacy', assertions) });
}

/** Runs the detector over memex assertions. */
function detectMemex(assertions: StoreAssertion[]) {
  return detectSupersede({ storePath: ROOT, store: store('memex', assertions) });
}

/** Builds a legacy assertion at `content/assertions/<name>.md` with optional supersede references. */
function legacyNote(name: string, refs: { supersededBy?: string; supersedes?: string } = {}): StoreAssertion {
  return {
    ...baseAssertion(`content/assertions/${name}.md`),
    ...(refs.supersedes !== undefined && { supersedes: refs.supersedes }),
    extra: refs.supersededBy === undefined ? {} : { 'superseded-by': refs.supersededBy },
  };
}

/** Builds a memex assertion with the given id and optional `supersedes` reference. */
function memexNote(slug: string, id: string, supersedes?: string): StoreAssertion {
  return {
    ...baseAssertion(`records/assertions/${slug}--${id}.md`),
    id,
    ...(supersedes !== undefined && { supersedes }),
  };
}

/** Builds an assertion at a store-relative path without supersede references. */
function baseAssertion(relativePath: string): StoreAssertion {
  return {
    recordType: 'assertion',
    path: `${ROOT}/${relativePath}`,
    relativePath,
    title: relativePath,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    tags: ['x'],
    addressedBy: [],
    extra: {},
    body: 'Body.\n',
  };
}

/** Builds a store of `layout` that contains `assertions` and no problems. */
function store(layout: StoreAssertions['layout'], assertions: StoreAssertion[]): StoreAssertions {
  return {
    assertions,
    problems: [],
    layout,
    assertionsDir: layout === 'memex' ? 'records/assertions' : 'content/assertions',
  };
}

// endregion | Helpers
