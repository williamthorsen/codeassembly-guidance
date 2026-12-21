import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type DumpEvent, readDump } from '../dump-reader.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/app-dump.sql');

describe(readDump, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads an archive through pg_restore', async () => {
    const dir = makeScratchDir('dump-archive-');
    putFakePgRestore(dir, `exec /bin/cat '${FIXTURE}'`);
    const archive = writeArchive(dir);

    const events = await collect(readDump(archive, 'postgres-archive'));

    expect(events.filter((event) => event.kind === 'table')).toHaveLength(5);
    expect(events.filter((event) => event.kind === 'row').length).toBeGreaterThan(10);
  });

  it('names pg_restore when it is not on PATH', async () => {
    const dir = makeScratchDir('dump-archive-');
    vi.stubEnv('PATH', path.join(dir, 'empty'));
    const archive = writeArchive(dir);

    await expect(collect(readDump(archive, 'postgres-archive'))).rejects.toMatchObject({
      code: 'pg-restore-missing',
      message: expect.stringContaining('pg_restore'),
    });
  });

  it('reports the first stderr line of a pg_restore that fails', async () => {
    const dir = makeScratchDir('dump-archive-');
    putFakePgRestore(dir, `echo 'pg_restore: error: input file does not appear to be a valid archive' >&2\nexit 1`);
    const archive = writeArchive(dir);

    await expect(collect(readDump(archive, 'postgres-archive'))).rejects.toMatchObject({
      code: 'dump-unreadable',
      message: expect.stringContaining('does not appear to be a valid archive'),
    });
  });
});

// region | Helpers

/** Collects every event of a dump. */
async function collect(events: AsyncIterable<DumpEvent>): Promise<DumpEvent[]> {
  return Array.fromAsync(events);
}

/** Writes an executable `pg_restore` that runs `body`, and puts its directory first on `PATH`. */
function putFakePgRestore(dir: string, body: string): void {
  const script = path.join(dir, 'pg_restore');
  writeFileSync(script, `#!/bin/sh\n${body}\n`);
  chmodSync(script, 0o755);
  vi.stubEnv('PATH', `${dir}${path.delimiter}${process.env['PATH'] ?? ''}`);
}

/** Writes a stand-in archive file, which the fake `pg_restore` does not read. */
function writeArchive(dir: string): string {
  const archive = path.join(dir, 'app.dump');
  writeFileSync(archive, 'PGDMP');
  return archive;
}

// endregion | Helpers
