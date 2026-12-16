import { describe, expect, it } from 'vitest';

import { deriveDenyRules, type EntryPointClass, parseClassification } from '../deny-rules.ts';
import type { EntryPoint } from '../inventory.ts';

const DEPLOY: EntryPoint = {
  id: 'package:.:deploy',
  kind: 'package-script',
  source: 'package.json',
  name: 'deploy',
  command: 'vercel --prod',
  invocations: ['npm run deploy', 'pnpm deploy'],
};

const TEST: EntryPoint = { ...DEPLOY, id: 'package:.:test', name: 'test', invocations: ['npm run test'] };

describe(deriveDenyRules, () => {
  it('denies the baseline and every invocation of an entry point classified as risky', () => {
    const rules = deriveDenyRules(
      [DEPLOY, TEST],
      new Map<string, EntryPointClass>([
        [DEPLOY.id, 'deploy'],
        [TEST.id, 'none'],
      ]),
    );

    expect(rules).toContain('Bash(npm run deploy *)');
    expect(rules).toContain('Bash(pnpm deploy *)');
    expect(rules).toContain('Bash(git push *)');
    expect(rules).toContain('Bash(gh pr create *)');
    expect(rules).toContain('Bash(vercel *)');
    expect(rules).not.toContain('Bash(npm run test *)');
  });

  it('also denies the bare invocation of a prefix that contains a wildcard', () => {
    const script: EntryPoint = { ...DEPLOY, id: 'file:scripts/deploy.sh', invocations: ['bash *scripts/deploy.sh'] };

    const rules = deriveDenyRules([script], new Map([[script.id, 'deploy']]));

    expect(rules).toContain('Bash(bash *scripts/deploy.sh *)');
    expect(rules).toContain('Bash(bash *scripts/deploy.sh)');
    expect(rules).toContain('Bash(git * push)');
    expect(rules).not.toContain('Bash(git push)');
  });

  it('denies publishing a package or an image directly', () => {
    const rules = deriveDenyRules([], new Map());

    expect(rules).toContain('Bash(npm publish *)');
    expect(rules).toContain('Bash(docker push *)');
  });

  it('returns each rule once, sorted', () => {
    const rules = deriveDenyRules([DEPLOY, { ...DEPLOY, id: 'other' }], new Map([[DEPLOY.id, 'deploy']]));

    expect(rules).toStrictEqual([...new Set(rules)].toSorted());
  });
});

describe(parseClassification, () => {
  it('maps each entry point to its class', () => {
    const outcome = parseClassification(
      {
        entryPoints: [
          { id: DEPLOY.id, class: 'deploy' },
          { id: TEST.id, class: 'none' },
        ],
      },
      [DEPLOY, TEST],
    );

    expect(outcome).toStrictEqual({
      ok: true,
      classes: new Map([
        [DEPLOY.id, 'deploy'],
        [TEST.id, 'none'],
      ]),
    });
  });

  it('refuses a classification that leaves an entry point out', () => {
    const outcome = parseClassification({ entryPoints: [{ id: DEPLOY.id, class: 'deploy' }] }, [DEPLOY, TEST]);

    expect(outcome).toMatchObject({ ok: false, details: { missing: [TEST.id] } });
  });

  it.each([
    ['an unknown id', { id: 'package:.:gone', class: 'none' }],
    ['an unknown class', { id: DEPLOY.id, class: 'risky' }],
  ])('refuses %s', (_label, entry) => {
    expect(parseClassification({ entryPoints: [entry] }, [DEPLOY])).toMatchObject({
      ok: false,
      error: 'invalid-classification',
    });
  });
});
