import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { readChainStatus } from '../chain-status.ts';
import { runCli } from '../cli.ts';
import { ADDED_FINDING, ADDING_REVIEWER, buildAddedRefutation, runAdd } from '../test-utils/build-added-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  buildFindingTextEntry,
  buildQueuedRetest,
  buildSealedRetest,
  CARRIED_M02,
  CONFIRMING_RECOMMENDATIONS,
  FIXED_RULINGS,
  M03_APPROVED,
  OPEN_RULINGS,
  requeue,
} from '../test-utils/build-match-retest.ts';
import { writeRecommendations } from '../test-utils/build-recommended-run.ts';
import { buildCoveringThemes, buildDocumentFacts, buildReportNotes } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';

/** The client's decision of an acceptance entry, without its finding and severity. */
const ACCEPTED = { decision: 'accepted', decidedBy: 'Client CISO', decidedOn: '2026-12-01' };

/** Matches a severity that an earlier run rated high. */
const high: unknown = expect.objectContaining({ severity: 'high' });

describe('report in a retest', () => {
  it('names each finding by its ID in the chain, with its status, earlier severity, and regression', () => {
    const result = report(buildSealedRetest());

    expect(result).toMatchObject({
      ok: true,
      findings: [
        { id: 'M02', followUp: { status: 'open', regressed: false, earlierSeverity: high } },
        {
          id: 'M01',
          followUp: {
            status: 'open',
            regressed: true,
            earlierSeverity: high,
            reason: 'The owner check is missing again.',
            observedByLens: true,
          },
        },
        { id: 'M03', followUp: { status: 'not-retested', regressed: false, earlierSeverity: high } },
        {
          id: 'M06',
          followUp: { status: 'open', regressed: false, earlierSeverity: null, reason: null, observedByLens: true },
        },
      ],
      resolved: [{ id: 'M04', status: 'duplicate-of' }],
    });
  });

  it("keeps a carried finding's carried attack path and fix as evidence, shows its approved text, and its origin", () => {
    const runDir = buildSealedRetest();

    const result = report(runDir);

    expect(result).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M02',
          label: 'OWASP Top 10:2025',
          entry: 'A05',
          severity: 'critical',
          sources: [{ reference: 'M02', attackPath: CARRIED_M02.attackPath, fix: CARRIED_M02.fix }],
          followUp: expect.objectContaining({
            observedByLens: false,
            origin: {
              commit: 'a'.repeat(40),
              file: 'app/db.ts',
              startLine: 3,
              endLine: null,
              locations: [{ file: 'app/db.ts', startLine: 3, endLine: null }],
            },
          }),
        }),
      ]),
    });
    const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    const { attackPath, fix } = buildFindingTextEntry('M08');
    expect(rendered).toContain(`**Attack path**:\n\n${attackPath}`);
    expect(rendered).toContain(`**Fix**:\n\n${fix}`);
    expect(rendered).not.toContain(CARRIED_M02.attackPath);
  });

  it('builds a finding that was not retested from its origin evidence, at its last known severity', () => {
    const result = report(buildSealedRetest());

    expect(result).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M03',
          severity: 'high',
          likelihood: 2,
          impact: 3,
          file: 'app/gone.ts',
          sources: [expect.objectContaining({ reference: 'M03' })],
          followUp: expect.objectContaining({ reason: 'app/gone.ts was deleted.', observedByLens: false }),
        }),
      ]),
    });
  });

  it("renders a finding that was not retested under an earlier run's text without a weakness", () => {
    const approved = { M02: { weakness: undefined }, M03: { weakness: undefined } };
    const result = report(buildSealedRetest(OPEN_RULINGS, { approved }));

    expect(result).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([
        expect.objectContaining({ id: 'M03', text: expect.not.objectContaining({ weakness: expect.anything() }) }),
      ]),
    });
  });

  it('lists the fixed and duplicate findings apart, outside the risk matrix', () => {
    const result = report(buildSealedRetest(FIXED_RULINGS));

    expect(result).toMatchObject({
      findings: [{ id: 'M03' }, { id: 'M06' }],
      resolved: [
        { id: 'M01', status: 'fixed', earlierSeverity: high, setByThisRun: true },
        {
          id: 'M02',
          status: 'fixed',
          earlierSeverity: expect.objectContaining({ severity: 'high' }),
          reviewer: 'Ada',
          setByThisRun: true,
        },
        { id: 'M04', status: 'duplicate-of', duplicateOf: 'M02', earlierSeverity: high, setByThisRun: false },
      ],
    });
    const matrix = JSON.stringify(result.ok ? result['matrix'] : null);
    expect(matrix).toContain('M03');
    expect(matrix).toContain('M06');
    expect(matrix).not.toMatch(/M0[1247]/);
  });

  it('leaves a rejected row that a follow-up cites out of the rows rejected in review', () => {
    const result = report(buildSealedRetest(FIXED_RULINGS));

    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result.ok ? result['others'] : null)).not.toMatch(/M0[78]/);
  });

  it('takes the open questions by finding ID', () => {
    const question = { id: 'Q01', question: 'Is the route public?', effect: 'Lower when it is not.' };

    const byRow = report(buildSealedRetest(), {
      questions: [{ ...question, findings: ['M08'] }],
      ratingRule: 'Rated as public.',
    });
    const byFinding = report(buildSealedRetest(), {
      questions: [{ ...question, findings: ['M02'] }],
      ratingRule: 'Rated as public.',
    });

    expect(byRow).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining('M08') });
    expect(byFinding).toMatchObject({
      findings: expect.arrayContaining([expect.objectContaining({ id: 'M02', questions: ['Q01'] })]),
    });
  });

  it('states each status and severity pair in the summary, the resolved findings after those that count', () => {
    const runDir = buildSealedRetest();

    report(runDir);

    expect(readSummaryRows(runDir)).toEqual([
      '| M02: M08 for the client | OWASP Top 10:2025 A05: Injection | open | high (L2×I3) → critical (L3×I3) | app/db.ts:3 |',
      '| M01: M07 for the client | OWASP Top 10:2025 A01: Broken Access Control | open (regression) | high (L2×I3) → high (L2×I3) | app/server.ts:10-12 |',
      '| M03: M03 for the client | SQL injection in the search query A03 | not retested | high (L2×I3) → high (L2×I3) | `app/gone.ts:1` at `aaaaaaaaaaaa` |',
      '| M06: M06 for the client | OWASP Top 10:2025 A05: Injection | open | — → medium (L2×I2) | app/db.ts:3 |',
      '| M04: M04 for the client | SQL injection in the search query A03 | duplicate of M02 | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
    ]);
  });

  it('says that no lens observed a carried finding again, and gives its location at its origin commit', () => {
    const runDir = buildSealedRetest();

    report(runDir);

    const entry = readEntry(runDir, 'M02');
    expect(entry).toContain('- **Status**: open\n- **Severity**: high (L2×I3) → critical (L3×I3)');
    expect(entry).toContain('- **Location**: `app/db.ts:3`');
    expect(entry).toContain('- **Location at its origin commit**: `app/db.ts:3` at `aaaaaaaaaaaa`');
    expect(entry).toContain('**Not observed again**: No lens reported this flaw in this retest.');
    expect(readEntry(runDir, 'M01')).toContain('- **Status**: open (regression)\n- **Severity**: high (L2×I3) → high');
    expect(readEntry(runDir, 'M06')).not.toContain('origin commit');
  });

  it("gives a finding that was not retested the reason, its origin commit's location, and the earlier run's text", () => {
    const runDir = buildSealedRetest();

    report(runDir);

    const entry = readEntry(runDir, 'M03');
    expect(entry).toContain('- **Status**: not retested');
    expect(entry).toContain('- **Location at its origin commit**: `app/gone.ts:1` at `aaaaaaaaaaaa`');
    expect(entry).not.toContain('- **Location**:');
    expect(entry).toContain(
      '**Not retested**: app/gone.ts was deleted. The description, the attack path, and the fix are those that the reviewer last approved.',
    );
    const { title, description, attackPath, fix } = buildFindingTextEntry('M03');
    expect(entry.startsWith(`${title}\n`)).toBe(true);
    expect(entry).toContain(`**Description**: ${description}`);
    expect(entry).toContain(`**Attack path**:\n\n${attackPath}`);
    expect(entry).toContain(`**Fix**:\n\n${fix}`);
    expect(entry).not.toContain('A user submits a crafted search term.');
  });

  it('gives a finding that was not retested its lens wording when no earlier run approved a text for it', () => {
    const runDir = buildSealedRetest(OPEN_RULINGS, { earlierTexts: false });

    expect(report(runDir)).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([expect.objectContaining({ id: 'M03', text: null })]),
    });

    const entry = readEntry(runDir, 'M03');
    expect(entry).toContain('The description, the attack path, and the fix are those of the origin commit.');
    expect(entry).toContain('A user submits a crafted search term.');
    expect(entry).toContain('Pass the term as a bound parameter.');
  });

  it('gives a finding that was not retested every location at its origin commit, and its first in the summary', () => {
    const runDir = buildSealedRetest(OPEN_RULINGS, {
      m03Locations: [
        { file: 'app/gone.ts', startLine: 1, endLine: null, sources: [] },
        { file: 'app/old.ts', startLine: 7, endLine: 9, sources: [] },
      ],
    });

    report(runDir);

    expect(readEntry(runDir, 'M03')).toContain(
      '- **Location at its origin commit**: `app/gone.ts:1`; `app/old.ts:7-9` at `aaaaaaaaaaaa`',
    );
    expect(readFileSync(path.join(runDir, 'report.md'), 'utf8')).toContain('`app/gone.ts:1 (+1)` at `aaaaaaaaaaaa`');
  });

  it('gives a finding the locations and the weakness that the client was given, in place of the evidence', () => {
    const runDir = buildSealedRetest(OPEN_RULINGS, { approved: { M03: M03_APPROVED } });

    expect(report(runDir)).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M03',
          file: 'app/gone.ts',
          startLine: 2,
          references: expect.arrayContaining(['CWE-89: SQL Injection']),
          followUp: expect.objectContaining({
            origin: expect.objectContaining({ locations: M03_APPROVED.locations }),
          }),
        }),
      ]),
    });
    const entry = readEntry(runDir, 'M03');
    expect(entry).toContain('`app/gone.ts:2-4`; `app/legacy.ts:8` at `aaaaaaaaaaaa`');
    expect(entry).toContain('CWE-89: SQL Injection');
  });

  it('keeps the locations that the client was given for an open finding whose text this run recorded', () => {
    const approved = [
      { file: 'app/server.ts', startLine: 10, endLine: 14 },
      { file: 'app/routes.ts', startLine: 5, endLine: null },
    ];
    const runDir = buildSealedRetest(OPEN_RULINGS, { approved: { M01: { locations: approved } } });

    expect(report(runDir)).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M01',
          text: expect.objectContaining({ title: 'M07 for the client' }),
          followUp: expect.objectContaining({
            status: 'open',
            origin: expect.objectContaining({ locations: approved }),
          }),
        }),
      ]),
    });
  });

  it("gives each finding that the run resolved a short entry with the reviewer's reason, and no other one", () => {
    const runDir = buildSealedRetest(FIXED_RULINGS);

    report(runDir);

    const entry = readEntry(runDir, 'M02');
    expect(entry).toContain('- **Status**: fixed\n- **Severity**: high (L2×I3) → —');
    expect(entry).toContain("**Reviewer's reason**: The query binds its parameter.");
    expect(entry).not.toContain('**Attack path**');
    expect(readFileSync(path.join(runDir, 'report.md'), 'utf8')).not.toContain('### M04');
    expect(readSummaryRows(runDir).slice(-3)).toEqual([
      '| M01: M01 for the client | SQL injection in the search query A03 | fixed | high (L2×I3) → — | `app/server.ts:10-12` at `aaaaaaaaaaaa` |',
      '| M02: M02 for the client | SQL injection in the search query A03 | fixed | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
      '| M04: M04 for the client | SQL injection in the search query A03 | duplicate of M02 | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
    ]);
  });

  it('states the status and the severity pair in the condensed findings', () => {
    const runDir = buildSealedRetest(FIXED_RULINGS);

    expect(report(runDir, {}, writeCondensedTemplate(runDir))).toMatchObject({ ok: true });

    const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(rendered).toContain(
      '- **M03** M03 for the client, not retested, high (L2×I3) → high (L2×I3), `app/gone.ts:1` at `aaaaaaaaaaaa`:',
    );
    expect(rendered).toContain('- **M06** M06 for the client, open, — → medium (L2×I2), `app/db.ts:3`:');
    expect(rendered).toContain('- **M02** M02 for the client, fixed, high (L2×I3) → —: The query binds its parameter.');
  });

  it('shows a held acceptance as risk accepted and a stale one beside the status, both still counted as risk', () => {
    const runDir = buildSealedRetest({
      ...OPEN_RULINGS,
      acceptances: [
        { finding: 'M02', ...ACCEPTED, severity: 'high' },
        { finding: 'M03', ...ACCEPTED, severity: 'high' },
      ],
    });

    const result = report(runDir);

    expect(result).toMatchObject({
      ok: true,
      findings: [
        { id: 'M02', followUp: { status: 'open', acceptance: { state: 'stale', severity: 'high', draft: false } } },
        { id: 'M01', followUp: { acceptance: null } },
        { id: 'M03', followUp: { status: 'not-retested', acceptance: { state: 'held', severity: 'high' } } },
        { id: 'M06', followUp: { acceptance: null } },
      ],
    });
    expect(readSummaryRows(runDir).map((row) => row.split(' | ', 3)[2])).toEqual([
      'open, risk acceptance stale',
      'open (regression)',
      'risk accepted (not retested)',
      'open',
      'duplicate of M02',
    ]);
    expect(readEntry(runDir, 'M02')).toContain(
      '- **Status**: open, risk acceptance stale\n- **Risk acceptance**: accepted at high by Client CISO on 2026-12-01; stale, because the finding is now critical\n',
    );
    expect(readEntry(runDir, 'M03')).toContain(
      '- **Status**: risk accepted (not retested)\n- **Risk acceptance**: accepted at high by Client CISO on 2026-12-01\n',
    );
    expect(readEntry(runDir, 'M01')).not.toContain('Risk acceptance');
  });

  it('states a held acceptance as the status in the condensed findings', () => {
    const acceptances = [{ finding: 'M03', ...ACCEPTED, severity: 'high' }];
    const runDir = buildSealedRetest({ ...FIXED_RULINGS, acceptances });

    expect(report(runDir, {}, writeCondensedTemplate(runDir))).toMatchObject({ ok: true });

    expect(readFileSync(path.join(runDir, 'report.md'), 'utf8')).toContain(
      '- **M03** M03 for the client, risk accepted (not retested), high (L2×I3) → high (L2×I3), `app/gone.ts:1` at `aaaaaaaaaaaa`:',
    );
  });

  it('leaves the risk matrix and the findings as they are without the acceptance', () => {
    const accepted = report(
      buildSealedRetest({ ...OPEN_RULINGS, acceptances: [{ finding: 'M02', ...ACCEPTED, severity: 'critical' }] }),
    );
    const plain = report(buildSealedRetest());

    expect(accepted).toMatchObject({
      findings: [{ id: 'M02', followUp: { acceptance: { state: 'held' } } }, {}, {}, {}],
    });
    expect(accepted['matrix']).toEqual(plain['matrix']);
    expect(listIds(accepted['findings'])).toEqual(listIds(plain['findings']));
    expect(listIds(accepted['resolved'])).toEqual(listIds(plain['resolved']));
  });

  it("lists a consolidated observation's locations under the earlier finding that absorbs it, and no finding for it", () => {
    const runDir = buildSealedRetest({
      ...OPEN_RULINGS,
      items: [
        { row: 'M06', disposition: 'consolidated', into: ['M07'], reason: 'The same flaw as M07.' },
        { row: 'M07', disposition: 'confirmed', reason: 'It holds.' },
        { row: 'M08', disposition: 'confirmed', reason: 'It holds.' },
      ],
    });

    const result = report(runDir);

    expect(result).toMatchObject({ ok: true });
    expect(listIds(result['findings'])).not.toContain('M06');
    expect(readEntry(runDir, 'M01')).toContain(
      '- **Locations**: `app/server.ts:10-12` (top10/F01); `app/db.ts:3` (top10/F02)',
    );
  });

  it('refuses an unsealed retest, and writes nothing', () => {
    const runDir = buildQueuedRetest();
    writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', ...OPEN_RULINGS }));

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'unsealed-run' });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });
});

