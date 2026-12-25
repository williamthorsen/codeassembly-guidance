import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import type { ReportNotes } from '../report-notes-schemas.ts';
import { getSourceFormat, parseInputsMarkdown, readBriefVersion, readRunRecord, writeJsonFile } from '../run-files.ts';
import { buildReportNotes } from '../test-utils/report-notes.ts';
import {
  buildAnswer,
  buildFinding,
  buildInputsData,
  buildQuestion,
  makeRunDir,
  PENDING_ITEM,
  RELAY_SOURCE,
  SETTLED_CONTEXT,
  writeInputs,
  writeInputsData,
  writeRound,
} from '../test-utils/run-fixture.ts';

const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');
const APP_DUMP_SOURCE =
  '{ id: app-dump, kind: file, domain: application, name: App dump, access: ~/app.pgsql, format: postgres-plain }';
const COUPON_MARKER =
  '{ id: test-coupon, source: app-dump, field: { table: public.accounts, column: subscription }, match: contains, values: [TESTCOUPON] }';
const DUMP_SOURCE = `{ id: app-dump, kind: file, domain: application, name: App dump, access: "${path.join(import.meta.dirname, 'fixtures/app-dump.sql')}", format: postgres-plain }`;

/** Report notes that `validate` refuses, each as a label and a change to complete notes. */
const MALFORMED_REPORT_NOTES: Array<[string, (notes: ReportNotes) => unknown]> = [
  ['no research question', (notes) => ({ ...notes, researchQuestions: [] })],
  [
    'an addressee outside the two values',
    (notes) => ({ ...notes, openQuestions: [{ question: 'Who?', addressee: 'client', findings: [] }] }),
  ],
  ['a recommendation given as a string', (notes) => ({ ...notes, recommendations: ['Ask for more data.'] })],
  [
    'a finding ID repeated in one list',
    (notes) => ({ ...notes, terms: [{ term: 'churn', definition: 'Leaving.', findings: ['RC-F01', 'RC-F01'] }] }),
  ],
  [
    'two caveat entries for one finding',
    (notes) => ({
      ...notes,
      caveats: [
        { finding: 'RC-F01', caveat: null },
        { finding: 'RC-F01', caveat: 'Again.' },
      ],
    }),
  ],
  ['a lens entry ID in place of a finding ID', (notes) => ({ ...notes, caveats: [{ finding: 'RC01', caveat: null }] })],
];

