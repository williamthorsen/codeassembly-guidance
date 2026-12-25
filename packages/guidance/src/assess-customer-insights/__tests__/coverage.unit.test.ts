import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkPlan, writeCoverage } from '../coverage.ts';
import { readJsonFile } from '../run-files.ts';
import { CoverageSchema } from '../schemas.ts';
import {
  buildInputsData,
  buildQuestion,
  makeRunDir,
  PENDING_ITEM,
  SETTLED_CONTEXT,
  writeInputs,
  writeInputsData,
  writeRound,
} from '../test-utils/run-fixture.ts';

// The fixture's run reads the retention-and-churn lens, whose entries name these domains: RC01 application and
// billing, RC02 billing, and RC03 application, billing, and support.
const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');
const APP_DUMP =
  '{ id: app-dump, kind: file, domain: application, name: App database dump, access: ~/dumps/app.pgsql, format: postgres-plain }';
const APP_EXPORT = '{ id: app-export, kind: file, domain: application, name: App export, access: ~/dumps/app.xlsx }';
const APP_RELAY = '{ id: app, kind: relay, domain: application, name: App database, access: The developer queries it }';

describe(writeCoverage, () => {
  it('routes each entry to the sources whose domain it names, by kind and by whether the helper reads the format', () => {
    const runDir = makeRunDir();
    writeInputs(runDir, [APP_DUMP, APP_EXPORT]);

    writeCoverage({ runDir, briefPath: BRIEF });

    const { entries } = readJsonFile(path.join(runDir, 'coverage.json'), CoverageSchema, 'missing-coverage');
    expect(entries.map(({ id, relay, file, setAside }) => ({ id, relay, file, setAside }))).toEqual([
      { id: 'RC01', relay: ['billing'], file: ['app-dump'], setAside: ['app-export'] },
      { id: 'RC02', relay: ['billing'], file: [], setAside: [] },
      { id: 'RC03', relay: ['billing'], file: ['app-dump'], setAside: ['app-export'] },
    ]);
  });

  it('routes the entries of inputs that contain a pending context item', () => {
    const runDir = makeRunDir();
    writeInputsData(runDir, buildInputsData({ context: { ...SETTLED_CONTEXT, window: PENDING_ITEM } }));

    expect(writeCoverage({ runDir, briefPath: BRIEF })).toMatchObject({ entries: 3, covered: 3 });
  });

  it.each(['postgres-plain', 'postgres-archive'])('covers an application entry from a %s file source', (format) => {
    const runDir = makeRunDir();
    writeLenses(runDir, [APP_DUMP.replace('postgres-plain', () => format)]);

    expect(writeCoverage({ runDir, briefPath: BRIEF })).toMatchObject({
      entries: 6,
      covered: 6,
      setAside: 0,
      uncovered: 0,
    });
    expect(readFileSync(path.join(runDir, 'coverage.md'), 'utf8')).toContain(
      '| FA01 | Feature adoption: Use per feature area | application | none | app-dump | none |',
    );
  });

  it('counts the entries that only a set-aside source could answer, and those without a source', () => {
    const runDir = makeRunDir();
    writeLenses(runDir, []);
    expect(writeCoverage({ runDir, briefPath: BRIEF })).toMatchObject({
      entries: 6,
      covered: 1,
      setAside: 0,
      uncovered: 5,
    });
    expect(readFileSync(path.join(runDir, 'coverage.md'), 'utf8')).toContain(
      '- FA01 (Use per feature area): the run does not have a source in the domain application',
    );

    writeLenses(runDir, [APP_EXPORT]);
    expect(writeCoverage({ runDir, briefPath: BRIEF })).toMatchObject({
      entries: 6,
      covered: 1,
      setAside: 5,
      uncovered: 0,
    });
    expect(readFileSync(path.join(runDir, 'coverage.md'), 'utf8')).toContain(
      '- FA01 (Use per feature area): only app-export could answer it, and the helper cannot read its format',
    );
  });
});

