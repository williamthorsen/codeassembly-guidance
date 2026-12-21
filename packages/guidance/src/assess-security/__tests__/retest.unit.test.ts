import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { QueueFileSchema } from '../queue-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFindingTextEntry, buildQueuedRetest } from '../test-utils/build-match-retest.ts';
import { buildFollowUp } from '../test-utils/build-records.ts';

describe('a retest', () => {
  it('rules on a carried high finding and seals once each unresolved earlier finding has its follow-up', () => {
    const runDir = buildQueuedRetest();
    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    expect(queue.rows.find(({ id }) => id === 'M08')).toMatchObject({
      type: 'finding',
      earlier: [{ finding: 'M02', kind: 'carried' }],
      ruling: { needed: true, reasons: expect.arrayContaining(['severity']) },
    });
    const items = ['M06', 'M07', 'M08'].map((row) => ({ row, disposition: 'confirmed', reason: 'It holds.' }));
    writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
    expect(run('rule', runDir)).toMatchObject({ ok: true });

    const unfollowed = run('seal', runDir);
    const followUps = [
      buildFollowUp({ finding: 'M01', observation: 'O07', reason: 'The fix regressed.' }),
      buildFollowUp({ finding: 'M02', observation: 'O08' }),
      buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null, reason: 'Outside the export.' }),
    ];
    for (const [index, followUp] of followUps.entries()) {
      const file = path.join(runDir, `follow-up-${index}.json`);
      writeFileSync(file, JSON.stringify(followUp));
      expect(run('record', runDir, '--file', file)).toMatchObject({ ok: true });
    }

    const untexted = run('seal', runDir);
    const texts = ['M06', 'M07', 'M08'].map((row) => buildFindingTextEntry(row));
    writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
    expect(run('rule', runDir)).toMatchObject({ ok: true });

    expect(unfollowed).toMatchObject({ ok: false, error: 'missing-follow-ups', findings: ['M02', 'M03'] });
    expect(untexted).toMatchObject({ ok: false, error: 'missing-finding-texts', observations: ['O06', 'O07', 'O08'] });
    expect(run('seal', runDir)).toMatchObject({ ok: true });
    expect(run('status', runDir)).toMatchObject({
      ok: true,
      sealed: true,
      findings: expect.arrayContaining([
        expect.objectContaining({ finding: 'M01', status: 'open' }),
        expect.objectContaining({ finding: 'M02', status: 'open' }),
        expect.objectContaining({ finding: 'M03', status: 'not-retested' }),
      ]),
    });
  });
});

// region | Helpers

/** Runs a helper command against the run directory. */
function run(command: string, runDir: string, ...flags: string[]): ReturnType<typeof runCli> {
  return runCli([command, '--run-dir', runDir, ...flags], buildContext('/nowhere'));
}

// endregion | Helpers
