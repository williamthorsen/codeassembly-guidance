import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { resolveKbDir, type StoreLayout } from '@williamthorsen/kb/layout';

import { isRecord } from './is-record.ts';
import { makeMemexSmokeStore } from './make-memex-smoke-store.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Builds a store of `layout`, an isolated home registering it as `default_kb`, and a throwaway git repo with an
 * `origin` remote, then returns an invocation that captures a single event against them with `--store
 * @default`. Exercises the `@default` sentinel resolution → validation → write pipeline of that layout.
 */
export function makeCaptureEventSmokeTest(layout: StoreLayout): SmokeTestInvocation {
  const storePath = makeCaptureEventStore(layout);

  const home = makeSmokeScratchDir('capture-event-home-');
  mkdirSync(path.join(home, '.agents'), { recursive: true });
  writeFileSync(
    path.join(home, '.agents', 'kb.yaml'),
    `default_kb: codeassembly\nkbs:\n  codeassembly:\n    path: ${storePath}\n`,
    'utf8',
  );

  const repo = makeSmokeScratchDir('capture-event-repo-');
  execFileSync('git', ['-C', repo, 'init', '--quiet']);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'git@github.com:williamthorsen/codeassembly.git']);

  return {
    label: layout,
    args: ['--summary', 'Smoke-test event', '--store', '@default'],
    cwd: repo,
    env: { ...process.env, HOME: home, CLAUDE_CODE_SESSION_ID: 'smoke-session' },
    assertResult: (result) => assertCaptureEventSmokeResult(result, layout),
  };
}

// region | Helpers

/**
 * Asserts the capture-event smoke produced an ok result with a ULID id, ISO-8601 capturedAt, a written path whose
 * record contains the record-type discriminant of `layout` and omits a bare `type` field.
 */
function assertCaptureEventSmokeResult(result: unknown, layout: StoreLayout): void {
  if (!isRecord(result)) {
    throw new TypeError('expected object result from capture-event');
  }
  if (result['ok'] !== true) {
    throw new Error(`expected ok: true, got ${JSON.stringify(result)}`);
  }
  if (typeof result['id'] !== 'string' || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(result['id'])) {
    throw new Error(`expected a ULID-shaped id, got ${JSON.stringify(result['id'])}`);
  }
  if (typeof result['capturedAt'] !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(result['capturedAt'])) {
    throw new Error(`expected an ISO-8601 capturedAt, got ${JSON.stringify(result['capturedAt'])}`);
  }
  if (typeof result['path'] !== 'string' || !result['path'].endsWith(`${result['id']}.md`)) {
    throw new Error(
      `expected a written record path ending in ${result['id']}.md, got ${JSON.stringify(result['path'])}`,
    );
  }
  const written = readFileSync(result['path'], 'utf8');
  const discriminant = layout === 'memex' ? 'record-type: observation' : 'recordType: event';
  if (!new RegExp(`^${discriminant}$`, 'm').test(written)) {
    throw new Error(`expected the written event to contain ${discriminant}, got:\n${written}`);
  }
  if (/^type:/m.test(written)) {
    throw new Error(`expected the written event to omit a bare type field, got:\n${written}`);
  }
}

/** Creates an empty store of `layout` and returns its path. */
function makeCaptureEventStore(layout: StoreLayout): string {
  if (layout === 'memex') {
    return makeMemexSmokeStore('capture-event-store-');
  }
  const storePath = makeSmokeScratchDir('capture-event-store-');
  mkdirSync(resolveKbDir(storePath), { recursive: true });
  return storePath;
}

// endregion | Helpers