describe(checkPlan, () => {
  it('accepts a question whose entry the routing sends to the source', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });

    expect(checkPlan({ runDir, source: 'billing', round: 1 })).toEqual({
      misrouted: [],
      unresolved: [],
      unreconciled: [],
      newQuestions: [],
      asksSource: false,
    });
  });

  it('reports as new each question of a later round that names an entry and does not follow a flag', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });
    const questions = [
      buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'window-unstated' }),
      buildQuestion({ id: 'RC-2-02', entry: null }),
      buildQuestion({ id: 'RC-2-03' }),
    ];
    writeRound({ runDir, round: 2, questions, answers: [] });

    expect(checkPlan({ runDir, source: 'billing', round: 2 }).newQuestions).toEqual([
      { question: 'RC-2-03', entry: 'RC01' },
    ]);
  });

  it('reports a question about an entry outside the domain of its source', () => {
    const runDir = makeRunDir();
    writeInputs(runDir, [APP_RELAY]);
    writeCoverage({ runDir, briefPath: BRIEF });
    const question = buildQuestion({ id: 'RC-1-02', entry: 'RC02' });
    writeRound({ runDir, source: 'app', questions: [question], answers: [] });

    expect(checkPlan({ runDir, source: 'app', round: 1 }).misrouted).toEqual([
      { question: 'RC-1-02', entry: 'RC02', reason: "the entry's domains (billing) do not include the domain of app" },
    ]);
  });

  it('reports a question about an entry that the lenses of the run do not contain', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    writeRound({ runDir, questions: [buildQuestion({ id: 'FA-1-01', entry: 'FA01' })], answers: [] });

    expect(checkPlan({ runDir, source: 'billing', round: 1 }).misrouted).toEqual([
      { question: 'FA-1-01', entry: 'FA01', reason: "the run's lenses do not contain the entry" },
    ]);
  });

  it('reports a totals follow-up whose figures no relation of its plan references', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });
    const total = buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'totals-do-not-reconcile' });
    const part = buildQuestion({
      id: 'RC-2-02',
      follows: 'RC-1-01',
      addresses: 'totals-do-not-reconcile',
      expected: [{ name: 'monthly', counts: 'customers' }],
    });
    const reconcile = [{ id: 'paying-by-plan', total: 'RC-1-01.paying', parts: ['RC-2-02.monthly'], tolerance: 0 }];
    writeRound({ runDir, round: 2, questions: [total, part], answers: [], reconcile });

    expect(checkPlan({ runDir, source: 'billing', round: 2 }).unreconciled).toEqual(['RC-2-01']);
  });

  it('recognizes the question that asks the source what it records', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    const question = buildQuestion({ id: 'SRC-1-01', lens: 'Source', entry: null, expected: [] });
    writeRound({ runDir, questions: [question], answers: [] });

    expect(checkPlan({ runDir, source: 'billing', round: 1 })).toMatchObject({ misrouted: [], asksSource: true });
  });

  it('reports a relation reference that does not name an expected figure of this round or an earlier one', () => {
    const runDir = makeRunDir();
    writeCoverage({ runDir, briefPath: BRIEF });
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });
    const monthly = buildQuestion({ id: 'RC-2-01', expected: [{ name: 'monthly', counts: 'customers' }] });
    const reconcile = [
      { id: 'paying-by-plan', total: 'RC-1-01.paying', parts: ['RC-2-01.monthly', 'RC-2-01.anual'], tolerance: 0 },
    ];
    writeRound({ runDir, round: 2, questions: [monthly], answers: [], reconcile });

    expect(checkPlan({ runDir, source: 'billing', round: 2 }).unresolved).toEqual([
      { relation: 'paying-by-plan', reference: 'RC-2-01.anual' },
    ]);
  });
});

// region | Helpers

/** Writes the fixture's inputs with the acquisition and feature-adoption lenses, of which billing answers one entry. */
function writeLenses(runDir: string, extraSources: readonly string[]): void {
  writeInputs(runDir, extraSources);
  const file = path.join(runDir, 'inputs.md');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'lenses/retention-and-churn.md',
      'lenses/acquisition-and-activation.md, lenses/feature-adoption.md',
    ),
  );
}

// endregion | Helpers
