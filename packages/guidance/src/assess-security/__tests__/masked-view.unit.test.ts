import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { maskSource } from '../masked-view.ts';
import { updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';

const SECRET = 'x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG';

describe('maskSource', () => {
  it.each([
    ['a double-quoted literal', `const key = "${SECRET}";`, 'const key = "«str:30»";'],
    ['a single-quoted literal with an escaped quote', String.raw`s = 'it\'s';`, "s = '«str:5»';"],
    ['an empty literal', 'const empty = "";', 'const empty = "";'],
    ['an email outside a literal', '// owner: jane.doe@example.org', '// owner: «email@example.org»'],
    ['a long digit run', 'const id = 1734350400000;', 'const id = «digits:13»;'],
    ['a phone number in a comment', '# call 604-555-0147', '# call «digits:10»'],
    ['a short number', 'retry(3, 250);', 'retry(3, 250);'],
    ['an apostrophe in prose, to the end of its line', "// don't log 4111111111111111", "// don'«str:22»"],
    ['an unquoted value of a secret-named key', `AWS_SECRET_ACCESS_KEY=${SECRET}`, 'AWS_SECRET_ACCESS_KEY=«value:30»'],
    ['an unquoted YAML password', 'password: hunter2-plain-yaml', 'password: «value:18»'],
    ['an exported token', `export GITHUB_TOKEN=${SECRET}`, 'export GITHUB_TOKEN=«value:30»'],
    ['a generated token outside an assignment', `  ${SECRET}==`, '  «token:32»'],
    ['a long hexadecimal token', `sum ${'0f'.repeat(20)}`, 'sum «token:40»'],
    [
      'the credentials of a URL',
      'DATABASE_URL=postgres://admin:hunter2@db.internal/app',
      'DATABASE_URL=postgres://«userinfo»@db.internal/app',
    ],
    ['a value of a key named by a `key` segment', 'MAILGUN_KEY=key-3ax6xnjp29', 'MAILGUN_KEY=«value:14»'],
    ['a value of a key named by a `pw` segment', 'MYSQL_ROOT_PW=s3cr3tpassw0rd', 'MYSQL_ROOT_PW=«value:14»'],
    ['a single-case token with digits', 'seed q7vn2kd9w3mx8pzr5tl1yb4hc6fj0sa2', 'seed «token:32»'],
    ['the credentials of a `-u` option', 'curl -u admin:hunter2 https://x.test', 'curl -u «userinfo» https://x.test'],
    ['the credentials of a `--user` option', 'curl --user=admin:hunter2 x.test', 'curl --user=«userinfo» x.test'],
    ['a short public IPv4 address', 'resolver 8.8.8.8 port 53', 'resolver «ip» port 53'],
    ['a public IPv6 address', 'host 2a00:1450:4001:82a::200e;', 'host «ip»;'],
  ])('masks %s', (_label, line, expected) => {
    expect(maskSource(line)).toEqual([expected]);
  });

  it.each([
    ['a comparison with a secret-named variable', 'if (token === undefined) return;'],
    ['a long identifier without digits', 'const context = buildScanContextFromOptions(options);'],
    ['a lowercase path with digits', '// see packages/guidance/src/v2/assess-security-scanners'],
    ['a name that ends in `key` without a separator', 'monkey: banana'],
    ['a loopback address', 'listen 127.0.0.1:8080'],
    ['a private address', 'gateway 10.0.0.1'],
    ['a time of day', 'at 12:30:45'],
  ])('leaves %s readable', (_label, line) => {
    expect(maskSource(line)).toEqual([line]);
  });

  it('masks a template literal across lines, and only within it', () => {
    const content = ['const body = `', `  token: ${SECRET}`, '`;', 'call(1);', ''].join('\n');

    expect(maskSource(content)).toEqual(['const body = `', '«str:39»', '`;', 'call(1);']);
  });

  it('masks each flagged line whole and keeps tracking literals through it', () => {
    const content = ['a = 1', 'b = `', 'TOKEN_LIKE value', '`', 'c = 3'].join('\n');

    expect(maskSource(content, new Set([1, 3]))).toEqual(['«flagged:5»', 'b = `', '«flagged:16»', '`', 'c = 3']);
  });

  it('masks a triple-quoted literal across lines', () => {
    const content = ['doc = """', 'jane.doe@example.org', '"""', 'x = 1'].join('\n');

    expect(maskSource(content)).toEqual(['doc = """', '«str:20»', '"""', 'x = 1']);
  });
});

describe('show', () => {
  it('prints the requested lines, masked, with their numbers', () => {
    const runDir = prepareRun(['first', 'const key = "secret";', 'third', 'fourth'].join('\n'));

    const result = runCli(
      ['show', '--run-dir', runDir, '--file', 'src/app.ts', '--from', '2', '--to', '3'],
      buildContext('/nowhere'),
    );

    expect(result).toEqual({
      ok: true,
      file: 'src/app.ts',
      totalLines: 4,
      lines: [
        { number: 2, text: 'const key = "«str:6»";' },
        { number: 3, text: 'third' },
      ],
    });
  });

  it('masks each line that a saved gitleaks tree result flags, and only in its file', () => {
    const runDir = prepareRun(['plain = 1', 'ENCRYPTION_SALT=lowercaseonly', 'plain = 3'].join('\n'));
    saveGitleaksResults(runDir, [
      { file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree' },
      { file: 'src/app.ts', startLine: 3, endLine: 3, detail: null },
      { file: 'src/other.ts', startLine: 1, endLine: 1, detail: 'tree' },
    ]);

    const result = runCli(['show', '--run-dir', runDir, '--file', 'src/app.ts'], buildContext('/nowhere'));

    expect(result).toMatchObject({
      lines: [
        { number: 1, text: 'plain = 1' },
        { number: 2, text: '«flagged:29»' },
        { number: 3, text: 'plain = 3' },
      ],
    });
  });

  it('describes each value of a flagged line by its facts, with the rules that flag it', () => {
    const runDir = prepareRun(['plain = 1', `const key = "${SECRET}"; const other = "changeme";`].join('\n'));
    saveGitleaksResults(runDir, [
      { file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree', rule: 'generic-api-key' },
      { file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree', rule: 'aws-access-token' },
      { file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree', rule: 'generic-api-key' },
    ]);

    const result = runCli(['show', '--run-dir', runDir, '--file', 'src/app.ts'], buildContext('/nowhere'));

    expect(result).toMatchObject({
      lines: [
        { number: 1, text: 'plain = 1' },
        {
          number: 2,
          text: expect.stringMatching(/^«flagged:\d+»$/),
          flagged: {
            rules: ['aws-access-token', 'generic-api-key'],
            values: [
              { length: SECRET.length, prefix: null, dummy: null },
              { length: 8, prefix: null, dummy: 'changeme' },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it('prints a flagged line raw when the run record reveals flagged lines, and renders the lines after it the same', () => {
    const content = ['const t = `', SECRET, '`; const after = "masked";'].join('\n');
    const masked = prepareRun(content);
    const revealed = prepareRun(content);
    for (const runDir of [masked, revealed]) {
      saveGitleaksResults(runDir, [{ file: 'src/app.ts', startLine: 2, endLine: 2, detail: 'tree' }]);
    }
    updateRunRecord(revealed, (record) => ({ ...record, revealFlagged: true }));

    const show = (runDir: string): unknown =>
      runCli(['show', '--run-dir', runDir, '--file', 'src/app.ts'], buildContext('/nowhere'));

    expect(show(revealed)).toMatchObject({
      lines: [{ text: 'const t = `' }, { text: SECRET, flagged: { values: [{ length: SECRET.length }] } }, {}],
    });
    expect(show(masked)).toMatchObject({ lines: [{}, { text: `«flagged:${SECRET.length}»` }, {}] });
    expect(readLine(show(revealed), 2)).toEqual(readLine(show(masked), 2));
  });

  it('masks a literal opened above the requested range', () => {
    const runDir = prepareRun(['const t = `', SECRET, '`;'].join('\n'));

    const result = runCli(
      ['show', '--run-dir', runDir, '--file', 'src/app.ts', '--from', '2'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ lines: [{ number: 2, text: '«str:30»' }, { number: 3 }] });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it('prints 200 lines by default and clamps a range past the end', () => {
    const runDir = prepareRun(Array.from({ length: 250 }, (_, index) => `line ${index + 1}`).join('\n'));

    const byDefault = runCli(['show', '--run-dir', runDir, '--file', 'src/app.ts'], buildContext('/nowhere'));
    const pastEnd = runCli(
      ['show', '--run-dir', runDir, '--file', 'src/app.ts', '--from', '240', '--to', '900'],
      buildContext('/nowhere'),
    );

    expect(byDefault).toMatchObject({ totalLines: 250 });
    expect(readLineNumbers(byDefault)).toEqual([1, 200, 200]);
    expect(readLineNumbers(pastEnd)).toEqual([240, 250, 11]);
  });

  it.each([
    ['a path that escapes the tree', ['--file', '../outside.txt']],
    ['a file outside the export', ['--file', 'src/other.ts']],
    ['a symbolic link', ['--file', 'src/link.txt']],
    ['--to below --from', ['--file', 'src/app.ts', '--from', '3', '--to', '2']],
    ['a line number that is not positive', ['--file', 'src/app.ts', '--from', '0']],
  ])('refuses %s', (_label, extra) => {
    const runDir = prepareRun('content\n');

    expect(runCli(['show', '--run-dir', runDir, ...extra], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

// region | Helpers

/** Returns the text of the line at `index` of a `show` result. */
function readLine(result: unknown, index: number): unknown {
  const lines = typeof result === 'object' && result !== null && 'lines' in result ? result.lines : undefined;
  if (!Array.isArray(lines)) throw new TypeError('the result has no lines');
  return lines[index];
}

/** Returns the first and last line numbers of a `show` result and its line count. */
function readLineNumbers(result: unknown): number[] {
  const lines = typeof result === 'object' && result !== null && 'lines' in result ? result.lines : undefined;
  if (!Array.isArray(lines)) throw new TypeError('the result has no lines');
  const numbers = lines.map((line: { number: number }) => line.number);
  return [numbers.at(0) ?? 0, numbers.at(-1) ?? 0, numbers.length];
}

/** Writes an exported tree with `src/app.ts` and a link to a file outside the tree, and records the export. */
function prepareRun(content: string): string {
  const scratch = makeScratchDir('security-show-');
  const tree = path.join(scratch, 'tree');
  const runDir = path.join(scratch, 'run');
  mkdirSync(path.join(tree, 'src'), { recursive: true });
  writeFileSync(path.join(tree, 'src', 'app.ts'), content);
  writeFileSync(path.join(scratch, 'outside.txt'), `${SECRET}\n`);
  symlinkSync(path.join(scratch, 'outside.txt'), path.join(tree, 'src', 'link.txt'));
  updateRunRecord(runDir, (record) => ({
    ...record,
    export: {
      commit: 'f'.repeat(40),
      root: scratch,
      scope: ['src'],
      exclude: [],
      out: tree,
      files: ['src/app.ts', 'src/link.txt'],
    },
  }));
  return runDir;
}

/** Saves gitleaks results with the given locations and records them in the run record's baseline. */
function saveGitleaksResults(
  runDir: string,
  locations: { file: string; startLine: number; endLine: number; detail: string | null; rule?: string }[],
): void {
  const results = locations.map((location, index) => ({
    id: `gitleaks-${String(index + 1).padStart(2, '0')}`,
    tool: 'gitleaks',
    rule: 'generic-api-key',
    commit: null,
    reference: null,
    severity: null,
    disposition: 'lead',
    reason: null,
    ...location,
  }));
  mkdirSync(path.join(runDir, 'baseline'), { recursive: true });
  writeFileSync(path.join(runDir, 'baseline', 'gitleaks.json'), JSON.stringify({ tool: 'gitleaks', results }));
  updateRunRecord(runDir, (record) => ({
    ...record,
    baseline: {
      tools: [
        {
          name: 'gitleaks',
          version: '8.0.0',
          route: 'local',
          commands: ['gitleaks dir'],
          status: 'ran',
          reason: null,
          detail: null,
          counts: { results: results.length },
          output: 'baseline/gitleaks.json',
        },
      ],
    },
  }));
}

// endregion | Helpers
