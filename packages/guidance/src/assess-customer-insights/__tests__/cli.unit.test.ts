import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { getSourceFormat, parseInputsMarkdown, writeJsonFile } from '../run-files.ts';
import { buildFinding } from '../test-utils/run-fixture.ts';

const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');

describe(runCli, () => {
  it('creates a run that records the brief version, and stamps its stages', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };

    expect(runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context)).toMatchObject({
      ok: true,
      briefVersion: 1,
    });
    expect(runCli(['clock', '--run-dir', 'run', '--stage', '0', '--event', 'start'], context)).toEqual({
      ok: true,
      stage: '0',
      event: 'start',
      time: NOW.toISOString(),
    });
    expect(runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context)).toMatchObject({
      ok: false,
      error: 'run-exists',
    });
  });

  it('refuses to end a stage that has not started', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };
    runCli(['init-run', '--run-dir', 'run', '--brief', BRIEF], context);

    expect(runCli(['clock', '--run-dir', 'run', '--stage', '3', '--event', 'end'], context)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('locates the newest run under the ticket directory and reports whether it is finished', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const context = { root, now: () => NOW };
    for (const id of ['20261201-000000Z_a', '20261210-000000Z_b']) {
      runCli(['init-run', '--run-dir', `ticket/customer-insights/${id}`, '--brief', BRIEF], context);
    }

    expect(runCli(['locate-run', '--ticket-dir', 'ticket'], context)).toEqual({
      ok: true,
      found: true,
      runDir: path.join(root, 'ticket/customer-insights/20261210-000000Z_b'),
      finished: false,
    });
    expect(runCli(['locate-run', '--ticket-dir', 'elsewhere'], context)).toMatchObject({ ok: true, found: false });
  });

  it.each([
    ['accepts', { currency: 'USD', of: 'customers' }, true],
    ['refuses', { currency: 'USD' }, false],
  ])('%s an amount metric by whether it names whose money it is', (_label, unit, ok) => {
    const root = makeScratchDir('customer-insights-cli-');
    const finding = buildFinding();
    writeJsonFile(path.join(root, 'lens.json'), {
      lens: 'Monetization and pricing',
      findings: [{ ...finding, metric: { ...finding.metric, counts: 'amount', ...unit } }],
    });

    expect(
      runCli(['validate', '--kind', 'lens-findings', '--file', 'lens.json'], { root, now: () => NOW }),
    ).toMatchObject({ ok });
  });

  it('refuses a finding metric that does not state whether it counts customers or users', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const finding = buildFinding();
    writeJsonFile(path.join(root, 'lens.json'), {
      lens: 'Retention and churn',
      findings: [{ ...finding, metric: { ...finding.metric, counts: 'seats' } }],
    });

    expect(
      runCli(['validate', '--kind', 'lens-findings', '--file', 'lens.json'], { root, now: () => NOW }),
    ).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('refuses inputs whose open question names a source that the inputs do not list', () => {
    const root = makeScratchDir('customer-insights-cli-');
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'inputs.md'), buildInputs('support'));

    const result = runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('names the source "support"');
  });

  it('refuses inputs whose open question names a file source', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('app-dump').replace(
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }]',
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }, { id: app-dump, kind: file, domain: application, name: App dump, access: ~/app.pgsql }]',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('only a relay source answers a question');
  });

  it('accepts inputs whose every item names its source', () => {
    const root = makeScratchDir('customer-insights-cli-');
    writeFileSync(path.join(root, 'inputs.md'), buildInputs('billing'));

    expect(runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW })).toMatchObject({
      ok: true,
    });
  });

  it('reads a file source without a format as other', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing').replace(
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }]',
      'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }, { id: app-dump, kind: file, domain: application, name: App dump, access: ~/app.pgsql }]',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    expect(runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW })).toMatchObject({
      ok: true,
    });
    const fileSource = parseInputsMarkdown(text, 'inputs.md').sources.find((source) => source.id === 'app-dump');
    expect(fileSource === undefined ? undefined : getSourceFormat(fileSource)).toBe('other');
  });

  it('refuses a format on a relay source', () => {
    const root = makeScratchDir('customer-insights-cli-');
    const text = buildInputs('billing').replace(
      'access: The developer asks it in chat }',
      'access: Chat, format: other }',
    );
    writeFileSync(path.join(root, 'inputs.md'), text);

    const result = runCli(['validate', '--kind', 'inputs', '--file', 'inputs.md'], { root, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result['message']).toContain('sources.0.format: only a file source has a format');
  });

  it('prints the JSON schema of a file kind', () => {
    const result = runCli(['schema', '--kind', 'answers'], { root: '/', now: () => NOW });

    expect(result).toMatchObject({ ok: true, kind: 'answers', schema: { type: 'object' } });
  });

  it('names the commands when the command is unknown', () => {
    const result = runCli(['frobnicate'], { root: '/', now: () => NOW });

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(result['message']).toContain('check-answers');
  });
});

// region | Helpers

/** Returns an `inputs.md` text whose metric definitions are an open question to `openQuestionSource`. */
function buildInputs(openQuestionSource: string): string {
  return [
    '```yaml',
    'ticket: "#1"',
    'lenses: [lenses/segments.md]',
    'sampleThreshold: 30',
    'sources: [{ id: billing, kind: relay, domain: billing, name: Billing agent, access: The developer asks it in chat }]',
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

// endregion | Helpers
