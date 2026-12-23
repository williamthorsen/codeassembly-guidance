import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { runDetect } from '../cli.ts';
import { parseRecord, RECORD_PATH } from '../parse-record.ts';
import {
  bothRules,
  createFixtureRoot,
  EM_DASH_SENTENCE,
  expectSuccess,
  foldRejectingNothing,
  NO_VERSIONS,
  recordFold,
  sweep,
  writeRecord,
} from '../test-utils/sweep-fixtures.ts';

describe(`${runDetect.name} with coverage that differs between files`, () => {
  let scratch: string;

  beforeEach(async () => {
    scratch = await createFixtureRoot();
  });

  it('does not batch a covered file with an uncovered one in its directory', async () => {
    await writeFile(path.join(scratch, 'docs/dash.md'), `${EM_DASH_SENTENCE}\n`, 'utf8');
    await recordEverything(scratch);
    await writeFile(path.join(scratch, 'docs/dash.md'), `${EM_DASH_SENTENCE}\nA second line.\n`, 'utf8');

    const { batches, candidates, rejections, summary } = expectSuccess(await sweep(scratch, bothRules()));

    expect(batches.map((batch) => [batch.files, batch.unswept])).toStrictEqual([
      [['docs/dash.md'], ['em-dash', 'reduced-object-relative']],
    ]);
    expect(candidates.map((candidate) => candidate.file)).toStrictEqual(['docs/dash.md']);
    expect(rejections).toStrictEqual([]);
    expect(summary.batchesSkipped).toBe(1);
  });

  it('reports each file under the rules that it still needs, and none of its candidates under the others', async () => {
    await writeFile(path.join(scratch, 'docs/dash.md'), `${EM_DASH_SENTENCE}\n`, 'utf8');
    await recordEverything(scratch);
    await editFileCoverage(scratch, {
      'docs/dash.md': ['reduced-object-relative'],
      'docs/guide.md': ['em-dash'],
    });

    const { batches, candidates } = expectSuccess(await sweep(scratch, bothRules()));

    expect(batches.map((batch) => [batch.files, batch.unswept])).toStrictEqual([
      [['docs/dash.md'], ['reduced-object-relative']],
      [['docs/guide.md'], ['em-dash']],
    ]);
    expect(candidates).toStrictEqual([]);
  });

  it('does not batch a covered file through a sentence that it shares with an uncovered one', async () => {
    await writeFile(path.join(scratch, 'docs/copy.md'), `${EM_DASH_SENTENCE}\n`, 'utf8');
    await recordEverything(scratch);
    await writeFile(path.join(scratch, 'src/notes.md'), `${EM_DASH_SENTENCE}\nA second line.\n`, 'utf8');

    const { batches } = expectSuccess(await sweep(scratch, bothRules()));

    expect(batches.map((batch) => [batch.files, batch.recurring])).toStrictEqual([[['src/notes.md'], false]]);
  });
});

// region | Helpers

/**
 * Removes rules from the coverage that the record lists for each named file, so that the file needs them again at its
 * current prose.
 */
async function editFileCoverage(root: string, uncovered: Readonly<Record<string, readonly string[]>>): Promise<void> {
  const record = parseRecord(await readFile(path.join(root, RECORD_PATH), 'utf8'), NO_VERSIONS);
  const files = { ...record.files };
  for (const [file, rules] of Object.entries(uncovered)) {
    const coverage = files[file];
    if (coverage === undefined) throw new Error(`the record does not list ${file}`);
    files[file] = { ...coverage, rules: coverage.rules.filter((rule) => !rules.includes(rule)) };
  }
  await writeRecord(root, { ...record, files });
}

/** Records a run that covers every file of the fixture tree at both rules without rejecting any site. */
async function recordEverything(root: string): Promise<void> {
  const result = await recordFold(root, JSON.stringify(await foldRejectingNothing(root)));
  if (!result.ok) throw new Error(`expected the record to be written, got ${result.error}`);
}

// endregion | Helpers
