import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, RUN_RECORD_FILE } from '../run-record.ts';
import { BRIEF_VERSION } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';

const START = new Date('2026-12-16T12:00:00.000Z');
const END = new Date('2026-12-16T12:05:30.000Z');

describe('clock', () => {
  it('writes the start and the end of a stage from the clock, creating the run directory', () => {
    const runDir = path.join(makeScratchDir('security-clock-'), 'run');

    const started = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'start'], atTime(START));
    const ended = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'end'], atTime(END));

    expect(started).toEqual({ ok: true, stage: '1', event: 'start', time: START.toISOString() });
    expect(ended).toMatchObject({ ok: true, time: END.toISOString() });
    expect(readRunRecord(runDir)).toEqual({
      briefVersion: BRIEF_VERSION,
      stages: { 1: { start: START.toISOString(), end: END.toISOString() } },
    });
  });

  it.each([
    ['a second start', ['start', 'start']],
    ['an end without a start', ['end']],
    ['a second end', ['start', 'end', 'end']],
  ])('refuses %s and keeps the recorded times', (_label, events) => {
    const runDir = makeScratchDir('security-clock-');
    const results = events.map((event) =>
      runCli(['clock', '--run-dir', runDir, '--stage', '3', '--event', event], atTime(START)),
    );

    expect(results.at(-1)).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(results.slice(0, -1).every((result) => result.ok)).toBe(true);
  });

  it('keeps sections of the run record that it does not describe', () => {
    const runDir = makeScratchDir('security-clock-');
    writeFileSync(
      path.join(runDir, RUN_RECORD_FILE),
      JSON.stringify({ briefVersion: 2, stages: {}, coverage: { unread: 3 } }),
    );

    runCli(['clock', '--run-dir', runDir, '--stage', '0', '--event', 'start'], atTime(START));

    expect(JSON.parse(readFileSync(path.join(runDir, RUN_RECORD_FILE), 'utf8'))).toMatchObject({
      coverage: { unread: 3 },
    });
  });

  it.each([2, 3, 4, 5, 6, 7])('resumes a run begun under brief version %i and keeps its version', (briefVersion) => {
    const runDir = makeScratchDir('security-clock-');
    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify({ briefVersion, stages: {} }));

    const started = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'start'], atTime(START));

    expect(started).toMatchObject({ ok: true });
    expect(JSON.parse(readFileSync(path.join(runDir, RUN_RECORD_FILE), 'utf8'))).toMatchObject({ briefVersion });
  });

  it('reports invalid-run-record for a record that is not JSON or names another brief version', () => {
    const runDir = makeScratchDir('security-clock-');
    const argv = ['clock', '--run-dir', runDir, '--stage', '0', '--event', 'start'];

    writeFileSync(path.join(runDir, RUN_RECORD_FILE), '{');
    expect(runCli(argv, atTime(START))).toMatchObject({ ok: false, error: 'invalid-run-record' });

    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify({ briefVersion: 1, stages: {} }));
    expect(runCli(argv, atTime(START))).toMatchObject({ ok: false, error: 'invalid-run-record' });
  });
});

// region | Helpers

/** Builds a context whose clock always reads `time`. */
function atTime(time: Date) {
  return buildContext('/nowhere', { now: () => time });
}

// endregion | Helpers