describe('report in a retest with an added finding', () => {
  it('states in its entry that the reviewer raised it, and keeps the reviewer in the minted evidence', () => {
    const runDir = buildSealedAddedRetest();

    const result = report(runDir);

    expect(result).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([expect.objectContaining({ id: 'M09', addedBy: ADDING_REVIEWER })]),
    });
    expect(readEntry(runDir, 'M09')).toContain(`- **Origin**: Raised in review by ${ADDING_REVIEWER}`);
    expect(readEntry(runDir, 'M06')).not.toContain('**Origin**');
    expect(readSummaryRows(runDir).join('\n')).not.toContain(ADDING_REVIEWER);
    const seal = readFileSync(path.join(runDir, 'records.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('"type":"seal"'));
    expect(seal.join('')).toContain(`"addedBy":"${ADDING_REVIEWER}"`);
  });
});

// region | Helpers

/**
 * Builds `buildQueuedRetest`'s retest with `ADDED_FINDING` added as M09, refuted, recommended, and challenged with
 * every other finding row, confirms every item, and seals it.
 */
function buildSealedAddedRetest(): string {
  const runDir = buildQueuedRetest();
  const context = buildContext('/nowhere');
  const added = runAdd(runDir, { reviewer: ADDING_REVIEWER, findings: [ADDED_FINDING] });
  if (!added.ok) throw new Error(`add failed: ${added.message}`);
  writeFileSync(
    path.join(runDir, 'additions', 'refutation-01.json'),
    JSON.stringify({ items: [buildAddedRefutation('M09')] }),
  );
  writeRecommendations(runDir, [
    ...CONFIRMING_RECOMMENDATIONS,
    { row: 'M09', disposition: 'confirmed', reason: 'The export leaks across tenants.' },
  ]);
  requeue(runDir);
  const batched = runCli(['challenge-input', '--run-dir', runDir], context);
  if (!batched.ok) throw new Error(`challenge-input failed: ${batched.message}`);
  const challenges = ['M06', 'M07', 'M08', 'M09'].map((row) => ({
    row,
    verdict: 'agree',
    argument: 'The flaw holds.',
    evidence: ['app/db.ts:3'],
  }));
  writeFileSync(path.join(runDir, 'challenges', 'challenge-01.json'), JSON.stringify({ items: challenges }));
  requeue(runDir);
  const items = [...OPEN_RULINGS.items, { row: 'M09', disposition: 'confirmed', reason: 'It holds.' }];
  writeFileSync(
    path.join(runDir, 'dispositions.json'),
    JSON.stringify({ reviewer: 'Ada', items, followUps: OPEN_RULINGS.followUps }),
  );
  const texts = ['M06', 'M07', 'M08', 'M09'].map((row) => buildFindingTextEntry(row));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
  for (const command of ['rule', 'seal']) {
    const result = runCli([command, '--run-dir', runDir], context);
    if (!result.ok) throw new Error(`${command} failed: ${result.message}`);
  }
  return runDir;
}

