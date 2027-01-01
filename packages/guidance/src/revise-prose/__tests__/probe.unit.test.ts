import { describe, expect, it } from 'vitest';

import { parseProbeOutput, type ProbeOutput } from '../../assessment-runs/probe-schema.ts';
import { type ReadFile, runProbe } from '../probe.ts';

const SKILL_DOC = '/harness/skills/revise-prose/SKILL.md';
const DOCUMENT = [
  '<!-- unit-version: plain-speech 9 -->',
  '<!-- rulebook:williamthorsen-writing-preferences -->',
  '<!-- rulebook-version: 14 -->',
  '<!-- rule: so 1 -->',
  '<!-- rule: where 2 -->',
  '<!-- /rulebook:williamthorsen-writing-preferences -->',
].join('\n');
const REQUEST = {
  repositoryPath: '/clones/repo',
  repository: 'owner/repo',
  kind: 'prose',
  scopes: [],
  signals: { 'rule-versions': { threshold: 1, exclude: [] }, age: { threshold: 90, exclude: [] } },
};
const CURRENT_RECORD = [
  'rules:',
  ...coverage('plain-speech', '9', '2026-12-20'),
  ...coverage('so', '1', '2026-12-27'),
  ...coverage('where', '2', '2026-12-22'),
  'rejections: []',
].join('\n');

describe(runProbe, () => {
  it('reports no scopes for a clone without a sweep record', () => {
    const output = expectOutput(probe({}));

    expect(output.scopes).toStrictEqual([]);
    expect(output.warnings).toStrictEqual([]);
  });

  it('reports a current record as `.`, not behind on any rule, last run at its newest sweep', () => {
    const output = expectOutput(probe({ '/clones/repo/.agents/revise-prose.yaml': CURRENT_RECORD }));

    expect(output.scopes).toStrictEqual([
      {
        scope: '.',
        exists: true,
        lastRun: { time: '2026-12-27' },
        signals: {
          age: { value: null, detail: 'the revise-prose probe does not measure age' },
          'rule-versions': { value: 0 },
        },
      },
    ]);
  });

  it('counts a rule at an older sweep version and a rule that the record lacks, naming both', () => {
    const behind = [
      'rules:',
      ...coverage('plain-speech', '9', '2026-12-20'),
      ...coverage('where', '1', '2026-12-22'),
      'rejections: []',
    ].join('\n');

    const output = expectOutput(probe({ '/clones/repo/.agents/revise-prose.yaml': behind }));

    expect(output.scopes[0]?.signals['rule-versions']).toStrictEqual({ value: 2, detail: 'so, where' });
  });

  it('reports a record that does not parse as a warning, without any scope', () => {
    const output = expectOutput(probe({ '/clones/repo/.agents/revise-prose.yaml': 'rules: [not, a, map]\n' }));

    expect(output.scopes).toStrictEqual([]);
    expect(output.warnings).toMatchObject([{ code: 'record-unparseable', scope: '.' }]);
  });

  it('fails with exit 2 on a missing --skill-doc or an invalid request, and with exit 1 on an unreadable document', () => {
    const readFile: ReadFile = () => undefined;

    expect(runProbe({ argv: [], stdinText: JSON.stringify(REQUEST), readFile })).toMatchObject({
      kind: 'failure',
      exitCode: 2,
      message: expect.stringContaining('--skill-doc'),
    });
    expect(runProbe({ argv: ['--skill-doc', SKILL_DOC], stdinText: 'not json', readFile })).toMatchObject({
      kind: 'failure',
      exitCode: 2,
    });
    expect(runProbe({ argv: ['--skill-doc', SKILL_DOC], stdinText: '{"kind":"prose"}', readFile })).toMatchObject({
      kind: 'failure',
      exitCode: 2,
      message: expect.stringContaining('repositoryPath'),
    });
    expect(runProbe({ argv: ['--skill-doc', SKILL_DOC], stdinText: JSON.stringify(REQUEST), readFile })).toMatchObject({
      kind: 'failure',
      exitCode: 1,
      message: expect.stringContaining(SKILL_DOC),
    });
  });

  it('prints its help under --help and -h', () => {
    const readFile: ReadFile = () => undefined;

    expect(runProbe({ argv: ['--help'], stdinText: '', readFile })).toMatchObject({
      kind: 'help',
      text: expect.stringContaining('--skill-doc <path>'),
    });
    expect(runProbe({ argv: ['-h'], stdinText: '', readFile }).kind).toBe('help');
  });
});

// region | Helpers

/** Lists the YAML lines of one rule's coverage in a record. */
function coverage(rule: string, version: string, sweptAt: string): string[] {
  return [
    `  ${rule}:`,
    `    version: '${version}'`,
    `    swept-at: ${sweptAt}`,
    '    detected: true',
    '    roots: [.]',
  ];
}

/** Returns the output of a probe result, after checking that it conforms to the ledger's probe schema. */
function expectOutput(result: ReturnType<typeof runProbe>): ProbeOutput {
  if (result.kind !== 'output') throw new Error(`expected an output, got ${JSON.stringify(result)}`);
  expect(parseProbeOutput(result.output)).toStrictEqual({ ok: true, output: result.output });
  return result.output;
}

/** Runs the probe over the standard request with the skill document and `files` readable. */
function probe(files: Record<string, string>): ReturnType<typeof runProbe> {
  const readable: Record<string, string> = { [SKILL_DOC]: DOCUMENT, ...files };
  return runProbe({
    argv: ['--skill-doc', SKILL_DOC],
    stdinText: JSON.stringify(REQUEST),
    readFile: (file) => readable[file],
  });
}

// endregion | Helpers
