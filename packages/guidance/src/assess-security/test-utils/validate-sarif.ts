import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type JsonSchemaDraft04, registerSchema, validate } from '@hyperjump/json-schema/draft-04';

/** The official SARIF 2.1.0 schema, a draft-04 schema identified by its `id`. */
const SCHEMA_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../__tests__/fixtures/sarif-schema-2.1.0.json',
);

/** A JSON value, which `validate` takes. */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const schema: unknown = JSON.parse(readFileSync(SCHEMA_FILE, 'utf8'));
const schemaId = readSchemaId(schema);
registerSchemaOnce(schema);

/** Returns whether a serialized SARIF log validates against the official SARIF 2.1.0 schema. */
export async function isValidSarif(text: string): Promise<boolean> {
  const parsed: unknown = JSON.parse(text);
  if (!isJson(parsed)) return false;
  const output = await validate(schemaId, parsed);
  return output.valid;
}

// region | Helpers

/** Returns whether a value is JSON: a primitive, or an array or a plain object of JSON values. */
function isJson(value: unknown): value is Json {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every((item) => isJson(item));
  return typeof value === 'object' && Object.values(value).every((item) => isJson(item));
}

/** Returns whether the value is a schema object, which `registerSchema` takes. */
function isSchemaObject(value: unknown): value is Extract<JsonSchemaDraft04, object> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the schema's draft-04 `id`. */
function readSchemaId(value: unknown): string {
  if (!isSchemaObject(value) || !('id' in value) || typeof value.id !== 'string') {
    throw new Error(`${SCHEMA_FILE} does not declare an id`);
  }
  return value.id;
}

/** Registers the schema, ignoring the error of a second registration when a watch run re-evaluates this module. */
function registerSchemaOnce(value: unknown): void {
  if (!isSchemaObject(value)) throw new Error(`${SCHEMA_FILE} is not a schema object`);
  try {
    registerSchema(value, schemaId);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('already been registered')) throw error;
  }
}

// endregion | Helpers
