import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import type { ReportNotes } from '../report-input-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildCoveringThemes, buildDocumentFacts } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { report, ruleRun } from '../test-utils/report-fixtures.ts';

const CONTEXT = buildContext('/nowhere');

/** Notes whose prose names no count, ID, or process word, so that the check of a faithful render passes. */
const CLEAN_NOTES: Partial<ReportNotes> = {
  summary: { overallRisk: 'high', text: 'The review found flaws in account access.' },
  themes: buildCoveringThemes(['M01', 'M03']),
  document: buildDocumentFacts(),
};

describe('check-deliverable', () => {
  it('passes a faithful render, and writes the result and the text', () => {
    const runDir = renderedRun(CLEAN_NOTES);

    const result = checkDeliverable(runDir);

    expect(result).toMatchObject({
      ok: true,
      passed: true,
      problems: [],
      skipped: [],
      check: 'deliverable-review/check.json',
      text: 'deliverable-review/text.md',
    });
    const check: unknown = JSON.parse(readFileSync(path.join(runDir, 'deliverable-review/check.json'), 'utf8'));
    expect(check).toMatchObject({ passed: true, html: { file: 'deliverable.html', sha256: expect.any(String) } });
    const text = readFileSync(path.join(runDir, 'deliverable-review/text.md'), 'utf8');
    expect(text).toContain('## Executive summary');
    expect(text).toContain('The review found flaws in account access.');
    expect(text).not.toMatch(/<[a-z]/);
  });

  it('journals the check', () => {
    const runDir = renderedRun(CLEAN_NOTES);

    checkDeliverable(runDir);

    expect(readJournal(runDir).at(-1)).toMatchObject({
      type: 'deliverable-checked',
      data: { passed: true, counts: { problems: 0, skippedBlocks: 0 } },
    });
  });

  it('reports a rendered count, a theme severity, a summary row, and a card that disagree with the run', () => {
    const runDir = renderedRun(CLEAN_NOTES);
    const file = path.join(runDir, 'deliverable.html');
    const html = readFileSync(file, 'utf8');
    const tampered = html
      .replace(/(<td class="count">)(\d+)(<\/td><\/tr>)/, (_match, open: string, count: string, close: string) => {
        return `${open}${Number(count) + 1}${close}`;
      })
      .replace(/(<div class="theme">[\s\S]*?<span class="badge badge-)[a-z]+/, '$1low')
      .replace(/<tr><td>M01:/, '<tr><td>X01:')
      .replace(/<article class="card">\n<h4>M03:/, '<article class="card">\n<h4>Z03:');
    writeFileSync(file, tampered);

    const result = checkDeliverable(runDir);

    expect(result).toMatchObject({ ok: true, passed: false });
    expect(kindsOf(result)).toEqual(['severity-count', 'theme-severity', 'summary-row', 'card']);
  });

  it('reports a block that the template places and the HTML lacks as unreadable', () => {
    const runDir = renderedRun(CLEAN_NOTES);
    const file = path.join(runDir, 'deliverable.html');
    writeFileSync(file, readFileSync(file, 'utf8').replace('<section id="themes">', '<section id="moved">'));

    expect(checkDeliverable(runDir)).toMatchObject({
      passed: false,
      problems: [{ kind: 'unreadable', where: 'themes' }],
    });
  });

  it('skips a block that the template does not place', () => {
    const runDir = ruleRun(28, CLEAN_NOTES);
    const template = path.join(runDir, 'report-template.md');
    const library = readFileSync(resolveReportTemplate('default'), 'utf8');
    writeFileSync(template, library.replace('## Themes\n\n<!-- report:themes -->\n', ''));
    expectOk(report(runDir, { template }));

    expect(checkDeliverable(runDir)).toMatchObject({ passed: true, skipped: ['themes'] });
  });

  it('reports a count, an unknown finding, an internal ID, and a process word in the prose, by field', () => {
    const runDir = renderedRun({
      ...CLEAN_NOTES,
      summary: { overallRisk: 'high', text: 'The review found seven critical findings, one of them M09.' },
      recommendations: { first: ['Fix M01 as row O01 of the queue states.'], furtherWork: [] },
    });

    const result = checkDeliverable(runDir);

    expect(result).toMatchObject({
      passed: false,
      problems: [
        { kind: 'count', where: 'summary.text', found: 'seven critical findings' },
        { kind: 'unknown-finding', where: 'summary.text', found: 'M09' },
        { kind: 'internal-id', where: 'recommendations.first[0]', found: 'O01' },
        { kind: 'process-word', where: 'recommendations.first[0]', found: 'queue' },
      ],
    });
  });

  it('accepts a count that agrees with the findings and a number that counts something else', () => {
    const runDir = renderedRun({
      ...CLEAN_NOTES,
      summary: {
        overallRisk: 'high',
        text: 'The review found 2 findings in 3 services; one of the findings needs a fix.',
      },
    });

    expect(checkDeliverable(runDir)).toMatchObject({ passed: true });
  });

  it('reports a lead row and a hyphenated lens slug as internal IDs, and not a slug that is a word', () => {
    const runDir = renderedRun({
      ...CLEAN_NOTES,
      recommendations: { first: ['Revisit semgrep-01 under owasp-top-10 with supplementary tests.'], furtherWork: [] },
    });

    expect(checkDeliverable(runDir)).toMatchObject({
      problems: [
        { kind: 'internal-id', found: 'semgrep-01' },
        { kind: 'internal-id', found: 'owasp-top-10' },
      ],
    });
  });

  it('reports the plural of a process word', () => {
    const runDir = renderedRun({
      ...CLEAN_NOTES,
      recommendations: { first: ['The refuters checked both run directories.'], furtherWork: [] },
    });

    expect(checkDeliverable(runDir)).toMatchObject({
      problems: [
        { kind: 'process-word', found: 'refuters' },
        { kind: 'process-word', found: 'run directories' },
      ],
    });
  });

  it('lists each engagement term that the notes cite', () => {
    const runDir = renderedRun({
      ...CLEAN_NOTES,
      limitations: {
        tools: [],
        other: [
          {
            subject: 'Dynamic testing',
            reason: 'The agreement allows source review alone.',
            term: 'Statement of work, section 4',
            area: 'Every service',
            findings: [],
            answeredBy: 'The client',
          },
        ],
      },
    });

    expect(checkDeliverable(runDir)).toMatchObject({
      citations: [{ where: 'limitations.other[0].term', term: 'Statement of work, section 4' }],
    });
  });

  it('refuses a run without a deliverable', () => {
    const runDir = renderedRun(CLEAN_NOTES);
    rmSync(path.join(runDir, 'deliverable.html'));

    expect(checkDeliverable(runDir)).toMatchObject({ ok: false, error: 'missing-deliverable' });
  });
});

// region | Helpers

/** Runs `check-deliverable` on the run. */
function checkDeliverable(runDir: string): ReturnType<typeof runCli> {
  return runCli(['check-deliverable', '--run-dir', runDir, '--brief', BRIEF_FILE], CONTEXT);
}

/** Throws unless the result is a success. */
function expectOk(result: ReturnType<typeof runCli>): void {
  if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
}

/** Returns the kind of each problem of a check's result. */
function kindsOf(result: ReturnType<typeof runCli>): unknown[] {
  const problems = result['problems'];
  return Array.isArray(problems) ? problems.map((problem: { kind?: unknown }) => problem.kind) : [];
}

/** Builds a run under brief 28 with the notes given, and renders its report and deliverable. */
function renderedRun(notes: Partial<ReportNotes>): string {
  const runDir = ruleRun(28, notes);
  expectOk(report(runDir));
  return runDir;
}

// endregion | Helpers
