import { readFile, writeFile } from 'node:fs/promises';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { NewAssertion } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { readStoreAssertions } from '../../kb-shared/read-store-assertions.ts';
import {
  createKbStoreFixture,
  type KbFixtureRecord,
  type KbStoreFixture,
  writeUnmappableAssertion,
} from '../../test-utils/create-kb-store-fixture.ts';
import { detectCurateFindings, sortFindings } from '../detect.ts';

const NOW = new Date('2026-05-29T00:00:00Z');

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

describe.each(LAYOUTS)('detectCurateFindings in a %s store', (layout) => {
  it("doesn't produce any curate findings for a clean store", async () => {
    const fixture = await createKbStoreFixture({ layout, records: [record('clean', { verifiedAt: '2026-05-25' })] });

    expect(await detectIn(fixture)).toEqual([]);
  });

  it("doesn't report verification.unmarked when the store doesn't use verification", async () => {
    const fixture = await createKbStoreFixture({ layout, records: [record('a'), record('b')] });

    expect(await rulesIn(fixture)).toEqual([]);
  });

  it('reports verification.unmarked for an unmarked assertion when another uses verification', async () => {
    const fixture = await createKbStoreFixture({
      layout,
      records: [record('marked', { verifiedAt: '2026-05-25' }), record('unmarked')],
    });

    const findings = await detectIn(fixture);

    expect(findings.map((finding) => [finding.rule, finding.path])).toEqual([
      ['verification.unmarked', fixture.paths.get('unmarked')],
    ]);
    expect(findings[0]?.message).toContain(layout === 'memex' ? 'verified-at' : 'last-verified');
  });

  it('reports verification staleness past the threshold', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [record('stale', { verifiedAt: '2026-01-01' })] });

    expect(await rulesIn(fixture)).toEqual(['verification.stale']);
  });

  it("doesn't produce any finding for a supersession written by kb's writer", async () => {
    const fixture = await createKbStoreFixture({
      layout,
      records: [record('old'), { ...record('new'), supersedes: 'old' }],
    });

    expect(await rulesIn(fixture)).toEqual([]);
  });
});

describe('detectCurateFindings in a legacy store', () => {
  it('reports an unmappable assertion file as assertion.unreadable', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [record('a')] });
    const brokenPath = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const findings = await detectIn(fixture);

    expect(findings.map((finding) => [finding.rule, finding.severity, finding.path])).toEqual([
      ['assertion.unreadable', 'error', brokenPath],
    ]);
  });

  it('reports a dangling superseded-by target', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [record('old')] });
    await addFrontmatterLine(fixture, 'old', 'superseded-by: content/assertions/domain/Missing.md');

    expect(await rulesIn(fixture)).toEqual(['supersede.dangling']);
  });
});

describe('detectCurateFindings in a memex store', () => {
  it('reports each member of a supersedes loop as supersede.cycle', async () => {
    const fixture = await createKbStoreFixture({
      layout: 'memex',
      records: [record('first'), { ...record('second'), supersedes: 'first' }],
    });
    const store = await readStoreAssertions({ storePath: fixture.root });
    const secondId = store.assertions.find((assertion) => assertion.title === 'second')?.id;
    await addFrontmatterLine(fixture, 'first', `supersedes: second--${secondId}`);

    expect(await rulesIn(fixture)).toEqual(['supersede.cycle', 'supersede.cycle']);
  });
});

describe(sortFindings, () => {
  it('sorts findings by path, then line, then rule', () => {
    const findings = sortFindings([
      { path: 'b.md', rule: 'z.rule', severity: 'error', message: 'm' },
      { path: 'a.md', line: 5, rule: 'a.rule', severity: 'error', message: 'm' },
      { path: 'a.md', line: 2, rule: 'b.rule', severity: 'warning', message: 'm' },
    ]);

    expect(findings.map((finding) => `${finding.path}:${finding.line ?? 0}:${finding.rule}`)).toEqual([
      'a.md:2:b.rule',
      'a.md:5:a.rule',
      'b.md:0:z.rule',
    ]);
  });
});

// region | Helpers

/** Inserts a frontmatter line into a fixture record, as a hand edit would, after its opening delimiter. */
async function addFrontmatterLine(fixture: KbStoreFixture, key: string, line: string): Promise<void> {
  const path = fixture.paths.get(key);
  if (path === undefined) throw new Error(`fixture does not have record "${key}"`);
  const content = await readFile(path, 'utf8');
  if (!content.startsWith('---\n')) throw new Error(`fixture record "${key}" does not open with frontmatter`);
  await writeFile(path, `---\n${line}\n${content.slice('---\n'.length)}`);
}

/** Reads a fixture's assertions and runs the curate-only detectors over them. */
async function detectIn(fixture: KbStoreFixture) {
  const store = await readStoreAssertions({ storePath: fixture.root });
  return sortFindings(detectCurateFindings({ storePath: fixture.root, store, now: NOW, staleAfterDays: 90 }));
}

/** Builds an assertion record titled and keyed by `key` in the `domain` folder. */
function record(key: string, fields: Partial<NewAssertion> = {}): Extract<KbFixtureRecord, { kind: 'assertion' }> {
  return {
    key,
    kind: 'assertion',
    folder: 'domain',
    assertion: {
      title: key,
      createdAt: '2026-05-01',
      updatedAt: '2026-05-01',
      tags: ['topic'],
      addressedBy: [],
      extra: {},
      body: '\nBody.\n',
      ...fields,
    },
  };
}

/** Lists the rules of the curate findings in a fixture, in sorted order. */
async function rulesIn(fixture: KbStoreFixture): Promise<string[]> {
  return (await detectIn(fixture)).map((finding) => finding.rule);
}

// endregion | Helpers
