import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { findClasses, findMatches, MAX_FILE_BYTES, PERSONAL_DATA_CLASSES } from '../personal-data.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { ResultsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';
import { saveGitleaksResults } from '../test-utils/save-gitleaks-results.ts';
import { isVisibleInRendering } from '../visible-personal-data.ts';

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

describe('findMatches', () => {
  it.each([
    ['email', PLANTED.email],
    ['phone', PLANTED.phone],
    ['payment-card', PLANTED.card],
    ['ip-address', PLANTED.ipv4],
    ['ip-address', PLANTED.ipv6],
  ] as const)('returns the span of a %s', (dataClass, value) => {
    const line = `see ${value} here`;

    expect(findMatches(line, [dataClass])).toEqual([{ dataClass, start: 4, end: 4 + value.length }]);
  });

  it('returns every match on a line, class by class and by position within a class', () => {
    const line = `a@example.org, then ${PLANTED.phone}, then b@example.org`;

    const matches = findMatches(line, PERSONAL_DATA_CLASSES);

    expect(matches.map(({ dataClass, start, end }) => [dataClass, line.slice(start, end)])).toEqual([
      ['email', 'a@example.org'],
      ['email', 'b@example.org'],
      ['phone', PLANTED.phone],
    ]);
  });

  it('leaves out a candidate that fails its validation', () => {
    expect(findMatches('id 4111 1111 1111 1112 at 10.0.0.5', PERSONAL_DATA_CLASSES)).toEqual([]);
  });

  it('finds the classes that findClasses reports, on every line of the class tests', () => {
    for (const line of [`contact: ${PLANTED.email}`, `card = "${PLANTED.card}"`, 'at 2026-12-16 12:00:00']) {
      const classes = new Set(findMatches(line, PERSONAL_DATA_CLASSES).map(({ dataClass }) => dataClass));

      expect([...classes]).toEqual(findClasses(line, PERSONAL_DATA_CLASSES));
    }
  });
});

describe('pii-scan', () => {
  it('records the file, the line, and the class of each hit, and never the value', () => {
    const { runDir } = prepareTree();

    const result = runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      counts: { results: 5, resultsByClass: { email: 1, 'ip-address': 2, 'payment-card': 1, phone: 1 }, visible: 0 },
      visible: [],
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
        counts: { results: 1, visible: 0 },
        detail: 'classes: email; skipped 1 binary, 1 large, and 1 linked files',
      }),
    ]);
  });

  it('does not report a match that `show` masks outside a literal as visible', () => {
    const runDir = prepareFile(
      `owner ${PLANTED.email}\nresolver 8.8.8.8\nhost ${PLANTED.ipv6}\ncall ${PLANTED.phone}\n`,
    );

    const result = runCli(['pii-scan', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({ ok: true, counts: { results: 4, visible: 0 }, visible: [] });
  });

  it('reports a match on a flagged line as visible only when the run reveals flagged lines', () => {
    const content = `const a = 1;\nconst key = "x"; // ${PLANTED.email}\n`;
    const masked = prepareFile(content);
    const revealed = prepareFile(content);
    for (const runDir of [masked, revealed]) {
      saveGitleaksResults(runDir, [{ file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree' }]);
    }
    updateRunRecord(revealed, (record) => ({ ...record, revealFlagged: true }));

    const maskedResult = runCli(['pii-scan', '--run-dir', masked], buildContext('/nowhere'));
    const revealedResult = runCli(['pii-scan', '--run-dir', revealed], buildContext('/nowhere'));

    expect(maskedResult).toMatchObject({ counts: { visible: 0 }, visible: [] });
    expect(revealedResult).toMatchObject({
      counts: { visible: 1 },
      visible: [{ file: 'src/app.ts', line: 2, class: 'email' }],
    });
    const saved = ResultsFileSchema.parse(readJson(path.join(revealed, 'baseline', 'personal-data.json')));
    expect(saved.results.map(({ detail }) => detail)).toEqual(['visible in show']);
    expect(readRunRecord(revealed).baseline?.tools[1]).toMatchObject({ counts: { results: 1, visible: 1 } });
    expect(JSON.stringify(revealedResult)).not.toContain(PLANTED.email);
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

describe('isVisibleInRendering', () => {
  it.each([
    ['an unmasked address', 'host 8.8.4.4', 'ip-address', true],
    ['an email whose mask names its domain', 'owner «email@example.org»', 'email', false],
    ['a masked literal', 'const a = "«str:20»";', 'phone', false],
  ] as const)('reports %s', (_label, text, dataClass, visible) => {
    expect(isVisibleInRendering(text, dataClass)).toBe(visible);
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

/** Writes an exported tree with `src/app.ts` alone, and records the export in a run directory. */
function prepareFile(content: string): string {
  const scratch = makeScratchDir('security-pii-visible-');
  const tree = path.join(scratch, 'tree');
  const runDir = path.join(scratch, 'run');
  mkdirSync(path.join(tree, 'src'), { recursive: true });
  writeFileSync(path.join(tree, 'src', 'app.ts'), content);
  updateRunRecord(runDir, (record) => ({
    ...record,
    export: { commit: 'f'.repeat(40), root: scratch, scope: ['src'], exclude: [], out: tree, files: ['src/app.ts'] },
  }));
  return runDir;
}

/** Parses a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// endregion | Helpers
