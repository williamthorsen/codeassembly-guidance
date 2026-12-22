import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import * as personalData from '../../assess-security/personal-data.ts';
import { runCli } from '../cli.ts';
import { ConversationLineSchema, PreparationSchema } from '../conversation-schemas.ts';
import { PART_LIMIT } from '../intercom-conversations.ts';
import {
  BOT,
  buildConversation,
  buildPart,
  CUSTOMER,
  type FixtureAuthor,
  STAFF,
  writeExport,
} from '../test-utils/intercom-fixture.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const SOURCE =
  '{ id: intercom, kind: file, domain: support, name: Intercom, access: export, format: intercom-conversations }';
const OTHER_CUSTOMER: FixtureAuthor = { type: 'lead', name: 'Ottoline Varga', email: 'ottoline@example.org' };

describe('prepare-conversations', () => {
  it('writes each conversation of every file shape once, in the conversation model, without notes or events', async () => {
    const { runDir, exportDir } = prepareRun();
    writeExport(exportDir, {
      'one.json': buildConversation({
        id: 'conv-alpha',
        createdAt: '2026-03-01T08:00:00Z',
        subject: 'Billing',
        parts: [
          buildPart('assignment', STAFF, '<p>On it, Marigold.</p>', '2026-03-01T08:05:00Z'),
          buildPart('note', STAFF, 'Internal: refund Marigold', '2026-03-01T08:06:00Z'),
          buildPart('close', STAFF, null, '2026-03-01T08:07:00Z'),
          buildPart('open', CUSTOMER, 'Still broken', '2026-03-02T08:00:00Z'),
        ],
      }),
      'batch/array.json': [
        buildConversation({ id: 'conv-beta', createdAt: '2026-03-05T08:00:00Z', updatedAt: '2026-03-05T08:00:00Z' }),
        buildConversation({ id: 'conv-gamma', createdAt: '2026-04-01T08:00:00Z', author: OTHER_CUSTOMER }),
      ],
      'batch/lines.jsonl': [
        buildConversation({
          id: 'conv-beta',
          createdAt: '2026-03-05T08:00:00Z',
          updatedAt: '2026-03-06T08:00:00Z',
          body: 'Updated copy',
        }),
        { type: 'test', message: 'export check' },
      ],
    });

    const result = await run(runDir);

    expect(result).toMatchObject({ ok: true, population: 3, selected: 3, method: 'whole', truncated: 0 });
    const lines = readLines(runDir);
    expect(lines.map((line) => [line.id, line.startedAt, line.subject])).toEqual([
      ['C0001', '2026-03-01T08:00:00.000Z', 'Billing'],
      ['C0002', '2026-03-05T08:00:00.000Z', null],
      ['C0003', '2026-04-01T08:00:00.000Z', null],
    ]);
    expect(lines[0]?.messages).toEqual([
      { role: 'customer', at: '2026-03-01T08:00:00.000Z', text: 'My invoice is wrong.' },
      { role: 'staff', at: '2026-03-01T08:05:00.000Z', text: 'On it, «name».' },
      { role: 'customer', at: '2026-03-02T08:00:00.000Z', text: 'Still broken' },
    ]);
    expect(lines[1]?.messages.map((message) => message.text)).toEqual(['Updated copy']);
    expect(readPreparation(runDir)).toMatchObject({
      skippedObjects: 1,
      repeatedConversations: 1,
      messages: { kept: { source: 3, assignment: 1, open: 1 }, leftOut: { note: 1, close: 1 }, unrecognisedAuthor: 0 },
    });
  });

  it('writes nothing of the export but redacted text, and no class matches a written line', async () => {
    const { runDir, exportDir } = prepareRun();
    writeExport(exportDir, {
      'a.json': buildConversation({
        id: 'conv-secret-41',
        subject: 'Marigold Quenby account',
        body: 'I am Marigold, call +1 (604) 555-0147 or write marigold@example.org',
        parts: [
          buildPart('comment', STAFF, 'Torvald here, from 81.2.69.160', '2026-03-10T10:00:00Z'),
          buildPart('comment', BOT, 'Helpbot asks: card 4111 1111 1111 1111?', '2026-03-10T10:01:00Z'),
        ],
      }),
    });

    const result = await run(runDir);

    const conversations = readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8');
    const preparation = readFileSync(path.join(runDir, 'file/intercom/preparation.json'), 'utf8');
    for (const written of [JSON.stringify(result), conversations, preparation]) {
      for (const value of [
        'Marigold',
        'Quenby',
        'Torvald',
        'marigold@',
        '555-0147',
        '81.2.69.160',
        '4111',
        'conv-secret-41',
      ]) {
        expect(written).not.toContain(value);
      }
    }
    for (const line of conversations.split('\n')) {
      expect(personalData.findClasses(line, personalData.PERSONAL_DATA_CLASSES)).toEqual([]);
    }
    expect(conversations).toContain('Helpbot asks');
    expect(readPreparation(runDir).redactions).toEqual({
      email: 1,
      'ip-address': 1,
      'payment-card': 1,
      phone: 1,
      name: { customer: 2, staff: 1 },
    });
  });

  it('samples a larger export per month in proportion, the same way for the same seed', async () => {
    const { runDir, exportDir } = prepareRun();
    const conversations = [...buildMonth('2026-01', 6), ...buildMonth('2026-02', 3), ...buildMonth('2026-03', 1)];
    writeExport(exportDir, { 'all.jsonl': conversations });

    const first = await run(runDir, ['--sample-size', '5']);
    const firstLines = readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8');
    await run(runDir, ['--sample-size', '5']);
    const secondLines = readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8');

    expect(first).toMatchObject({ population: 10, selected: 5, method: 'stratified-by-month' });
    expect(secondLines).toBe(firstLines);
    expect(readPreparation(runDir).sample).toEqual({
      size: 5,
      method: 'stratified-by-month',
      seed: '1',
      months: [
        { month: '2026-01', population: 6, selected: 3 },
        { month: '2026-02', population: 3, selected: 2 },
        { month: '2026-03', population: 1, selected: 0 },
      ],
    });
  });

  it('keeps the window inclusive by start date and leaves out conversations without a customer message', async () => {
    const { runDir, exportDir } = prepareRun();
    writeExport(exportDir, {
      'a.jsonl': [
        buildConversation({ id: 'early', createdAt: '2026-02-28T23:59:59Z', updatedAt: '2026-03-15T00:00:00Z' }),
        buildConversation({ id: 'first', createdAt: '2026-03-01T00:00:00Z' }),
        buildConversation({ id: 'last', createdAt: '2026-03-31T23:59:59Z' }),
        buildConversation({ id: 'late', createdAt: '2026-04-01T00:00:00Z' }),
        buildConversation({ id: 'outbound', createdAt: '2026-03-10T00:00:00Z', author: STAFF }),
      ],
    });

    const result = await run(runDir, ['--from', '2026-03-01', '--to', '2026-03-31']);

    expect(result).toMatchObject({ population: 2, leftOut: { outsideWindow: 2, withoutCustomerMessage: 1 } });
  });

  it('counts the truncated conversations and those at the part limit', async () => {
    const { runDir, exportDir } = prepareRun();
    const parts = Array.from({ length: PART_LIMIT }, (_, index) =>
      buildPart('comment', CUSTOMER, `${'x'.repeat(40)} ${index}`, '2026-03-10T10:00:00Z'),
    );
    writeExport(exportDir, { 'a.json': buildConversation({ parts }) });

    const result = await run(runDir);

    expect(result).toMatchObject({ truncated: 1 });
    expect(readPreparation(runDir)).toMatchObject({ truncated: 1, atPartLimit: 1 });
    expect(readLines(runDir)[0]?.truncated).toBe(true);
  });

  it('counts a part type that names an inherited property as any other part type', async () => {
    const { runDir, exportDir } = prepareRun();
    const parts = [buildPart('constructor', STAFF, 'Looking into it', '2026-03-10T10:00:00Z')];
    writeExport(exportDir, {
      'a.json': buildConversation({ id: 'conv-alpha', parts }),
      'b.json': buildConversation({ id: 'conv-beta', parts }),
    });

    const result = await run(runDir);

    expect(result).toMatchObject({ ok: true, selected: 2 });
    expect(readPreparation(runDir).messages.kept).toEqual({ source: 2, constructor: 2 });
  });

  it.each([
    ['a relay source', 'billing', [], 'not-file-source'],
    ['a source of another domain', 'app', [], 'not-support-source'],
    ['a source without a supported format', 'tickets', [], 'unsupported-format'],
    ['an invalid date', 'intercom', ['--from', '2026-02-30'], 'invalid-args'],
    ['a window that ends before it starts', 'intercom', ['--from', '2026-05-01', '--to', '2026-04-01'], 'invalid-args'],
    ['a sample size that is not positive', 'intercom', ['--sample-size', '0'], 'invalid-args'],
    ['an empty seed', 'intercom', ['--seed', ' '], 'invalid-args'],
    ['a missing export directory', 'missing', [], 'missing-export'],
    ['a file that does not parse', 'broken', [], 'export-unreadable'],
    ['a window without any conversation', 'intercom', ['--from', '2020-01-01', '--to', '2020-01-31'], 'empty-window'],
  ])('refuses %s', async (_label, source, extra, error) => {
    const { runDir, exportDir } = prepareRun([
      '{ id: app, kind: file, domain: application, name: App, access: export, format: postgres-plain }',
      '{ id: tickets, kind: file, domain: support, name: Tickets, access: export }',
      '{ id: missing, kind: file, domain: support, name: Gone, access: gone, format: intercom-conversations }',
      '{ id: broken, kind: file, domain: support, name: Broken, access: broken, format: intercom-conversations }',
    ]);
    writeExport(exportDir, { 'a.json': buildConversation() });
    writeExport(path.join(runDir, 'broken'), { 'a.json': '{"type": "conversation"' });

    const result = await runCli(buildArgs(runDir, source, extra), { root: runDir, now: () => NOW });

    expect(result).toMatchObject({ ok: false, error });
  });

  it('refuses when a class still matches after redaction, and leaves the earlier files in place', async () => {
    const { runDir, exportDir } = prepareRun();
    writeExport(exportDir, { 'a.json': buildConversation() });
    await run(runDir);
    const before = readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8');
    writeExport(exportDir, { 'a.json': buildConversation({ body: 'mail x.y@example.org' }) });
    const findMatches = vi.spyOn(personalData, 'findMatches').mockReturnValue([]);

    try {
      expect(await run(runDir)).toMatchObject({ ok: false, error: 'redaction-incomplete' });
    } finally {
      findMatches.mockRestore();
    }
    expect(readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8')).toBe(before);
    expect(existsSync(path.join(runDir, 'file/intercom/conversations.jsonl.tmp'))).toBe(false);
  });
});

// region | Helpers

/** Returns the command's arguments, with a window over 2026 for each of `--from` and `--to` that `extra` omits. */
function buildArgs(runDir: string, source: string, extra: readonly string[]): string[] {
  const args = ['prepare-conversations', '--run-dir', runDir, '--source', source];
  if (!extra.includes('--from')) args.push('--from', '2026-01-01');
  if (!extra.includes('--to')) args.push('--to', '2026-12-31');
  return [...args, ...extra];
}

/** Returns one conversation for each of `count` days of a month, each with its own customer. */
function buildMonth(month: string, count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) =>
    buildConversation({
      id: `${month}-${index}`,
      createdAt: `${month}-${String(index + 1).padStart(2, '0')}T09:00:00Z`,
    }),
  );
}

/** Creates a run that lists the Intercom export beside the run directory as a support file source. */
function prepareRun(extraSources: readonly string[] = []): { runDir: string; exportDir: string } {
  const runDir = makeRunDir();
  writeInputs(runDir, [SOURCE, ...extraSources]);
  const exportDir = path.join(runDir, 'export');
  return { runDir, exportDir };
}

/** Reads and parses each line of the written `conversations.jsonl`. */
function readLines(runDir: string): ReturnType<typeof ConversationLineSchema.parse>[] {
  return readFileSync(path.join(runDir, 'file/intercom/conversations.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => ConversationLineSchema.parse(JSON.parse(line)));
}

/** Reads and parses the written `preparation.json`. */
function readPreparation(runDir: string): ReturnType<typeof PreparationSchema.parse> {
  return PreparationSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'file/intercom/preparation.json'), 'utf8')));
}

/** Runs the command on the `intercom` source with the given extra arguments. */
async function run(runDir: string, extra: readonly string[] = []): Promise<Record<string, unknown>> {
  return runCli(buildArgs(runDir, 'intercom', extra), { root: runDir, now: () => NOW });
}

// endregion | Helpers