describe(runCli, () => {
  it('creates a run that records the brief version, and stamps its stages', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };

    expect(await runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context)).toMatchObject({
      ok: true,
      briefVersion: readBriefVersion(BRIEF),
    });
    expect(await runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'start'], context)).toEqual({
      ok: true,
      stage: '0',
      event: 'start',
      time: NOW.toISOString(),
    });
    expect(await runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context)).toMatchObject({
      ok: false,
      error: 'run-exists',
    });
  });

  it('reopens a finished stage when it starts again, so that a resumed run continues at it', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };
    await runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context);
    for (const event of ['start', 'end', 'start']) {
      await runCli(['clock', '--run-dir', 'run', '--stage', '2', '--event', event], context);
    }

    expect(readRunRecord(path.join(root, 'run')).stages).toEqual({ '2': { start: NOW.toISOString() } });
  });

  it('refuses to end stage 0 while an item is pending or a relay source lacks its limit, naming each', async () => {
    const { context, runDir } = await startStageZero();
    const { messageLimit: _messageLimit, ...withoutLimit } = RELAY_SOURCE;
    writeInputsData(
      runDir,
      buildInputsData({ sources: [withoutLimit], context: { ...SETTLED_CONTEXT, window: PENDING_ITEM } }),
    );

    const result = await runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'end'], context);

    expect(result).toMatchObject({ ok: false, error: 'pending-inputs' });
    expect(result['message']).toContain('the context item window');
    expect(result['message']).toContain('the message limit of the relay source "billing"');
  });

  it('ends stage 0 once every item is settled and every relay source states its limit', async () => {
    const { context, runDir } = await startStageZero();
    writeInputsData(runDir, buildInputsData());

    expect(await runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'end'], context)).toMatchObject({
      ok: true,
      event: 'end',
    });
  });

  it('refuses to end stage 0 of a run without inputs', async () => {
    const { context } = await startStageZero();

    expect(await runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'end'], context)).toMatchObject({
      ok: false,
      error: 'missing-inputs',
    });
  });

  it('ends a later stage without reading the inputs', async () => {
    const { context } = await startStageZero();
    await runCli(['clock', '--run-dir', 'run', '--stage', '1', '--event', 'start'], context);

    expect(await runCli(['clock', '--run-dir', 'run', '--stage', '1', '--event', 'end'], context)).toMatchObject({
      ok: true,
    });
  });

  it('reports the pending items and the relay sources without a limit of valid inputs', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const { messageLimit: _messageLimit, ...withoutLimit } = RELAY_SOURCE;
    writeInputsData(
      root,
      buildInputsData({ sources: [withoutLimit], context: { ...SETTLED_CONTEXT, window: PENDING_ITEM } }),
    );

    expect(
      await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW }),
    ).toMatchObject({ ok: true, pending: { items: ['window'], messageLimits: ['billing'] } });
  });

  it('refuses to end a stage that has not started', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };
    await runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context);

    expect(await runCli(['clock', '--run-dir', 'run', '--stage', '3', '--event', 'end'], context)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('locates the newest run under the ticket directory and reports whether it is finished', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };
    for (const id of ['20261201-000000Z_a', '20261210-000000Z_b']) {
      await runCli(['init-run', '--run-dir', `ticket/customer-insights/${id}`, '--brief', BRIEF], context);
    }

    expect(await runCli(['locate-run', '--ticket-dir', 'ticket'], context)).toEqual({
      ok: true,
      found: true,
      runDir: path.join(root, 'ticket/customer-insights/20261210-000000Z_b'),
      finished: false,
    });
    expect(await runCli(['locate-run', '--ticket-dir', 'elsewhere'], context)).toMatchObject({
      ok: true,
      found: false,
    });
  });

  it.each([
    ['accepts', { currency: 'USD', of: 'customers' }, true],
    ['refuses', { currency: 'USD' }, false],
  ])('%s an amount metric by whether it names whose money it is', async (_label, unit, ok) => {
    const root = makeScratchDir('customer-insights-cli-');
    const finding = buildFinding();
    writeJsonFile(path.join(root, 'lens.json'), {
      lens: 'Monetization and pricing',
      findings: [{ ...finding, metric: { ...finding.metric, counts: 'amount', ...unit } }],
    });

    expect(
      await runCli(['validate', '--kind', 'lens-findings', '--file', 'lens.json'], { root, now: () => NOW }),
    ).toMatchObject({ ok });
  });

  it('refuses a finding metric that does not state whether it counts customers or users', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const finding = buildFinding();
    writeJsonFile(path.join(root, 'lens.json'), {
      lens: 'Retention and churn',
      findings: [{ ...finding, metric: { ...finding.metric, counts: 'seats' } }],
    });

    expect(
      await runCli(['validate', '--kind', 'lens-findings', '--file', 'lens.json'], { root, now: () => NOW }),
    ).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('refuses inputs whose open question names a source that the inputs do not list', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'inputs.md'), buildInputs('support'));

    const result = await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('names the source "support"');
  });

  it('refuses inputs whose open question names a file source', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('app-dump').replace(
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }]',
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }, { id: app-dump, kind: file, domain: application, name: App dump, access: ~/app.pgsql }]',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('only a relay source answers a question');
  });

  it('accepts inputs whose every item names its source', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    writeFileSync(path.join(root, 'inputs.md'), buildInputs('billing'));

    expect(
      await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW }),
    ).toMatchObject({
      ok: true,
    });
  });

  it('reads feature areas, each with its tables defaulting to none', () => {
    const text = buildInputs('billing').replace(
      '\n```\n',
      '\nfeatureAreas: [{ id: messaging, name: Messaging, tables: [public.messages] }, { id: export, name: Export }]\n```\n',
    );

    expect(parseInputsMarkdown(text, 'inputs.md').featureAreas).toEqual([
      { id: 'messaging', name: 'Messaging', tables: ['public.messages'] },
      { id: 'export', name: 'Export', tables: [] },
    ]);
  });

  it('refuses two feature areas that share an ID', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing').replace(
      '\n```\n',
      '\nfeatureAreas: [{ id: messaging, name: Messaging }, { id: messaging, name: Chat }]\n```\n',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('featureAreas: two feature areas share an ID');
  });

  it('reads inputs without test-account markers as an empty list', () => {
    expect(parseInputsMarkdown(buildInputs('billing'), 'inputs.md').testAccounts).toEqual([]);
  });

  it('reads a test-account marker on a file source', () => {
    const text = buildInputs('billing', [APP_DUMP_SOURCE]).replace(
      '\n```\n',
      () => `\ntestAccounts: [${COUPON_MARKER}]\n\`\`\`\n`,
    );

    expect(parseInputsMarkdown(text, 'inputs.md').testAccounts).toEqual([
      {
        id: 'test-coupon',
        source: 'app-dump',
        field: { table: 'public.accounts', column: 'subscription' },
        match: 'contains',
        values: ['TESTCOUPON'],
      },
    ]);
  });

  it.each([
    ['two markers that share an ID', `${COUPON_MARKER}, ${COUPON_MARKER}`, 'two test-account markers share an ID'],
    ['a marker without values', COUPON_MARKER.replace('[TESTCOUPON]', '[]'), 'testAccounts.0.values'],
    ['a marker on a relay source', COUPON_MARKER.replace('app-dump', 'billing'), 'only a file source has fields'],
    ['a marker on an unlisted source', COUPON_MARKER.replace('app-dump', 'crm'), 'which sources does not list'],
  ])('refuses %s', async (_label, markers, message) => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing', [APP_DUMP_SOURCE]).replace(
      '\n```\n',
      () => `\ntestAccounts: [${markers}]\n\`\`\`\n`,
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain(message);
  });

  it('reads a file source without a format as other', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing').replace(
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }]',
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }, { id: app-dump, kind: file, domain: application, name: App dump, access: ~/app.pgsql }]',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    expect(
      await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW }),
    ).toMatchObject({
      ok: true,
    });
    const fileSource = parseInputsMarkdown(text, 'inputs.md').sources.find((source) => source.id === 'app-dump');
    expect(fileSource === undefined ? undefined : getSourceFormat(fileSource)).toBe('other');
  });

  it('refuses a format on a relay source', async () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing').replace(
      'access: The developer asks it in chat }',
      'access: Chat, format: other }',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = await runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('sources.0.format: only a file source has a format');
  });

  it('profiles a dump source and confirms its classification', async () => {
    const runDir = makeRunDir();
    writeInputs(runDir, [DUMP_SOURCE]);
    const context = { root: runDir, now: () => NOW };

    expect(await runCli(['profile', '--run-dir', runDir, '--source', 'app-dump'], context)).toEqual({
      ok: true,
      profilePath: path.join(runDir, 'file/app-dump/profile.json'),
      classificationPath: path.join(runDir, 'file/app-dump/classification.json'),
      classificationKept: false,
      tables: 6,
      fields: { readable: 18, 'presence-only': 3, protected: 6 },
      protectedFieldsIgnored: ['Emails and names'],
    });
    expect(
      await runCli(['confirm-classification', '--run-dir', runDir, '--source', 'app-dump', '--by', 'Dev'], context),
    ).toEqual({
      ok: true,
      path: path.join(runDir, 'file/app-dump/classification.json'),
      by: 'Dev',
      at: NOW.toISOString(),
    });
  });

  it.each([
    [['profile', '--source', 'billing'], 'not-file-source'],
    [['confirm-classification', '--source', 'app-dump'], 'invalid-args'],
    [['confirm-classification', '--source', 'app-dump', '--by', 'Dev'], 'missing-classification'],
    [['aggregate', '--source', 'billing'], 'not-file-source'],
    [['aggregate', '--source', 'app-dump'], 'missing-classification'],
    [['prepare-conversations', '--source', 'app-dump', '--from', '2026-01-01'], 'invalid-args'],
    [['prepare-conversations', '--source', 'billing', '--from', '2026-01-01', '--to', '2026-01-31'], 'not-file-source'],
  ])('reports %j as %s', async (args, error) => {
    const runDir = makeRunDir();
    writeInputs(runDir, [DUMP_SOURCE]);

    expect(await runCli([...args, '--run-dir', runDir], { root: runDir, now: () => NOW })).toMatchObject({
      ok: false,
      error,
    });
  });

  it('prints the JSON schema of a file kind', async () => {
    const result = await runCli(['schema', '--kind', 'answers'], { root: '/', now: () => NOW });

    expect(result).toMatchObject({ ok: true, kind: 'answers', schema: { type: 'object' } });
  });

  it('prints the schema of the preparation record', async () => {
    const result = await runCli(['schema', '--kind', 'preparation'], { root: '/', now: () => NOW });

    expect(result).toMatchObject({ ok: true, kind: 'preparation', schema: { type: 'object' } });
    expect(JSON.stringify(result)).toContain('stratified-by-month');
  });

  it('prints the client-text fields of the report notes', async () => {
    const result = await runCli(['schema', '--kind', 'report-notes'], { root: '/', now: () => NOW });

    const text = JSON.stringify(result);
    for (const field of ['researchQuestions', 'caveats', 'terms', 'studyLimitations', 'addressee', 'product-owner']) {
      expect(text).toContain(field);
    }
  });

  it('accepts complete report notes', async () => {
    expect(await validateReportNotes(buildReportNotes(['RC-F01', 'MP-F01']))).toMatchObject({ ok: true });
  });

  it.each(['researchQuestions', 'caveats', 'terms', 'studyLimitations', 'recommendations', 'openQuestions'])(
    'refuses report notes without %s',
    async (field) => {
      const notes = Object.fromEntries(Object.entries(buildReportNotes(['RC-F01'])).filter(([key]) => key !== field));

      expect(await validateReportNotes(notes)).toMatchObject({ ok: false, error: 'invalid-input' });
    },
  );

  it.each(MALFORMED_REPORT_NOTES)('refuses report notes with %s', async (_label, mutate) => {
    expect(await validateReportNotes(mutate(buildReportNotes(['RC-F01'])))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('lists the untestable entries, and merges them only when they are accepted', async () => {
    const runDir = makeRunDir();
    const context = { root: path.dirname(runDir), now: () => NOW };
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });
    const untested = [{ entry: 'RC02', missing: 'Paying accounts per plan.' }];
    writeJsonFile(path.join(runDir, 'lenses', 'retention-and-churn.json'), {
      lens: 'Retention and churn',
      findings: [buildFinding()],
      untested,
    });
    await runCli(['coverage', '--run-dir', 'run', '--brief', BRIEF], context);

    expect(await runCli(['check-lenses', '--run-dir', 'run'], context)).toEqual({
      ok: true,
      untestable: [{ lens: 'Retention and churn', ...untested[0] }],
      uncovered: 0,
    });
    expect(await runCli(['merge', '--run-dir', 'run'], context)).toMatchObject({
      ok: false,
      error: 'untestable-entries',
    });
    expect(await runCli(['merge', '--run-dir', 'run', '--accept-untestable'], context)).toMatchObject({
      ok: true,
      findings: 1,
    });
  });

  it('renders the plan of a round as messages', async () => {
    const runDir = makeRunDir();
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });

    const result = await runCli(['render-plan', '--run-dir', runDir, '--source', 'billing', '--round', '1'], {
      root: '/',
      now: () => NOW,
    });

    expect(result).toMatchObject({ ok: true, limit: 4000, messages: [{ number: 1, questions: ['RC-1-01'] }] });
  });

  it('names the commands when the command is unknown', async () => {
    const result = await runCli(['frobnicate'], { root: '/', now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(result['message']).toContain('check-answers');
    expect(result['message']).toContain('aggregate');
  });
});

