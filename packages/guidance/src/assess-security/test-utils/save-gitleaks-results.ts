import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { updateRunRecord } from '../run-record.ts';

/** Saves gitleaks results with the given locations and records them in the run record's baseline. */
export function saveGitleaksResults(
  runDir: string,
  locations: { file: string; startLine: number; endLine: number; detail: string | null; rule?: string }[],
): void {
  const results = locations.map((location, index) => ({
    id: `gitleaks-${String(index + 1).padStart(2, '0')}`,
    tool: 'gitleaks',
    rule: 'generic-api-key',
    commit: null,
    reference: null,
    severity: null,
    disposition: 'lead',
    reason: null,
    ...location,
  }));
  mkdirSync(path.join(runDir, 'baseline'), { recursive: true });
  writeFileSync(path.join(runDir, 'baseline', 'gitleaks.json'), JSON.stringify({ tool: 'gitleaks', results }));
  updateRunRecord(runDir, (record) => ({
    ...record,
    baseline: {
      tools: [
        {
          name: 'gitleaks',
          version: '8.0.0',
          route: 'local',
          commands: ['gitleaks dir'],
          status: 'ran',
          reason: null,
          detail: null,
          counts: { results: results.length },
          output: 'baseline/gitleaks.json',
        },
      ],
    },
  }));
}
