import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { resolveEventPath, resolveEventsDir, resolveKbDir, type StoreLayout } from '@williamthorsen/kb/layout';

import { isRecord } from './is-record.ts';
import { makeMemexSmokeStore } from './make-memex-smoke-store.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

const SEED_ID = '01MB3T2SJ5TV8QR25DKCYNE3XH';

/**
 * Builds a store of `layout` containing a seed event and an isolated home registering it as `default_kb`, then
 * returns an invocation that marks the event `addressed-by` a reference with `--store @default`. Exercises
 * the `@default` resolution → read → parse → mutate → write pipeline of that layout.
 */
export function makeKbUpdateEventsSmokeTest(layout: StoreLayout): SmokeTestInvocation {
  const { storePath, eventPath } = layout === 'memex' ? seedMemexStore() : seedLegacyStore();

  const home = makeSmokeScratchDir('kb-update-events-home-');
  mkdirSync(path.join(home, '.agents'), { recursive: true });
  writeFileSync(
    path.join(home, '.agents', 'kb.yaml'),
    `default_kb: codeassembly\nkbs:\n  codeassembly:\n    path: ${storePath}\n`,
    'utf8',
  );

  return {
    label: layout,
    args: ['--store', '@default', '--add-addressed-by', '#849', SEED_ID],
    env: { ...process.env, HOME: home },
    assertResult: (result) => assertKbUpdateEventsSmokeResult(result, { eventPath, layout }),
  };
}

// region | Helpers

/**
 * Asserts the kb-update-events smoke produced an ok batch whose one event updated, with the reference written to its
 * `addressed-by` list and without any assertion field injected.
 */
function assertKbUpdateEventsSmokeResult(result: unknown, input: { eventPath: string; layout: StoreLayout }): void {
  if (!isRecord(result)) {
    throw new TypeError('expected object result from kb-update-events');
  }
  if (result['ok'] !== true) {
    throw new Error(`expected ok: true, got ${JSON.stringify(result)}`);
  }
  if (result['operation'] !== 'add-addressed-by') {
    throw new Error(`expected operation 'add-addressed-by', got ${JSON.stringify(result['operation'])}`);
  }
  if (!Array.isArray(result['results']) || result['results'].length !== 1) {
    throw new Error(`expected one per-event result, got ${JSON.stringify(result['results'])}`);
  }
  const entry: unknown = result['results'][0];
  if (!isRecord(entry) || entry['ok'] !== true) {
    throw new Error(`expected the event to update, got ${JSON.stringify(entry)}`);
  }
  const written = readFileSync(input.eventPath, 'utf8');
  if (!/^addressed-by:/m.test(written)) {
    throw new Error(`expected the written event to contain addressed-by, got:\n${written}`);
  }
  if (!written.includes('#849')) {
    throw new Error(`expected the written event to reference #849, got:\n${written}`);
  }
  // A memex observation has a `title` of its own, so only the legacy layout rules it out.
  const assertionFields = input.layout === 'memex' ? /^(created|updated):/m : /^(title|created|updated):/m;
  if (assertionFields.test(written)) {
    throw new Error(`expected the written event not to contain any assertion field, got:\n${written}`);
  }
}

/** Writes the seed event into a new legacy store. */
function seedLegacyStore(): { storePath: string; eventPath: string } {
  const storePath = makeSmokeScratchDir('kb-update-events-store-');
  mkdirSync(resolveKbDir(storePath), { recursive: true });
  mkdirSync(resolveEventsDir(storePath), { recursive: true });
  const eventPath = resolveEventPath({ storePath, id: SEED_ID });
  writeFileSync(
    eventPath,
    [
      '---',
      'recordType: event',
      `id: ${SEED_ID}`,
      'captured-at: 2026-06-18T09:41:02Z',
      'session: smoke',
      'cwd: /tmp/smoke',
      'summary: Smoke event',
      '---',
      '',
      'Body.',
      '',
    ].join('\n'),
    'utf8',
  );
  return { storePath, eventPath };
}

/** Writes the seed event into a new memex store, as the observation record that `kb` writes for it. */
function seedMemexStore(): { storePath: string; eventPath: string } {
  const storePath = makeMemexSmokeStore('kb-update-events-store-');
  const eventPath = path.join(storePath, 'records', 'observations', `${SEED_ID}.md`);
  mkdirSync(path.dirname(eventPath), { recursive: true });
  writeFileSync(
    eventPath,
    [
      '---',
      `id: ${SEED_ID}`,
      'record-type: observation',
      'created-at: 2026-06-18T09:41:02Z',
      'session: smoke',
      'cwd: /tmp/smoke',
      'title: Smoke event',
      '---',
      '',
      'Body.',
      '',
    ].join('\n'),
    'utf8',
  );
  return { storePath, eventPath };
}

// endregion | Helpers
