import { readFile } from 'node:fs/promises';

import { isMissingFile } from '../lib/type-guards.ts';

/** Reads a body file. Throws when it is missing or empty, because `gh` would then publish a default or empty body. */
export async function readBody(path: string): Promise<string> {
  let body: string;
  try {
    body = await readFile(path, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) {
      throw new Error(`--body-file ${path}: file not found; write the body to it, then run again`, { cause: error });
    }
    throw error;
  }
  if (body.trim().length === 0) {
    throw new Error(`--body-file ${path}: file is empty; write the body to it, then run again`);
  }
  return body;
}
