import { existsSync, readFileSync } from 'node:fs';

import { describeError } from '@williamthorsen/toolbelt.errors';
import type { z } from 'zod';

import { CommandError } from './command-error.ts';

/** Reads a JSON file that an agent or an earlier command wrote, and returns it once it matches `schema`. */
export function readInput<Schema extends z.ZodType>(file: string, schema: Schema): z.infer<Schema> {
  if (!existsSync(file)) throw new CommandError('invalid-input', `${file} does not exist`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CommandError('invalid-input', `${file} is not JSON: ${describeError(error)}`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`);
    throw new CommandError('invalid-input', `${file}: ${issues.join('; ')}`);
  }
  return parsed.data;
}
