import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { deriveTicketId } from '../derive-ticket-id.ts';

describe(deriveTicketId, () => {
  let workDir: string;

  beforeEach(() => {
    workDir = makeScratchDir('derive-session-context-ticket-id-');
  });

  it('names a bare-number branch from the Linear team without writing a manifest', async () => {
    await writeProjectPrefs(
      workDir,
      'project:\n  ticket_ref_prefix: "#"\nintegrations:\n  linear:\n    enabled: true\n    team: ABC\n',
    );

    expect(await deriveTicketId({ cwd: workDir, branch: '357_feat_x', home: workDir })).toEqual({
      ticket_id: 'ABC-357',
      ticket_ref: 'ABC-357',
    });
    await expect(readFile(path.join(workDir, '.agents', '357_feat_x.branch-manifest.json'), 'utf8')).rejects.toThrow(
      /ENOENT/,
    );
  });

  it('returns null fields for a branch that does not encode a ticket', async () => {
    expect(await deriveTicketId({ cwd: workDir, branch: 'main', home: workDir })).toEqual({
      ticket_id: null,
      ticket_ref: null,
    });
  });
});

// region | Helpers

/** Writes `body` as the project's `.agents/preferences.yaml` under `workDir`. */
async function writeProjectPrefs(workDir: string, body: string): Promise<void> {
  const agentsDir = path.join(workDir, '.agents');
  await mkdir(agentsDir, { recursive: true });
  await writeFile(path.join(agentsDir, 'preferences.yaml'), body, 'utf8');
}

// endregion | Helpers
