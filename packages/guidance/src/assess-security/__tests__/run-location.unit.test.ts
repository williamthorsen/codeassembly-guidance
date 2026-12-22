import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { realRunFiles, type RunFiles } from '../run-location.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const OLDER_RUN = '20261201-000000Z_api';
const NEWER_RUN = '20261202-000000Z_api';

describe('init-run', () => {
  it('creates a local run directory with its subdirectories, its run record, and no pointer', () => {
    const root = makeScratchDir('security-init-');
    const runDir = path.join(root, 'tickets', '7', 'security', NEWER_RUN);

    const result = runCli(['init-run', '--run-dir', runDir, '--brief', BRIEF_FILE], buildContext(root));

    expect(result).toEqual({ ok: true, runDir, brief: BRIEF_FILE, pointer: null });
    for (const name of ['batches', 'lenses', 'map']) expect(existsSync(path.join(runDir, name))).toBe(true);
    expect(readRunRecord(runDir)).toMatchObject({ brief: BRIEF_FILE, stages: {} });
  });

  it('records the brief as an absolute path', () => {
    const root = makeScratchDir('security-init-');
    writeFileSync(path.join(root, 'brief.md'), '# Brief\n');

    runCli(['init-run', '--run-dir', 'r', '--brief', 'brief.md'], buildContext(root));

    expect(readRunRecord(path.join(root, 'r')).brief).toBe(path.join(root, 'brief.md'));
  });

  it('refuses a brief that does not exist before creating the run directory', () => {
    const root = makeScratchDir('security-init-');

    const result = runCli(['init-run', '--run-dir', 'r', '--brief', 'missing.md'], buildContext(root));

    expect(result).toMatchObject({ ok: false, error: 'missing-brief', path: path.join(root, 'missing.md') });
    expect(existsSync(path.join(root, 'r'))).toBe(false);
  });

  it('refuses a run without --brief', () => {
    const root = makeScratchDir('security-init-');

    expect(runCli(['init-run', '--run-dir', 'r'], buildContext(root))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('reports a refused write of the run record as run-dir-not-writable', () => {
    const root = makeScratchDir('security-init-');
    const files: RunFiles = { ...realRunFiles, writeFile: () => throwCode('EPERM') };

    const result = runCli(['init-run', '--run-dir', 'r', '--brief', BRIEF_FILE], buildContext(root, { files }));

    expect(result).toMatchObject({ ok: false, error: 'run-dir-not-writable', runDir: path.join(root, 'r') });
  });

  it('writes the ticket pointer for a run in a knowledge base', () => {
    const root = makeScratchDir('security-init-');
    const { kbPath, runDir, ticketDir } = buildKbLayout(root, NEWER_RUN);

    const result = runCli(initKbArgs(runDir, ticketDir, kbPath), buildContext(root));

    const pointer = path.join(ticketDir, 'security', `${NEWER_RUN}.json`);
    expect(result).toEqual({ ok: true, runDir, brief: BRIEF_FILE, pointer });
    expect(JSON.parse(readFileSync(pointer, 'utf8'))).toEqual({ kb: 'acme-engagement', kbPath, runDir });
  });

  it('reports a refused write with the KB path as the grant, and writes no pointer', () => {
    const root = makeScratchDir('security-init-');
    const { kbPath, runDir, ticketDir } = buildKbLayout(root, NEWER_RUN);
    const files: RunFiles = { ...realRunFiles, mkdir: () => throwCode('EPERM') };

    const result = runCli(initKbArgs(runDir, ticketDir, kbPath), buildContext(root, { files }));

    expect(result).toMatchObject({ ok: false, error: 'run-dir-not-writable', runDir, grant: kbPath });
    expect(existsSync(path.join(ticketDir, 'security'))).toBe(false);
  });

  it('names the nearest existing ancestor as the grant when the run has no KB', () => {
    const root = makeScratchDir('security-init-');
    const runDir = path.join(root, 'missing', 'security', NEWER_RUN);
    const files: RunFiles = { ...realRunFiles, mkdir: () => throwCode('EACCES') };

    const result = runCli(['init-run', '--run-dir', runDir, '--brief', BRIEF_FILE], buildContext(root, { files }));

    expect(result).toMatchObject({ ok: false, error: 'run-dir-not-writable', grant: root });
  });

  it.each([
    ['a pointer without --kb-path', ['--ticket-dir', 't', '--kb', 'k']],
    ['a pointer without --kb', ['--ticket-dir', 't', '--kb-path', 'p']],
  ])('refuses %s', (_label, flags) => {
    const root = makeScratchDir('security-init-');

    const result = runCli(['init-run', '--run-dir', 'r', '--brief', BRIEF_FILE, ...flags], buildContext(root));

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('refuses a run directory that already exists', () => {
    const root = makeScratchDir('security-init-');
    mkdirSync(path.join(root, 'r'));

    expect(runCli(['init-run', '--run-dir', 'r', '--brief', BRIEF_FILE], buildContext(root))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

describe('locate-run', () => {
  it('reports that a ticket directory without security runs has none', () => {
    const root = makeScratchDir('security-locate-');

    expect(runCli(['locate-run', '--ticket-dir', root], buildContext(root))).toEqual({ ok: true, found: false });
  });

  it('chooses the newest run by run ID among a local run, a pointer, and stray files', () => {
    const root = makeScratchDir('security-locate-');
    const { kbPath, runDir, ticketDir } = buildKbLayout(root, NEWER_RUN);
    runCli(initKbArgs(runDir, ticketDir, kbPath), buildContext(root));
    mkdirSync(path.join(ticketDir, 'security', OLDER_RUN));
    writeFileSync(path.join(ticketDir, 'security', '.DS_Store'), '');

    const result = runCli(['locate-run', '--ticket-dir', ticketDir], buildContext(root));

    expect(result).toEqual({
      ok: true,
      found: true,
      runId: NEWER_RUN,
      runDir,
      via: 'pointer',
      kb: 'acme-engagement',
      exists: true,
      finished: false,
    });
  });

  it('reports a finished run', () => {
    const root = makeScratchDir('security-locate-');
    const runDir = path.join(root, 'security', NEWER_RUN);
    mkdirSync(runDir, { recursive: true });
    updateRunRecord(runDir, (record) => ({
      ...record,
      report: { output: 'report.md', dispositions: [] },
    }));

    const result = runCli(['locate-run', '--ticket-dir', root], buildContext(root));

    expect(result).toMatchObject({ ok: true, via: 'local', kb: null, exists: true, finished: true });
  });

  it('reports a pointer whose run directory is gone', () => {
    const root = makeScratchDir('security-locate-');
    writePointer(root, NEWER_RUN, { kb: 'gone', kbPath: '/nowhere-kb', runDir: '/nowhere-kb/run' });

    const result = runCli(['locate-run', '--ticket-dir', root, '--probe-write'], buildContext(root));

    expect(result).toEqual({
      ok: true,
      found: true,
      runId: NEWER_RUN,
      runDir: '/nowhere-kb/run',
      via: 'pointer',
      kb: 'gone',
      exists: false,
      finished: null,
    });
  });

  it('probes the run directory and names the KB path as the grant when the write is refused', () => {
    const root = makeScratchDir('security-locate-');
    const { kbPath, runDir, ticketDir } = buildKbLayout(root, NEWER_RUN);
    runCli(initKbArgs(runDir, ticketDir, kbPath), buildContext(root));
    const files: RunFiles = { ...realRunFiles, writeFile: () => throwCode('EPERM') };

    const refused = runCli(['locate-run', '--ticket-dir', ticketDir, '--probe-write'], buildContext(root, { files }));
    const allowed = runCli(['locate-run', '--ticket-dir', ticketDir, '--probe-write'], buildContext(root));

    expect(refused).toMatchObject({ ok: true, writable: false, grant: kbPath });
    expect(allowed).toMatchObject({ ok: true, writable: true, grant: kbPath });
    expect(readdirSync(runDir).toSorted()).toEqual(['batches', 'lenses', 'map', 'run.json']);
  });

  it('refuses a pointer that does not match the pointer shape', () => {
    const root = makeScratchDir('security-locate-');
    writePointer(root, NEWER_RUN, { runDir: '/somewhere' });

    expect(runCli(['locate-run', '--ticket-dir', root], buildContext(root))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('probes a named run directory and names that directory as the grant', () => {
    const root = makeScratchDir('security-locate-');
    const runDir = path.join(root, 'kb', 'content', 'security-reviews', NEWER_RUN);
    mkdirSync(runDir, { recursive: true });
    const files: RunFiles = { ...realRunFiles, writeFile: () => throwCode('EACCES') };

    const result = runCli(['locate-run', '--run-dir', runDir, '--probe-write'], buildContext(root, { files }));

    expect(result).toEqual({
      ok: true,
      found: true,
      runId: NEWER_RUN,
      runDir,
      via: 'named',
      kb: null,
      exists: true,
      finished: false,
      writable: false,
      grant: runDir,
    });
  });

  it.each([
    ['neither --ticket-dir nor --run-dir', []],
    ['both --ticket-dir and --run-dir', ['--ticket-dir', 't', '--run-dir', 'r']],
  ])('refuses %s', (_label, flags) => {
    expect(runCli(['locate-run', ...flags], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

// region | Helpers

/** Lays out a ticket directory and an engagement KB, and returns the paths of a run in the KB. */
function buildKbLayout(root: string, runId: string): { kbPath: string; runDir: string; ticketDir: string } {
  const kbPath = path.join(root, 'acme-engagement-kb');
  const ticketDir = path.join(root, 'artifacts', 'tickets', '12');
  mkdirSync(path.join(kbPath, 'content'), { recursive: true });
  mkdirSync(ticketDir, { recursive: true });
  return { kbPath, runDir: path.join(kbPath, 'content', 'security-reviews', runId), ticketDir };
}

/** Returns the `init-run` arguments for a run in the engagement KB. */
function initKbArgs(runDir: string, ticketDir: string, kbPath: string): string[] {
  return [
    'init-run',
    '--run-dir',
    runDir,
    '--brief',
    BRIEF_FILE,
    '--ticket-dir',
    ticketDir,
    '--kb',
    'acme-engagement',
    '--kb-path',
    kbPath,
  ];
}

/** Throws a filesystem error with the given code. */
function throwCode(code: string): never {
  throw Object.assign(new Error(code), { code });
}

/** Writes a pointer file for `runId` in the ticket directory. */
function writePointer(ticketDir: string, runId: string, pointer: Record<string, string>): void {
  mkdirSync(path.join(ticketDir, 'security'), { recursive: true });
  writeFileSync(path.join(ticketDir, 'security', `${runId}.json`), JSON.stringify(pointer));
}

// endregion | Helpers