type CliResult = ReturnType<typeof runCli>;

/** Returns the IDs of a result's findings, in their order. */
function listIds(findings: unknown): string[] {
  return z
    .array(z.looseObject({ id: z.string() }))
    .parse(findings)
    .map(({ id }) => id);
}

/** Returns the rendered report's full entry of a finding: the text from its heading to the next heading. */
function readEntry(runDir: string, id: string): string {
  const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const [, rest = ''] = rendered.split(`\n### ${id}: `);
  return rest.split(/\n##+ /, 1)[0] ?? '';
}

/** Returns the rows of the rendered report's summary of findings, without the table's header. */
function readSummaryRows(runDir: string): string[] {
  const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const [, rest = ''] = rendered.split('\n## Summary of findings\n', 2);
  return (rest.split('\n## ', 1)[0] ?? '').split('\n').filter((line) => /^\| M\d/.test(line));
}

/** Writes a template with the condensed and the full detailed findings into the run, and returns its path. */
function writeCondensedTemplate(runDir: string): string {
  const template = path.join(runDir, 'report-template.md');
  writeFileSync(
    template,
    [
      '---',
      'variant: default',
      '---',
      '',
      '# Findings',
      '',
      '<!-- report:detailed-findings condensed -->',
      '',
      '## Full findings',
      '',
      '<!-- report:detailed-findings -->',
    ].join('\n'),
  );
  return template;
}

/** Lists the chain's findings that count as current risk: the open ones and those not retested. */
function listCurrentFindings(runDir: string): string[] {
  return readChainStatus(runDir)
    .findings.filter(({ status }) => status === 'open' || status === 'not-retested')
    .map(({ finding }) => finding);
}

/** Writes the report notes, with any field replaced, and runs `report` through a template, by default the default. */
function report(
  runDir: string,
  notes: Parameters<typeof buildReportNotes>[0] = {},
  template = resolveReportTemplate('default'),
): CliResult {
  const themes = buildCoveringThemes(listCurrentFindings(runDir));
  writeFileSync(
    path.join(runDir, 'report-notes.json'),
    JSON.stringify(buildReportNotes({ themes, document: buildDocumentFacts(), ...notes })),
  );
  return runCli(
    ['report', '--run-dir', runDir, '--template', template, '--brief', BRIEF_FILE],
    buildContext('/nowhere'),
  );
}

// endregion | Helpers
