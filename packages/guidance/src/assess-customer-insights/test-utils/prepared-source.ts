/** Builds a run whose support source has been prepared: synthetic redacted conversations and their preparation. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import type { ConversationLine, Preparation } from '../conversation-schemas.ts';
import { getFileSourceDir, writeJsonFile } from '../run-files.ts';
import type { FeatureArea } from '../schemas.ts';
import { makeRunDir, writeInputs } from './run-fixture.ts';

export const SOURCE_ID = 'intercom';

export const SUPPORT_SOURCE = `{ id: ${SOURCE_ID}, kind: file, domain: support, name: Intercom, access: export, format: intercom-conversations }`;

export const FEATURE_AREAS: FeatureArea[] = [
  { id: 'billing', name: 'Billing', tables: [] },
  { id: 'reports', name: 'Reports', tables: [] },
];

/** Returns a conversation line of that number: a customer's message, a staff reply, and a customer's follow-up. */
export function buildConversationLine(number: number, overrides: Partial<ConversationLine> = {}): ConversationLine {
  return {
    id: `C${String(number).padStart(4, '0')}`,
    startedAt: '2026-03-10T09:00:00.000Z',
    subject: null,
    truncated: false,
    messages: [
      { role: 'customer', at: '2026-03-10T09:00:00.000Z', text: `My invoice number ${number} shows the wrong total.` },
      { role: 'staff', at: '2026-03-10T09:05:00.000Z', text: 'Thanks, «name», I will look into the invoice.' },
      { role: 'customer', at: '2026-03-10T09:10:00.000Z', text: 'I also cannot export the monthly report.' },
    ],
    ...overrides,
  };
}

/** Returns that many conversation lines, numbered from 1. */
export function buildConversationLines(count: number): ConversationLine[] {
  return Array.from({ length: count }, (_, index) => buildConversationLine(index + 1));
}

/**
 * Creates a run whose inputs list the support source `intercom` and two feature areas, and writes its
 * `conversations.jsonl` and `preparation.json`. Returns the run directory.
 */
export function makePreparedRun(lines: readonly ConversationLine[], seed = '1'): string {
  const runDir = makeRunDir();
  writeInputs(runDir, [SUPPORT_SOURCE], 'Emails and names', FEATURE_AREAS);
  writePreparedSource(runDir, lines, seed);
  return runDir;
}

/** Writes the source's `conversations.jsonl` and a `preparation.json` whose whole population is the lines given. */
export function writePreparedSource(runDir: string, lines: readonly ConversationLine[], seed = '1'): void {
  const dir = getFileSourceDir(runDir, SOURCE_ID);
  writeJsonFile(path.join(dir, 'preparation.json'), buildPreparation(lines.length, seed));
  writeFileSync(path.join(dir, 'conversations.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

// region | Helpers

/** Returns a preparation that selected the whole population of `size` conversations in one month. */
function buildPreparation(size: number, seed: string): Preparation {
  return {
    source: SOURCE_ID,
    format: 'intercom-conversations',
    window: { from: '2026-03-01', to: '2026-03-31' },
    population: size,
    leftOut: { outsideWindow: 0, withoutCustomerMessage: 0 },
    sample: { size, method: 'whole', seed, months: [{ month: '2026-03', population: size, selected: size }] },
    redactions: { email: 0, 'ip-address': 0, 'payment-card': 0, phone: 0, name: { customer: 0, staff: size } },
    messages: { kept: { source: size, comment: 2 * size }, leftOut: {}, unrecognisedAuthor: 0 },
    skippedObjects: 0,
    repeatedConversations: 0,
    truncated: 0,
    atPartLimit: 0,
    preparedAt: '2026-12-20T12:00:00.000Z',
  };
}

// endregion | Helpers
