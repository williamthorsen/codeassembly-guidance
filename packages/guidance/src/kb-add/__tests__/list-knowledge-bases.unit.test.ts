import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeKb } from '../../kb-shared/test-utils/make-kb.ts';
import { writeRegistry } from '../../kb-shared/test-utils/write-registry.ts';
import { writeMemexManifest } from '../../test-utils/write-memex-manifest.ts';
import { listKnowledgeBases, reportDeclaration } from '../list-knowledge-bases.ts';

describe(listKnowledgeBases, () => {
  it("reports each registered KB's declaration and readonly flag, ordered by name", async () => {
    const project = await makeKb();
    await writeConfig(project, 'scope: Decisions about the app.\nkind: project\nrepo: acme/app\n');
    const domain = await makeKb();
    await writeConfig(domain, 'scope: Software engineering practice.\nkind: domain\n');
    const home = await writeRegistry({ zeta: { path: project }, alpha: { path: domain, readonly: true } });

    const listings = await listKnowledgeBases({ startDir: home, home });

    expect(listings).toEqual([
      {
        name: 'alpha',
        path: domain,
        readonly: true,
        scope: 'Software engineering practice.',
        kind: 'domain',
        declared: true,
      },
      {
        name: 'zeta',
        path: project,
        readonly: false,
        scope: 'Decisions about the app.',
        kind: 'project',
        repo: 'acme/app',
        declared: true,
      },
    ]);
  });

  it("reads a memex KB's scope from store.yaml", async () => {
    const memex = await makeKb();
    await writeConfig(memex, 'kind: domain\n');
    await writeMemexManifest(memex, { scope: 'Software engineering practice.', visibility: 'private' });
    const home = await writeRegistry({ memex: { path: memex } });

    const listings = await listKnowledgeBases({ startDir: home, home });

    expect(listings).toEqual([
      {
        name: 'memex',
        path: memex,
        readonly: false,
        scope: 'Software engineering practice.',
        kind: 'domain',
        declared: true,
      },
    ]);
  });

  it('marks a KB without a config as undeclared', async () => {
    const bare = await makeKb();
    const home = await writeRegistry({ bare: { path: bare } });

    const listings = await listKnowledgeBases({ startDir: home, home });

    expect(listings).toEqual([{ name: 'bare', path: bare, readonly: false, scope: null, kind: null, declared: false }]);
  });

  it('reports a malformed config on its own entry without dropping the others', async () => {
    const broken = await makeKb();
    await writeConfig(broken, 'kind: galaxy\n');
    const healthy = await makeKb();
    await writeConfig(healthy, 'scope: Notes.\nkind: domain\n');
    const home = await writeRegistry({ broken: { path: broken }, healthy: { path: healthy } });

    const listings = await listKnowledgeBases({ startDir: home, home });

    expect(listings.map((listing) => [listing.name, listing.declared])).toEqual([
      ['broken', false],
      ['healthy', true],
    ]);
    expect(listings[0]?.configError).toContain('config.yaml');
    expect(listings[1]?.configError).toBeUndefined();
  });

  it('returns an empty list when no KB is registered', async () => {
    const home = await makeKb();

    expect(await listKnowledgeBases({ startDir: home, home })).toEqual([]);
  });
});

describe(reportDeclaration, () => {
  it('counts a project store without a repo as undeclared', () => {
    expect(reportDeclaration({ scope: 'App notes.', kind: 'project' })).toEqual({
      scope: 'App notes.',
      kind: 'project',
      declared: false,
    });
  });

  it('counts a store with a scope but without a kind as undeclared', () => {
    expect(reportDeclaration({ scope: 'Notes.' }).declared).toBe(false);
  });
});

// region | Helpers

/** Writes a store's `.kb/config.yaml`. */
async function writeConfig(kbPath: string, yaml: string): Promise<void> {
  await writeFile(join(kbPath, '.kb', 'config.yaml'), yaml, 'utf8');
}

// endregion | Helpers
