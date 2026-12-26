import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import { CONTENT_ROOT } from '../test-utils/content-root.ts';

// A script that builds a path into a deployed source's support namespace reads a file that no citation names, so
// `sync` delivers that file only when `support:` in the content manifest declares it.

/**
 * A file path inside a deployed source's support namespace. The source segment is a glob, a placeholder, or a name
 * that may be scoped; the captured path is relative to `skills/`.
 */
const SUPPORT_PATH = /skills\/_sources\/(?:@[^/\s]+\/)?[^/\s]+\/([^\s"'`)]+\.[a-z]+)/g;

describe('support declarations', () => {
  it('declare every support file that a script names by path', async () => {
    const declared = new Set(await readDeclaredSupport());
    const named = await listNamedSupportPaths();

    expect(named, 'no script names a support path, so this suite checks nothing').not.toEqual([]);

    const undeclared = named
      .filter(({ supportPath }) => !declared.has(supportPath))
      .map(({ script, supportPath }) => `${script}: ${supportPath}`);
    const message = `A script names a support file that \`support:\` in codeassembly-content.yaml does not declare:\n  ${undeclared.join('\n  ')}`;
    expect(undeclared, message).toEqual([]);
  });
});

// region | Helpers

/** Lists each support path that a script under `scripts/` names, with the script that names it. */
async function listNamedSupportPaths(): Promise<Array<{ script: string; supportPath: string }>> {
  const scriptsDir = path.join(CONTENT_ROOT, 'scripts');
  const entries = await readdir(scriptsDir, { withFileTypes: true });
  const named: Array<{ script: string; supportPath: string }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name === 'README.md') {
      continue;
    }
    const text = await readFile(path.join(scriptsDir, entry.name), 'utf8');
    for (const match of text.matchAll(SUPPORT_PATH)) {
      const supportPath = match[1];
      if (supportPath !== undefined) {
        named.push({ script: entry.name, supportPath });
      }
    }
  }
  return named;
}

/** Reads the `support:` list of the content manifest. */
async function readDeclaredSupport(): Promise<string[]> {
  const manifest: unknown = parseYaml(await readFile(path.join(CONTENT_ROOT, 'codeassembly-content.yaml'), 'utf8'));
  if (typeof manifest !== 'object' || manifest === null || !('support' in manifest)) {
    return [];
  }
  const { support } = manifest;
  return Array.isArray(support) ? support.filter((entry): entry is string => typeof entry === 'string') : [];
}

// endregion | Helpers
