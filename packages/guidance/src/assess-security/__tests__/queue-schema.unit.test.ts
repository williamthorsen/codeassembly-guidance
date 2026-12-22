import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { type JsonSchemaDraft202012Object, registerSchema, validate } from '@hyperjump/json-schema/draft-2020-12';
import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildRecommendedRun } from '../test-utils/build-recommended-run.ts';

const CONTEXT = buildContext('/nowhere');

describe('schema --kind queue', () => {
  it('prints a schema against which the queue that `queue` writes validates', async () => {
    const schemaId = registerQueueSchema();
    const runDir = buildCompleteQueueRun();

    const output = await validate(schemaId, readQueueJson(runDir));

    expect(output.valid).toBe(true);
  });

  it('accepts a queue written before scope and categories', async () => {
    const schemaId = registerQueueSchema();
    const {
      scope: _scope,
      repository: _repository,
      categories: _categories,
      ...earlier
    } = readQueueJson(buildRecommendedRun());

    const output = await validate(schemaId, earlier);

    expect(output.valid).toBe(true);
  });

  it('rejects a row of an unknown type', async () => {
    const schemaId = registerQueueSchema();
    const queue = readQueueJson(buildRecommendedRun());

    const output = await validate(schemaId, { ...queue, rows: [{ type: 'note', id: 'N01' }] });

    expect(output.valid).toBe(false);
  });
});

describe('validate --kind queue', () => {
  it('accepts the queue that `queue` writes', () => {
    const runDir = buildCompleteQueueRun();

    const result = runCli(['validate', '--kind', 'queue', '--file', path.join(runDir, 'queue.json')], CONTEXT);

    expect(result).toMatchObject({ ok: true, kind: 'queue' });
  });

  it('rejects a queue whose finding row lacks a ruling', () => {
    const runDir = buildRecommendedRun();
    const queue = readQueueJson(runDir);
    const rows = queue.rows.map((row) => {
      const { ruling: _ruling, ...rest } = row;
      return rest;
    });
    const file = path.join(runDir, 'queue.json');
    writeFileSync(file, JSON.stringify({ ...queue, rows }));

    const result = runCli(['validate', '--kind', 'queue', '--file', file], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining('ruling') });
  });
});

// region | Helpers

/** Any JSON value, matching the validator's `Json` parameter. */
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A queue as JSON, with its rows exposed so that the tests can strip their fields. */
interface JsonQueue {
  [key: string]: JsonValue;
  rows: Array<{ [key: string]: JsonValue }>;
}

/** Reads `queue.json` from a run directory as JSON. */
function readQueueJson(runDir: string): JsonQueue {
  // `JSON.parse` returns `any`; the typed result narrows without a type assertion.
  const queue: JsonQueue = JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8'));
  return queue;
}

/** Registers the schema that `schema --kind queue` prints under a fresh ID, and returns the ID. */
function registerQueueSchema(): string {
  const result = runCli(['schema', '--kind', 'queue'], CONTEXT);
  if (!result.ok) throw new Error(`schema failed: ${result.message}`);
  // eslint-disable-next-line unicorn/prefer-structured-clone -- structuredClone preserves `unknown`; the JSON round-trip yields `any`, which assigns to the schema type without a type assertion.
  const schema: JsonSchemaDraft202012Object = JSON.parse(JSON.stringify(result['schema']));
  const schemaId = `https://codeassembly.test/queue-${randomUUID()}.json`;
  registerSchema({ ...schema, $id: schemaId }, schemaId);
  return schemaId;
}

// endregion | Helpers
