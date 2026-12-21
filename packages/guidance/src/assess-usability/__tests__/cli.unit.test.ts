import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runAssessUsability } from '../cli.ts';
import type { ReportRecord } from '../schema.ts';
import { buildReport } from '../test-utils/build-report.ts';
import { FIXTURE_REPORT_PATH, readFixtureJson } from '../test-utils/fixture-report.ts';
import { STANDARD_VOCABULARY } from '../vocabulary.ts';

const FIXTURE = fileURLToPath(FIXTURE_REPORT_PATH);

/** The fields of a report's subject, each of which a skeleton leaves empty. */
const SUBJECT_FIELDS = ['product', 'target', 'medium', 'repository', 'ticket', 'commit', 'assessedOn', 'evidenceRoot'];

/** Findings of a built report: one in a grouping, one outside every grouping. */
const FINDINGS = [{ id: 'F1', grouping: 'G1' }, { id: 'F2' }];

/** A prototype page with an element that shows a change. */
const PROTOTYPE_PAGE = '<!DOCTYPE html>\n<html><body>\n<main data-ur-demo="G1">Page</main>\n</body></html>\n';

describe(runAssessUsability, () => {
  describe('init', () => {
    it('writes a skeleton with the standard vocabulary that fails validation only on its empty subject and method', async () => {
      const dir = makeScratchDir('assess-usability-');
      const out = path.join(dir, 'usability', 'report.json');

      const output = await runAssessUsability(['init', '--out', out]);

      expect(output.exitCode).toBe(0);
      expect(JSON.parse(output.stdout)).toEqual({ ok: true, command: 'init', out });
      const skeleton: unknown = JSON.parse(readFileSync(out, 'utf8'));
      expect(skeleton).toMatchObject({ schema: 1, vocabulary: STANDARD_VOCABULARY, findings: [], records: [] });
      const invalid: unknown = JSON.parse((await runAssessUsability(['validate', out])).stdout);
      expect(invalid).toMatchObject({ ok: false, error: 'invalid-report' });
      expect(readErrorPaths(invalid).toSorted()).toEqual(
        [...SUBJECT_FIELDS.map((field) => `subject.${field}`), 'method'].toSorted(),
      );
    });

    it('writes a skeleton that is valid once its subject and method are filled in', async () => {
      const dir = makeScratchDir('assess-usability-');
      const out = path.join(dir, 'report.json');
      await runAssessUsability(['init', '--out', out]);
      const skeleton = JSON.parse(readFileSync(out, 'utf8'));
      const { subject } = readFixtureJson();
      writeFileSync(out, JSON.stringify({ ...skeleton, subject, method: 'One lens walked one use case.' }));

      const output = await runAssessUsability(['validate', out]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: true, stage: 'assessed', counts: { findings: 0 } });
    });

    it('refuses a path at which a file or a directory exists, and leaves it unchanged', async () => {
      const dir = makeScratchDir('assess-usability-');
      const file = path.join(dir, 'report.json');
      writeFileSync(file, '{"kept": true}');
      const directory = path.join(dir, 'taken');
      mkdirSync(directory);

      const onFile = await runAssessUsability(['init', '--out', file]);
      const onDirectory = await runAssessUsability(['init', `--out=${directory}`]);

      expect(onFile.exitCode).toBe(1);
      expect(JSON.parse(onFile.stdout)).toMatchObject({ ok: false, error: 'file-exists' });
      expect(JSON.parse(onDirectory.stdout)).toMatchObject({ ok: false, error: 'file-exists' });
      expect(readFileSync(file, 'utf8')).toBe('{"kept": true}');
    });

    it.each([
      [['init']],
      [['init', 'report.json', '--out', 'x.json']],
      [['init', '--out', 'x.json', '--form', 'client']],
    ])('rejects %j', async (argv) => {
      const output = await runAssessUsability(argv);

      expect(output.exitCode).toBe(1);
      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'invalid-args' });
    });
  });

  describe('validate', () => {
    it('prints the latest stage and the counts of a valid file', async () => {
      const output = await runAssessUsability(['validate', FIXTURE]);

      expect(output.exitCode).toBe(0);
      expect(JSON.parse(output.stdout)).toMatchObject({
        ok: true,
        command: 'validate',
        stage: 'developed',
        counts: { findings: 19, useCases: 22, ideas: 19 },
      });
    });

    it('names every failing field of an invalid file', async () => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, { ...readFixtureJson(), method: '', unknowns: [1] });

      const output = await runAssessUsability(['validate', file]);

      expect(output.exitCode).toBe(1);
      expect(JSON.parse(output.stdout)).toMatchObject({
        ok: false,
        error: 'invalid-report',
        errors: [{ path: 'unknowns[0]' }, { path: 'method' }],
      });
    });

    it('reports a file that is missing or is not JSON', async () => {
      const dir = makeScratchDir('assess-usability-');
      const broken = path.join(dir, 'broken.json');
      writeFileSync(broken, '{');

      const missing = await runAssessUsability(['validate', path.join(dir, 'absent.json')]);
      const invalid = await runAssessUsability(['validate', broken]);

      expect(JSON.parse(missing.stdout)).toMatchObject({ ok: false, error: 'unreadable-file' });
      expect(JSON.parse(invalid.stdout)).toMatchObject({ ok: false, error: 'invalid-json' });
    });
  });

  describe('render', () => {
    it('writes the page at the latest stage, identically on two runs', async () => {
      const dir = makeScratchDir('assess-usability-');
      const first = path.join(dir, 'one', 'page.html');
      const second = path.join(dir, 'two.html');

      const output = await runAssessUsability(['render', FIXTURE, '--out', first]);
      await runAssessUsability(['render', FIXTURE, '--out', second]);

      expect(output.exitCode).toBe(0);
      expect(JSON.parse(output.stdout)).toMatchObject({
        ok: true,
        command: 'render',
        out: first,
        form: 'detailed',
        stage: 'developed',
        bytes: Buffer.byteLength(readFileSync(first, 'utf8')),
      });
      expect(readFileSync(first, 'utf8')).toBe(readFileSync(second, 'utf8'));
    });

    it('writes the page at the requested stage', async () => {
      const dir = makeScratchDir('assess-usability-');
      const out = path.join(dir, 'page.html');

      await runAssessUsability(['render', FIXTURE, '--out', out, '--stage', 'assessed']);

      expect(readFileSync(out, 'utf8')).toContain('Proposed groupings');
    });

    it('writes the client report with --form client', async () => {
      const dir = makeScratchDir('assess-usability-');
      const out = path.join(dir, 'client.html');

      const output = await runAssessUsability(['render', FIXTURE, '--out', out, '--form', 'client']);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: true, form: 'client', stage: 'developed' });
      expect(readFileSync(out, 'utf8')).toContain('What was found, and what changed');
      expect(readFileSync(out, 'utf8')).not.toContain('Copy report as JSON');
    });

    it('writes the drawer script with --form drawer, the same twice', async () => {
      const dir = makeScratchDir('assess-usability-');
      const first = path.join(dir, 'drawer.js');
      const second = path.join(dir, 'again.js');

      const output = await runAssessUsability(['render', FIXTURE, '--out', first, '--form', 'drawer']);
      await runAssessUsability(['render', FIXTURE, '--out', second, '--form', 'drawer']);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: true, form: 'drawer', stage: 'developed' });
      expect(readFileSync(first, 'utf8')).toContain("customElements.define('usability-drawer'");
      expect(readFileSync(first, 'utf8')).toBe(readFileSync(second, 'utf8'));
    });

    it('names every form when the form is unknown', async () => {
      const output = await runAssessUsability(['render', FIXTURE, '--out', 'unused.html', '--form', 'pdf']);

      expect(JSON.parse(output.stdout)).toMatchObject({
        error: 'unknown-form',
        message: '--form "pdf" is not one of detailed, client, drawer',
      });
    });

    it.each([
      ['an invalid file', { method: '' }, [], 'invalid-report'],
      ['an unknown form', {}, ['--form', 'pdf'], 'unknown-form'],
      [
        'an unknown form before an unreached stage',
        { records: [] },
        ['--form', 'pdf', '--stage', 'triaged'],
        'unknown-form',
      ],
      [
        'a stage that the records do not reach, in the client form',
        { records: [] },
        ['--form', 'client', '--stage', 'triaged'],
        'stage-not-reached',
      ],
      ['an unknown stage', {}, ['--stage', 'shipped'], 'unknown-stage'],
      ['a stage that the records do not reach', { records: [] }, ['--stage', 'triaged'], 'stage-not-reached'],
    ])('writes nothing for %s', async (_case, change, flags, error) => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, { ...readFixtureJson(), ...change });
      const out = path.join(dir, 'page.html');

      const output = await runAssessUsability(['render', file, '--out', out, ...flags]);

      expect(output.exitCode).toBe(1);
      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error });
      expect(existsSync(out)).toBe(false);
    });

    it('requires --out', async () => {
      const output = await runAssessUsability(['render', FIXTURE]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'invalid-args' });
    });

    it('inlines the drawer into a page with --page, then replaces it on a second run', async () => {
      const dir = makeScratchDir('assess-usability-');
      const page = path.join(dir, 'prototype.html');
      writeFileSync(page, PROTOTYPE_PAGE);
      const script = path.join(dir, 'drawer.js');
      await runAssessUsability(['render', FIXTURE, '--out', script, '--form', 'drawer']);

      const first = await runAssessUsability(['render', FIXTURE, '--form', 'drawer', '--page', page]);
      const inlined = readFileSync(page, 'utf8');
      const second = await runAssessUsability(['render', FIXTURE, '--form', 'drawer', '--page', page]);

      expect(JSON.parse(first.stdout)).toEqual({
        ok: true,
        command: 'render',
        out: page,
        form: 'drawer',
        stage: 'developed',
        bytes: Buffer.byteLength(inlined),
        replaced: false,
      });
      expect(inlined).toBe(
        PROTOTYPE_PAGE.replace(
          '</body>',
          () => `<script data-usability-drawer>${readFileSync(script, 'utf8')}</script></body>`,
        ),
      );
      expect(JSON.parse(second.stdout)).toMatchObject({ ok: true, replaced: true });
      expect(readFileSync(page, 'utf8')).toBe(inlined);
    });

    it.each([
      ['--page with --out', ['--form', 'drawer', '--out', 'drawer.js'], 'invalid-args'],
      ['--page with another form', ['--form', 'client'], 'invalid-args'],
      ['--page without a form', [], 'invalid-args'],
      ['--page on an invalid report', ['--form', 'drawer'], 'invalid-report', { method: '' }],
      ['a page without </body>', ['--form', 'drawer'], 'invalid-page', {}, '<p>fragment</p>'],
    ])('leaves the page unchanged for %s', async (_case, flags, error, change = {}, content = PROTOTYPE_PAGE) => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, { ...readFixtureJson(), ...change });
      const page = path.join(dir, 'prototype.html');
      writeFileSync(page, content);

      const output = await runAssessUsability(['render', file, '--page', page, ...flags]);

      expect(output.exitCode).toBe(1);
      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error });
      expect(readFileSync(page, 'utf8')).toBe(content);
    });

    it('fails with unreadable-file for a missing page', async () => {
      const dir = makeScratchDir('assess-usability-');
      const page = path.join(dir, 'missing.html');

      const output = await runAssessUsability(['render', FIXTURE, '--form', 'drawer', '--page', page]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'unreadable-file' });
      expect(existsSync(page)).toBe(false);
    });
  });

  describe('record', () => {
    const TRIAGE: ReportRecord[] = [
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'ticket', ticket: '#7' },
      { stage: 'triaged', type: 'solution', subject: 'G1', text: 'Label the button "Save".' },
      { stage: 'triaged', type: 'disposition', subject: 'F2', disposition: 'declined', note: 'Out of scope.' },
    ];

    it('appends the records after the existing ones and prints the counts at the new stage', async () => {
      const dir = makeScratchDir('assess-usability-');
      const existing: ReportRecord = { stage: 'triaged', type: 'disposition', subject: 'I1', disposition: 'deferred' };
      const file = writeReport(dir, buildReport({ findings: FINDINGS, records: [existing] }));

      const output = await runAssessUsability(['record', file, '--records', writeRecords(dir, TRIAGE)]);

      expect(output.exitCode).toBe(0);
      expect(JSON.parse(output.stdout)).toMatchObject({
        ok: true,
        command: 'record',
        appended: 3,
        skipped: 0,
        stage: 'triaged',
        counts: { byStatus: { planned: 1, declined: 1, open: 0 } },
      });
      expect(readRecords(file)).toEqual([existing, ...TRIAGE]);
    });

    it('skips records that the file already contains, in any key order, and leaves the file unchanged', async () => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, buildReport({ findings: FINDINGS }));
      const recordsFile = writeRecords(dir, TRIAGE);
      await runAssessUsability(['record', file, '--records', recordsFile]);
      const before = readFileSync(file, 'utf8');
      const reordered = TRIAGE.map((entry) => Object.fromEntries(Object.entries(entry).toReversed()));

      const output = await runAssessUsability([
        'record',
        file,
        '--records',
        writeRecords(dir, [...reordered, TRIAGE[0]]),
      ]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: true, appended: 0, skipped: 4 });
      expect(readFileSync(file, 'utf8')).toBe(before);
    });

    it('accepts an empty array', async () => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, buildReport({ findings: FINDINGS }));

      const output = await runAssessUsability(['record', file, '--records', writeRecords(dir, [])]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: true, appended: 0, skipped: 0, stage: 'assessed' });
    });

    it('writes nothing and names the failing record by its position in the records file', async () => {
      const dir = makeScratchDir('assess-usability-');
      const existing: ReportRecord = { stage: 'triaged', type: 'disposition', subject: 'I1', disposition: 'deferred' };
      const file = writeReport(dir, buildReport({ findings: FINDINGS, records: [existing] }));
      const before = readFileSync(file, 'utf8');
      const invalid = [
        existing,
        TRIAGE[0],
        { stage: 'triaged', type: 'disposition', subject: 'F1', disposition: 'declined' },
      ];

      const output = await runAssessUsability(['record', file, '--records', writeRecords(dir, invalid)]);

      expect(output.exitCode).toBe(1);
      const result: unknown = JSON.parse(output.stdout);
      expect(result).toMatchObject({ ok: false, error: 'invalid-report' });
      expect(readErrorPaths(result)).toEqual(['--records[2].subject']);
      expect(readFileSync(file, 'utf8')).toBe(before);
      expect(existsSync(`${file}.tmp-${process.pid}`)).toBe(false);
    });

    it('rejects a records file that is not an array', async () => {
      const dir = makeScratchDir('assess-usability-');
      const file = writeReport(dir, buildReport({ findings: FINDINGS }));

      const output = await runAssessUsability(['record', file, '--records', writeRecords(dir, TRIAGE[0])]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'invalid-records' });
    });

    it.each([
      ['without --records', []],
      ['with another flag', ['--records', 'records.json', '--out', 'page.html']],
    ])('rejects a call %s', async (_label, flags) => {
      const output = await runAssessUsability(['record', FIXTURE, ...flags]);

      expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'invalid-args' });
    });
  });

  it.each([[['--help']], [['-h']], [['validate', '--help']], [['render', '-h']]])(
    'prints the usage for %j',
    async (argv) => {
      const output = await runAssessUsability(argv);

      expect(output.exitCode).toBe(0);
      expect(output.stdout).toContain('The report file is one JSON object');
      for (const word of [
        'init --out <file>',
        'file-exists',
        'record <report.json> --records <file>',
        'validate <report.json>',
        'render <report.json> --out <file> [--stage <stage>] [--form <form>]',
        'Forms: detailed (the default)',
        'drawer, one\nscript',
        'optional client section',
      ]) {
        expect(output.stdout).toContain(word);
      }
      expect(output.stdout).toContain('Stages, in order: assessed, triaged, prototyped, developed.');
    },
  );

  it('rejects an unknown command', async () => {
    const output = await runAssessUsability(['publish', FIXTURE]);

    expect(output.exitCode).toBe(1);
    expect(JSON.parse(output.stdout)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Returns the path of each entry of a failure result's `errors`. */
function readErrorPaths(result: unknown): string[] {
  if (typeof result !== 'object' || result === null || !('errors' in result) || !Array.isArray(result.errors)) {
    throw new TypeError('the result does not contain any errors');
  }
  return result.errors.map((entry: unknown) =>
    typeof entry === 'object' && entry !== null && 'path' in entry ? String(entry.path) : '',
  );
}

/** Reads the records of the report file at a path. */
function readRecords(file: string): unknown {
  const report: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return typeof report === 'object' && report !== null && 'records' in report ? report.records : undefined;
}

/** Writes a records value to `records.json` in `dir` and returns its path. */
function writeRecords(dir: string, records: unknown): string {
  const file = path.join(dir, 'records.json');
  writeFileSync(file, JSON.stringify(records));
  return file;
}

/** Writes a report object to `report.json` in `dir` and returns its path. */
function writeReport(dir: string, report: unknown): string {
  const file = path.join(dir, 'report.json');
  writeFileSync(file, JSON.stringify(report));
  return file;
}

// endregion | Helpers
