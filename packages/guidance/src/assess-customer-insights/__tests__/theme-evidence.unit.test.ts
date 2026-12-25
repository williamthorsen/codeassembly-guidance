import { rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { mergeFindings } from '../merge.ts';
import { getFileSourceDir } from '../run-files.ts';
import { SOURCE_ID } from '../test-utils/prepared-source.ts';
import {
  buildAnswer,
  buildQuestion,
  buildThemeEvidence,
  makeRunDir,
  WINDOW,
  writeRound,
} from '../test-utils/run-fixture.ts';
import { buildThemeFinding, makeThemedRun } from '../test-utils/themes-fixture.ts';
import { describeCitedTheme, listThemeSources, resolveThemeEvidence } from '../theme-evidence.ts';

describe(resolveThemeEvidence, () => {
  it("resolves a cited theme to its count and the theme file's customer conversations", () => {
    const runDir = makeThemedRun([]);

    const theme = resolveThemeEvidence(runDir, 'PN-F01', buildThemeEvidence());

    expect(theme).toMatchObject({
      name: 'Invoice errors',
      area: 'billing',
      conversations: 12,
      customerConversations: 48,
    });
  });

  it('refuses a theme that the theme file does not contain', () => {
    const runDir = makeThemedRun([]);

    expect(() => resolveThemeEvidence(runDir, 'PN-F01', buildThemeEvidence({ theme: 'T09' }))).toThrow(
      expect.objectContaining({ code: 'unknown-theme' }),
    );
  });

  it('refuses an excerpt that differs from the checked one, without printing it', () => {
    const runDir = makeThemedRun([]);
    const evidence = buildThemeEvidence({ excerpts: [{ conversation: 'C0001', text: 'shows the wrong total!' }] });

    expect(() => resolveThemeEvidence(runDir, 'PN-F01', evidence)).toThrow(
      expect.objectContaining({ code: 'unknown-excerpt', message: expect.not.stringContaining('wrong total') }),
    );
  });

  it("refuses an excerpt quoted for another theme's conversation", () => {
    const runDir = makeThemedRun([]);
    const evidence = buildThemeEvidence({ excerpts: [{ conversation: 'C0003', text: 'please add a dark theme' }] });

    expect(() => resolveThemeEvidence(runDir, 'PN-F01', evidence)).toThrow(
      expect.objectContaining({ code: 'unknown-excerpt' }),
    );
  });

  it('refuses a source without a theme file', () => {
    const runDir = makeThemedRun([]);
    rmSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json'));

    expect(() => resolveThemeEvidence(runDir, 'PN-F01', buildThemeEvidence())).toThrow(
      expect.objectContaining({ code: 'missing-themes' }),
    );
  });
});

describe(describeCitedTheme, () => {
  it('states the count against the customer conversations, not the sample', () => {
    const runDir = makeThemedRun([]);

    expect(describeCitedTheme(resolveThemeEvidence(runDir, 'PN-F01', buildThemeEvidence()))).toBe(
      'Invoice errors (intercom T01): 12 of 48 customer conversations (25%)',
    );
  });
});

describe(listThemeSources, () => {
  it('lists the file sources that have a theme file', () => {
    expect(listThemeSources(makeThemedRun([]))).toEqual([SOURCE_ID]);
    expect(listThemeSources(makeRunDir())).toEqual([]);
  });
});

describe('mergeFindings with theme evidence', () => {
  it('merges a finding that cites a theme, and one that also cites a figure', () => {
    const question = buildQuestion();
    const mixed = buildThemeFinding({
      id: 'PN-F02',
      metric: { name: 'paying customers with a wrong invoice', counts: 'customers', window: WINDOW, value: '12' },
      evidence: [buildThemeEvidence(), { source: 'billing', question: question.id, figure: 'paying' }],
    });
    const runDir = makeThemedRun([buildThemeFinding(), mixed]);
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });

    expect(mergeFindings({ runDir, joins: [] }).map((finding) => finding.id)).toEqual(['PN-F01', 'PN-F02']);
  });

  it('refuses a finding that quotes an excerpt which the theme file does not contain', () => {
    const evidence = buildThemeEvidence({ excerpts: [{ conversation: 'C0002', text: 'my client Dana cannot pay' }] });
    const runDir = makeThemedRun([buildThemeFinding({ evidence: [evidence] })]);

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(expect.objectContaining({ code: 'unknown-excerpt' }));
  });

  it('refuses a finding that cites only themes and counts customers', () => {
    const metric = {
      name: 'customers with a wrong invoice',
      counts: 'customers' as const,
      window: WINDOW,
      value: '12',
    };
    const runDir = makeThemedRun([buildThemeFinding({ metric })]);

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(expect.objectContaining({ code: 'counts-mismatch' }));
  });

  it('refuses a claim that contains an email, naming the field and the class without the address', () => {
    const runDir = makeThemedRun([buildThemeFinding({ claim: 'The customer marigold@example.org reports it.' })]);

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({ code: 'personal-data', message: 'PN-F01 claim matches the personal-data class email' }),
    );
  });

  it('refuses a meaning that contains an email', () => {
    const runDir = makeThemedRun([buildThemeFinding({ meaning: 'The customer marigold@example.org reports it.' })]);

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({
        code: 'personal-data',
        message: 'PN-F01 meaning matches the personal-data class email',
      }),
    );
  });

  it('accepts a claim that states a date range and counts', () => {
    const claim = 'From 2026-01-01 to 2026-06-30, 412 of 2350 conversations (17.5%) report a wrong invoice total.';
    const runDir = makeThemedRun([buildThemeFinding({ claim })]);

    expect(mergeFindings({ runDir, joins: [] })).toHaveLength(1);
  });
});
