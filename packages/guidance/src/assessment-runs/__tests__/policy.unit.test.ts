import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type AssessmentPolicy, discoverPolicies, expandProbeCommand, parsePolicy, resolveSignals } from '../policy.ts';

const POLICY: AssessmentPolicy = {
  kind: 'code-health',
  skill: 'assess-code-health',
  inventory: 'workspace-packages',
  signals: { churn: { threshold: 0.25, exclude: ['**/pnpm-lock.yaml'] }, age: { threshold: 180 } },
};

describe(parsePolicy, () => {
  it('accepts a valid policy', () => {
    expect(parsePolicy(JSON.stringify(POLICY))).toStrictEqual({ ok: true, policy: POLICY });
  });

  it('names each issue of an invalid policy', () => {
    const result = parsePolicy(JSON.stringify({ ...POLICY, inventory: 'all', signals: { churn: { threshold: 0 } } }));

    expect(result.ok ? '' : result.message).toMatch(/inventory.*signals\.churn\.threshold/s);
  });

  it('refuses a watched-files signal that does not declare the paths that it watches', () => {
    const result = parsePolicy(JSON.stringify({ ...POLICY, signals: { 'watched-files': { threshold: 1 } } }));

    expect(result.ok ? '' : result.message).toContain('signals.watched-files.include');
  });

  it('reports malformed JSON', () => {
    expect(parsePolicy('{').ok).toBe(false);
  });
});

describe('the policies that the library ships', () => {
  it('pass the policy schema, each naming the skill beside which it ships', () => {
    const { policies, warnings } = discoverPolicies(path.join(import.meta.dirname, '../../../content'));

    expect(warnings).toStrictEqual([]);
    expect(policies.map(({ policy }) => policy.kind)).toStrictEqual([
      'code-health',
      'security',
      'usability',
      'prose',
      'streamline',
    ]);
    for (const { policy, skillDir } of policies) expect(policy.skill).toBe(path.basename(skillDir));
  });
});

describe(discoverPolicies, () => {
  it('finds the policies under skills/*/, narrows by kind, and warns about an invalid file', () => {
    const harness = makeScratchDir('policies-');
    writePolicy(harness, 'assess-code-health', JSON.stringify(POLICY));
    writePolicy(harness, 'assess-security', JSON.stringify({ ...POLICY, kind: 'security', skill: 'assess-security' }));
    writePolicy(harness, 'broken', '{');
    mkdirSync(path.join(harness, 'skills', 'no-policy'));

    const all = discoverPolicies(harness);
    const narrowed = discoverPolicies(harness, 'security');

    expect(all.policies.map((found) => found.policy.kind)).toStrictEqual(['code-health', 'security']);
    expect(all.policies[0]?.skillDir).toBe(path.join(harness, 'skills', 'assess-code-health'));
    expect(all.warnings).toStrictEqual([
      { code: 'invalid-policy', message: expect.stringContaining(path.join('broken', 'assessment-policy.json')) },
    ]);
    expect(narrowed.policies.map((found) => found.policy.kind)).toStrictEqual(['security']);
  });

  it('returns nothing for a harness without a skills directory', () => {
    expect(discoverPolicies(makeScratchDir('policies-'))).toStrictEqual({ policies: [], warnings: [] });
  });
});

describe(resolveSignals, () => {
  it('replaces the threshold of the overridden kind and signal only', () => {
    const preferences = {
      assessment_records: { thresholds: { 'code-health': { churn: 0.5 }, security: { churn: 9 } } },
    };

    expect(resolveSignals(POLICY, preferences)).toStrictEqual({
      signals: { churn: { threshold: 0.5, exclude: ['**/pnpm-lock.yaml'] }, age: { threshold: 180, exclude: [] } },
      warnings: [],
    });
  });

  it('passes on the globs that a signal watches, whatever threshold the machine sets', () => {
    const policy: AssessmentPolicy = {
      ...POLICY,
      signals: { 'watched-files': { threshold: 1, include: ['**/pnpm-lock.yaml'] } },
    };
    const preferences = { assessment_records: { thresholds: { 'code-health': { 'watched-files': 3 } } } };

    expect(resolveSignals(policy, preferences).signals).toStrictEqual({
      'watched-files': { threshold: 3, include: ['**/pnpm-lock.yaml'], exclude: [] },
    });
  });

  it('warns about an override for an undeclared signal or with an invalid value', () => {
    const preferences = { assessment_records: { thresholds: { 'code-health': { size: 2, age: -1 } } } };

    const { signals, warnings } = resolveSignals(POLICY, preferences);

    expect(signals['age']?.threshold).toBe(180);
    expect(warnings).toStrictEqual([
      {
        code: 'unknown-threshold-signal',
        message:
          'assessment_records.thresholds.code-health.size names a signal that the code-health policy does not declare',
      },
      { code: 'invalid-threshold', message: 'assessment_records.thresholds.code-health.age must be a positive number' },
    ]);
  });
});

describe(expandProbeCommand, () => {
  it('expands {skill_dir} in every element', () => {
    expect(expandProbeCommand(['node', '{skill_dir}/probe.mjs', 'probe'], '/h/skills/x')).toStrictEqual([
      'node',
      '/h/skills/x/probe.mjs',
      'probe',
    ]);
  });
});

// region | Helpers

function writePolicy(harness: string, skill: string, text: string): void {
  mkdirSync(path.join(harness, 'skills', skill), { recursive: true });
  writeFileSync(path.join(harness, 'skills', skill, 'assessment-policy.json'), text);
}

// endregion | Helpers
