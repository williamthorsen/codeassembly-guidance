/** Builds a planned coding of a prepared source: its codebook and coders' codings files. */
import path from 'node:path';

import { runCli } from '../cli.ts';
import type { Codebook, Coder, Codings } from '../coding-schemas.ts';
import type { ConversationLine } from '../conversation-schemas.ts';
import { getCodingDir, getCodingsPath, writeJsonFile } from '../run-files.ts';
import { makePreparedRun, SOURCE_ID } from './prepared-source.ts';

type CodedConversation = Codings['conversations'][number];

/** An excerpt of the first customer message of every built conversation line, which is verbatim for any number. */
export const INVOICE_EXCERPT = 'shows the wrong total';

/** An excerpt of the second customer message of every built conversation line. */
export const EXPORT_EXCERPT = 'cannot export the monthly report';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };

/** Returns a codebook of version 1 with an invoice problem, an export task, and a request without an area. */
export function buildCodebook(): Codebook {
  return {
    version: 1,
    themes: [
      {
        id: 'T01',
        name: 'Invoice errors',
        kind: 'problem',
        area: 'billing',
        definition: 'An invoice shows a wrong amount.',
        includes: 'Wrong totals and taxes.',
        excludes: 'Questions about reading an invoice.',
      },
      {
        id: 'T02',
        name: 'Report export',
        kind: 'task',
        area: 'reports',
        definition: 'The customer tries to export a report.',
        includes: 'Exports of any report.',
        excludes: 'Viewing a report on screen.',
      },
      {
        id: 'T03',
        name: 'Dark mode',
        kind: 'request',
        area: null,
        definition: 'The customer asks for a dark theme.',
        includes: 'Any request for a dark theme.',
        excludes: 'Complaints about contrast.',
      },
    ],
  };
}

/** Creates a prepared run of those conversations, runs `plan-coding` with any flags, and writes the codebook. */
export async function makeCodingRun(lines: readonly ConversationLine[], ...flags: string[]): Promise<string> {
  const runDir = makePreparedRun(lines);
  const result = await runCli(['plan-coding', '--run-dir', runDir, '--source', SOURCE_ID, ...flags], CONTEXT);
  if (result['ok'] !== true) throw new Error(`plan-coding failed: ${JSON.stringify(result)}`);
  writeJsonFile(path.join(getCodingDir(runDir, SOURCE_ID), 'codebook.json'), buildCodebook());
  return runDir;
}

/**
 * Writes a coder's codings of a batch, each conversation a customer conversation unless it states otherwise, with
 * codebook version 1 unless overridden, and returns the file's path.
 */
export function writeCodings(
  runDir: string,
  coder: Coder,
  batch: number,
  conversations: ReadonlyArray<Omit<CodedConversation, 'customerConversation'> & { customerConversation?: boolean }>,
  codebookVersion = 1,
): string {
  const file = getCodingsPath(runDir, SOURCE_ID, coder, batch);
  writeJsonFile(file, {
    coder,
    batch,
    codebookVersion,
    conversations: conversations.map((conversation) => ({ customerConversation: true, ...conversation })),
  });
  return file;
}
