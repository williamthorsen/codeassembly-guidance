import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readDeclaredSpecs, syncPinnedVersions } from '../src/lib/sync-pinned-versions.ts';

// Rewrite each pinned `<package>@<version>` in the content's Markdown to the version that `package.json` declares, or
// with `--check` refuse a file whose pins differ. `--package-dir <path>` names another package to process.
const packageDir = readPackageDir(process.argv) ?? path.resolve(import.meta.dirname, '..');
const isCheck = process.argv.includes('--check');
const manifest: unknown = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
const results = await syncPinnedVersions(path.join(packageDir, 'content'), readDeclaredSpecs(manifest));

for (const { filePath, errors } of results) {
  for (const { packageName, spec } of errors) {
    console.error(
      `Error: ${filePath} pins ${packageName}, which package.json declares as "${spec}" rather than an exact version.`,
    );
    process.exitCode = 1;
  }
}

for (const { filePath, text, isStale } of results) {
  if (!isStale) {
    continue;
  }
  if (isCheck) {
    console.error(
      `Error: ${filePath} is stale. Regenerate it with \`node packages/guidance/scripts/sync-pinned-versions.ts\`.`,
    );
    process.exitCode = 1;
  } else {
    writeFileSync(filePath, text, 'utf8');
  }
}

// region | Helpers

/** Returns the value of the `--package-dir` option, resolved against the working directory. */
function readPackageDir(argv: ReadonlyArray<string>): string | undefined {
  const index = argv.indexOf('--package-dir');
  const value = index === -1 ? undefined : argv[index + 1];
  return value === undefined ? undefined : path.resolve(value);
}

// endregion | Helpers
