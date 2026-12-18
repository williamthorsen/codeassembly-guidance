import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { JOURNAL_FILE, JOURNAL_MARKDOWN_FILE } from '../journal.ts';
import { updateRunRecord } from '../run-record.ts';
import { ResultsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFixtureTools } from '../test-utils/fixture-tools.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';
import { FIXTURE_ROOT, PLANTED_VALUES } from '../test-utils/scanner-fixtures.ts';

const PLANTED_PERSONAL_DATA = ['jane.doe@example.org', '+1 (604) 555-0147', '4111 1111 1111 1111', '81.2.69.160'];
const PLANTED_UNQUOTED = [
  'hunter2-plain-yaml',
  'key-3ax6xnjp29jd6fds4gc373sgvjxteol0',
  'q7vn2kd9w3mx8pzr5tl1yb4hc6fj0sa2',
  's3cr3tpassw0rd',
  'curl-pass-17',
];

describe('every command', () => {
  it('prints and saves none of the planted secrets, personal data, or author details', () => {
    const scratch = makeScratchDir('security-no-leak-');
    const runDir = path.join(scratch, 'run');
    const tree = writeTree(path.join(scratch, 'tree'));
    const config = path.join(scratch, 'rules.yml');
    writeFileSync(config, 'rules: []\n');
    recordExport(runDir, tree);
    const context = buildContext('/nowhere', {
      scan: buildFixtureTools(['curl', 'gitleaks', 'hadolint', 'osv-scanner', 'semgrep'], []),
    });
    const run = (...argv: string[]): unknown => runCli([argv[0] ?? '', '--run-dir', runDir, ...argv.slice(1)], context);

    const baselineOutputs = [
      run('clock', '--stage', '1', '--event', 'start'),
      run('baseline', '--cache-dir', path.join(scratch, 'cache'), '--semgrep-config', config),
    ];
    pointTreeResultsAt(runDir, 'app/config.js');
    const outputs = [
      ...baselineOutputs,
      run('pii-scan'),
      run('dispose-lead', '--id', 'personal-data-01', '--reason', 'a test fixture'),
      run('show', '--file', 'app/config.js'),
      run('show', '--file', 'app/contacts.txt'),
      run('show', '--file', 'app/.env.example'),
      run('show', '--file', 'app/settings.yml'),
      run('journal', '--type', 'notice-sent', '--subject', 'app/config.js:1', '--note', 'Pushed the notice.'),
      run('clock', '--stage', '1', '--event', 'end'),
    ];
    const refusedResult = run('journal', '--type', 'correction', '--note', `The key is ${PLANTED_VALUES[3] ?? ''}.`);

    for (const output of outputs) expect(output).toMatchObject({ ok: true });
    expect(outputs[4]).toMatchObject({ lines: [{ flagged: { values: [expect.anything()] } }] });
    expect(refusedResult).toMatchObject({ ok: false, error: 'sensitive-note' });
    expect(existsSync(path.join(runDir, JOURNAL_FILE))).toBe(true);
    expect(existsSync(path.join(runDir, JOURNAL_MARKDOWN_FILE))).toBe(true);
    const personalData = ResultsFileSchema.parse(
      JSON.parse(readFileSync(path.join(runDir, 'baseline', 'personal-data.json'), 'utf8')),
    );
    expect(personalData.results.map(({ rule }) => rule).toSorted()).toEqual([
      'email',
      'ip-address',
      'payment-card',
      'phone',
    ]);
    const writtenText = [
      ...[...outputs, refusedResult].map((output) => JSON.stringify(output)),
      ...readAllFiles(runDir),
    ].join('\n');
    for (const value of [...PLANTED_VALUES, ...PLANTED_PERSONAL_DATA, ...PLANTED_UNQUOTED]) {
      expect(writtenText).not.toContain(value);
    }
  });
});

// region | Helpers

/**
 * Points each saved gitleaks tree result at `file`, which the fixture report names under a tree path other than the
 * test's own.
 */
function pointTreeResultsAt(runDir: string, file: string): void {
  const resultsPath = path.join(runDir, 'baseline', 'gitleaks.json');
  const saved = ResultsFileSchema.parse(JSON.parse(readFileSync(resultsPath, 'utf8')));
  const results = saved.results.map((result) => (result.detail === 'tree' ? { ...result, file } : result));
  writeFileSync(resultsPath, JSON.stringify({ ...saved, results }));
}

/** Records an export of `tree` in the run directory. */
function recordExport(runDir: string, tree: string): void {
  updateRunRecord(runDir, (record) => ({
    ...record,
    export: {
      commit: 'f'.repeat(40),
      root: FIXTURE_ROOT,
      scope: ['app'],
      exclude: [],
      out: tree,
      files: [
        'app/.env.example',
        'app/Dockerfile',
        'app/config.js',
        'app/contacts.txt',
        'app/package-lock.json',
        'app/run.js',
        'app/settings.yml',
      ],
    },
  }));
}

/** Writes an exported tree that contains planted secrets, quoted and unquoted, and each class of personal data. */
function writeTree(tree: string): string {
  mkdirSync(path.join(tree, 'app'), { recursive: true });
  const environment = [
    `AWS_SECRET_ACCESS_KEY=${PLANTED_VALUES[4] ?? ''}`,
    `MAILGUN_KEY=${PLANTED_UNQUOTED[1] ?? ''}`,
    `ENCRYPTION_KEY=${PLANTED_UNQUOTED[2] ?? ''}`,
    `MYSQL_ROOT_PW=${PLANTED_UNQUOTED[3] ?? ''}`,
    `# curl -u admin:${PLANTED_UNQUOTED[4] ?? ''} https://example.com/api`,
  ];
  writeFileSync(path.join(tree, 'app', '.env.example'), `${environment.join('\n')}\n`);
  writeFileSync(path.join(tree, 'app', 'Dockerfile'), 'FROM node:latest\n');
  writeFileSync(path.join(tree, 'app', 'config.js'), `const api_key = "${PLANTED_VALUES[3] ?? ''}";\n`);
  writeFileSync(path.join(tree, 'app', 'contacts.txt'), `${PLANTED_PERSONAL_DATA.join('\n')}\n`);
  writeFileSync(path.join(tree, 'app', 'package-lock.json'), '{}\n');
  writeFileSync(path.join(tree, 'app', 'run.js'), 'eval(input);\n');
  writeFileSync(path.join(tree, 'app', 'settings.yml'), `database:\n  password: ${PLANTED_UNQUOTED[0] ?? ''}\n`);
  return tree;
}

// endregion | Helpers
