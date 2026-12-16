import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { findClasses, MAX_FILE_BYTES, PERSONAL_DATA_CLASSES } from '../personal-data.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { ResultsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';

const PLANTED = {
  email: 'jane.doe@example.org',
  phone: '+1 (604) 555-0147',
  card: '4111 1111 1111 1111',
  ipv4: '81.2.69.160',
  ipv6: '2a00:1450:4001:82a::200e',
};

describe('findClasses', () => {
  it.each([
    ['email', `contact: ${PLANTED.email}`],
    ['phone', `call ${PLANTED.phone} today`],
    ['phone', 'tel: 604-555-0147'],
    ['payment-card', `card = "${PLANTED.card}"`],
    ['ip-address', `host = '${PLANTED.ipv4}'`],
    ['ip-address', `upstream ${PLANTED.ipv6}`],
  ])('finds %s in %j', (dataClass, line) => {
    expect(findClasses(line, PERSONAL_DATA_CLASSES)).toEqual([dataClass]);
  });

  it.each([
    ['a private, loopback, or documentation address', 'bind 127.0.0.1, 10.0.0.5, 192.0.2.10, and 2001:db8::1'],
    ['a timestamp', 'at 2026-12-16 12:00:00'],
    ['an epoch in milliseconds', 'created: 1734350400000'],
    ['a number that fails the Luhn check', 'id = "4111 1111 1111 1112"'],
    ['a version string', 'gitleaks v8.30.1 and node 24.11.0'],
    ['a time of day', 'opens at 09:30:00'],
  ])('finds nothing in %s', (_label, line) => {
    expect(findClasses(line, PERSONAL_DATA_CLASSES)).toEqual([]);
  });
});

describe('pii-scan', () => {
  it('records the file, the line, and the class of each hit, and never the value', () => {
    const { runDir } = prepareTree();

    const result = runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      results: 5,
      counts: { email: 1, 'ip-address': 2, 'payment-card': 1, phone: 1 },
      output: 'baseline/personal-data.json',
    });
    const saved = ResultsFileSchema.parse(readJson(path.join(runDir, 'baseline', 'personal-data.json')));
    expect(saved.results.map(({ id, rule, file, startLine }) => `${id} ${rule} ${file}:${startLine}`)).toEqual([
      'personal-data-01 email src/contacts.ts:2',
      'personal-data-02 phone src/contacts.ts:3',
      'personal-data-03 payment-card src/contacts.ts:4',
      'personal-data-04 ip-address src/hosts.ts:1',
      'personal-data-05 ip-address src/hosts.ts:2',
    ]);
    const written = [JSON.stringify(result), ...readAllFiles(runDir)].join('\n');
    for (const value of Object.values(PLANTED)) expect(written).not.toContain(value);
  });

  it('records the selected classes and the skipped files in the run record', () => {
    const { runDir } = prepareTree();

    runCli(['pii-scan', '--run-dir', runDir, '--class', 'email'], buildContext('/nowhere'));

    expect(readRunRecord(runDir).baseline?.tools).toEqual([
      expect.objectContaining({
        name: 'personal-data',
        status: 'ran',
        results: 1,
        detail: 'classes: email; skipped 1 binary, 1 large, and 1 linked files',
      }),
    ]);
  });

  it.each([
    ['an unknown class', ['--class', 'name'], 'invalid-args'],
    ['a second scan', [], 'invalid-args'],
  ])('refuses %s', (label, extra, error) => {
    const { runDir } = prepareTree();
    if (label === 'a second scan') runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));

    expect(runCli(['pii-scan', '--run-dir', runDir, ...extra], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error,
    });
  });
});

describe('dispose-lead', () => {
  it('dismisses one result with its reason and leaves the others unchanged', () => {
    const { runDir } = prepareTree();
    runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));
    const argv = ['dispose-lead', '--run-dir', runDir, '--id', 'personal-data-04', '--reason', 'a public test host'];

    const result = runCli(argv, buildContext('/nowhere'));

    expect(result).toEqual({ ok: true, id: 'personal-data-04', tool: 'personal-data', disposition: 'dismissed' });
    const saved = ResultsFileSchema.parse(readJson(path.join(runDir, 'baseline', 'personal-data.json')));
    expect(saved.results.map(({ disposition, reason }) => `${disposition}:${reason ?? ''}`)).toEqual([
      'lead:',
      'lead:',
      'lead:',
      'dismissed:a public test host',
      'lead:',
    ]);
  });

  it.each([
    ['an unknown ID', ['--id', 'gitleaks-99', '--reason', 'not real']],
    ['an empty reason', ['--id', 'personal-data-01', '--reason', ' ']],
  ])('refuses %s', (_label, extra) => {
    const { runDir } = prepareTree();
    runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));

    expect(runCli(['dispose-lead', '--run-dir', runDir, ...extra], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

// region | Helpers

/**
 * Writes an exported tree with planted personal data, a binary file, a file above the size limit, and a link to a
 * file outside the tree, and records the export in a run directory.
 */
function prepareTree(): { runDir: string; tree: string } {
  const scratch = makeScratchDir('security-pii-');
  const tree = path.join(scratch, 'tree');
  const runDir = path.join(scratch, 'run');
  mkdirSync(path.join(tree, 'src'), { recursive: true });
  writeFileSync(
    path.join(tree, 'src', 'contacts.ts'),
    `export const contacts = [\n  '${PLANTED.email}',\n  '${PLANTED.phone}',\n  '${PLANTED.card}',\n];\n`,
  );
  writeFileSync(path.join(tree, 'src', 'hosts.ts'), `const a = '${PLANTED.ipv4}';\nconst b = '${PLANTED.ipv6}';\n`);
  writeFileSync(path.join(tree, 'src', 'logo.png'), Buffer.from([0x89, 0x50, 0x00, 0x47, 0x40]));
  writeFileSync(path.join(tree, 'src', 'big.txt'), `${PLANTED.email}\n`.repeat(MAX_FILE_BYTES / 16));
  const outside = path.join(scratch, 'outside.txt');
  writeFileSync(outside, `${PLANTED.email}\n`);
  symlinkSync(outside, path.join(tree, 'src', 'link.txt'));
  updateRunRecord(runDir, (record) => ({
    ...record,
    export: {
      commit: 'f'.repeat(40),
      root: scratch,
      scope: ['src'],
      exclude: [],
      out: tree,
      files: ['src/big.txt', 'src/contacts.ts', 'src/hosts.ts', 'src/link.txt', 'src/logo.png'],
    },
  }));
  return { runDir, tree };
}

/** Lists the text of every file under `directory`. */
function readAllFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));
}

/** Parses a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// endregion | Helpers
