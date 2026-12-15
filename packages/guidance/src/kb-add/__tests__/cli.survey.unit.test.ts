import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { makeKb } from '../../kb-shared/test-utils/make-kb.ts';
import { writeRegistry } from '../../kb-shared/test-utils/write-registry.ts';
import { makeBodyStream } from '../../test-utils/make-body-stream.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runAdd } from '../cli.ts';
import { NOW } from '../test-utils/now.ts';

const NOTE =
  '---\ntitle: A\nrecordType: assertion\ncreated: 2026-05-01\nupdated: 2026-05-01\ntags: [x]\n---\n\nBody.\n';

describe(runAdd, () => {
  it('surveys a store, reporting its KB, taxonomy path, declared domains, and undeclared folders', async () => {
    const kbPath = await makeKb();
    await writeFile(
      join(kbPath, '.kb', 'taxonomy.yaml'),
      'domains:\n  engineering: Software engineering practice\n',
      'utf8',
    );
    await mkdir(join(kbPath, 'content', 'assertions', 'languages'), { recursive: true });
    await writeFile(join(kbPath, 'content', 'assertions', 'languages', 'Types.md'), NOTE, 'utf8');

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: kbPath,
      now: NOW,
      home: kbPath,
    });

    expect(result.ok).toBe(true);
    if (!(result.ok && result.mode === 'survey')) {
      return;
    }

    expect(result.kb.path).toBe(kbPath);
    expect(result.taxonomyPath).toBe(join(kbPath, '.kb', 'taxonomy.yaml'));
    expect(result.visibility).toBe('private');
    expect(result.domains).toEqual([
      { path: 'engineering', description: 'Software engineering practice', provisional: false, noteCount: 0 },
    ]);
    expect(result.undeclaredFolders).toEqual([{ path: 'languages', noteCount: 1 }]);
  });

  it("reports a shared store's visibility", async () => {
    const kbPath = await makeKb({ visibility: 'shared' });

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: kbPath,
      now: NOW,
      home: kbPath,
    });

    expect(result).toMatchObject({ ok: true, mode: 'survey', visibility: 'shared' });
  });

  it('surveys a store that does not declare a taxonomy', async () => {
    const kbPath = await makeKb();
    await mkdir(join(kbPath, 'content', 'assertions', 'languages'), { recursive: true });
    await writeFile(join(kbPath, 'content', 'assertions', 'languages', 'Types.md'), NOTE, 'utf8');

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: kbPath,
      now: NOW,
      home: kbPath,
    });

    expect(result.ok).toBe(true);
    if (!(result.ok && result.mode === 'survey')) {
      return;
    }

    expect(result.domains).toEqual([]);
    expect(result.undeclaredFolders).toEqual([{ path: 'languages', noteCount: 1 }]);
  });

  it('surveys a KB that the registry marks readonly, which refuses only writes', async () => {
    const kbPath = await makeKb();
    const homeDir = makeScratchDir('kb-add-survey-readonly-');
    await mkdir(join(homeDir, '.agents'), { recursive: true });
    await writeFile(
      join(homeDir, '.agents', 'kb.yaml'),
      `kbs:\n  locked:\n    path: ${kbPath}\n    readonly: true\n`,
      'utf8',
    );

    const result = await runAdd({
      argv: ['--survey', '--kb', 'locked'],
      stdin: makeBodyStream(''),
      startDir: homeDir,
      now: NOW,
      home: homeDir,
    });

    expect(result.ok).toBe(true);
    if (!(result.ok && result.mode === 'survey')) {
      return;
    }

    expect(result.kb.name).toBe('locked');
    expect(result.kb.path).toBe(kbPath);
  });

  it('lists every registered KB with its declaration beside the surveyed store', async () => {
    const surveyed = await makeKb();
    const other = await makeKb();
    await writeFile(join(other, '.kb', 'config.yaml'), 'scope: Engineering practice.\nkind: domain\n', 'utf8');
    const homeDir = await writeRegistry({ practice: { path: other }, project: { path: surveyed } });

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: surveyed,
      now: NOW,
      home: homeDir,
    });

    expect(result).toMatchObject({
      ok: true,
      mode: 'survey',
      declared: false,
      knowledgeBases: [
        { name: 'practice', scope: 'Engineering practice.', kind: 'domain', declared: true },
        { name: 'project', path: surveyed, scope: null, kind: null, declared: false },
      ],
    });
  });

  it('reports the failure with the registered KBs when the survey cannot resolve a destination', async () => {
    const kbPath = await makeKb();
    const homeDir = await writeRegistry({ primary: { path: kbPath } });

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: homeDir,
      now: NOW,
      home: homeDir,
    });

    expect(result).toMatchObject({
      ok: false,
      error: 'missing-destination',
      details: { knowledgeBases: [{ name: 'primary', path: kbPath, declared: false }] },
    });
  });

  it('returns a survey without consuming stdin', async () => {
    const kbPath = await makeKb();
    // A stream that never emits and never ends: Reading it to EOF would hang, so completing proves it went untouched.
    const unendingStdin = new Readable({ read() {} });

    const result = await runAdd({
      argv: ['--survey'],
      stdin: unendingStdin,
      startDir: kbPath,
      now: NOW,
      home: kbPath,
    });

    expect(result.ok).toBe(true);
    expect(unendingStdin.readableDidRead).toBe(false);
  });

  it('returns invalid-config when the store taxonomy is malformed', async () => {
    const kbPath = await makeKb();
    await writeFile(join(kbPath, '.kb', 'taxonomy.yaml'), 'domains:\n  - not-a-mapping\n', 'utf8');

    const result = await runAdd({
      argv: ['--survey'],
      stdin: makeBodyStream(''),
      startDir: kbPath,
      now: NOW,
      home: kbPath,
    });

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }

    expect(result.error).toBe('invalid-config');
    expect(result.message).toContain('taxonomy.yaml');
  });
});