// region | Helpers

/**
 * Returns an `inputs.md` text whose metric definitions are an open question to `openQuestionSource`, listing the relay
 * source `billing` and any extra sources.
 */
function buildInputs(openQuestionSource: string, extraSources: readonly string[] = []): string {
  const sources = [
    '{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }',
    ...extraSources,
  ];
  return [
    '```yaml',
    'ticket: "#1"',
    'lenses: [lenses/segments.md]',
    'sampleThreshold: 30',
    `sources: [${sources.join(', ')}]`,
    'context:',
    '  research-questions: { value: Which plans to keep, source: ticket }',
    '  business-model: { value: Per-seat team plans, source: developer }',
    '  window: { value: Calendar year 2026, source: ticket }',
    '  sources: { value: The billing agent, source: ticket }',
    '  terms-and-consent: { value: Aggregates only, source: developer }',
    '  protected-fields: { value: Emails, source: brief }',
    `  metric-definitions: { value: null, source: open-question, openQuestion: { source: ${openQuestionSource}, question: SG-1-01 } }`,
    '```',
    '',
  ].join('\n');
}

/** Creates a run in a scratch directory and starts its stage 0, returning the CLI context and the run directory. */
async function startStageZero(): Promise<{ context: { root: string; now: () => Date }; runDir: string }> {
  const root = makeScratchDir('customer-insights-cli-');
  const context = { root, now: () => NOW };
  await runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context);
  await runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'start'], context);
  return { context, runDir: path.join(root, 'run') };
}

/** Writes report notes to a scratch directory and validates them through the CLI. */
async function validateReportNotes(notes: unknown): Promise<Record<string, unknown>> {
  const root = makeScratchDir('customer-insights-cli-');
  writeJsonFile(path.join(root, 'report-notes.json'), notes);
  return runCli(['validate', '--kind', 'report-notes', '--file', 'report-notes.json'], { root, now: () => NOW });
}

// endregion | Helpers
