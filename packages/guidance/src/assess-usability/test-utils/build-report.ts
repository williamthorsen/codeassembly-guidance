import type { Report } from '../schema.ts';

type Finding = Report['findings'][number];

/** Builds a small valid report with two lenses, three use cases, and two groupings, and the given findings and records. */
export function buildReport(input: {
  findings: readonly (Partial<Finding> & Pick<Finding, 'id'>)[];
  records?: Report['records'];
}): Report {
  return {
    schema: 1,
    subject: {
      product: 'Sample page',
      target: 'sample.html',
      medium: 'browser',
      repository: 'example/sample',
      ticket: '#1',
      commit: 'abc1234',
      assessedOn: '2026-12-18',
      evidenceRoot: 'tickets/1/',
    },
    vocabulary: {
      effects: [
        { id: 'blocks', label: 'Blocks', definition: 'The user cannot complete the use case.' },
        { id: 'slows', label: 'Slows', definition: 'The user completes it with extra steps.' },
        { id: 'confuses', label: 'Confuses', definition: 'The user completes it unsure.' },
        { id: 'polish', label: 'Polish', definition: 'The product looks unfinished.' },
      ],
      kinds: [
        { id: 'bug', label: 'Bug', definition: 'Something fails.' },
        { id: 'flaw', label: 'Flaw', definition: 'It works, but it hinders the user.' },
      ],
      reach: 'The number of use cases in whose flow the finding was reported.',
    },
    lenses: [
      { id: 'NR', name: 'New reviewer' },
      { id: 'WR', name: 'Working reviewer' },
    ],
    useCases: [
      { id: 'NR-1', lens: 'NR', title: 'Read the page', outcome: 'failed' },
      { id: 'NR-2', lens: 'NR', title: 'Find a row', outcome: 'friction' },
      { id: 'WR-1', lens: 'WR', title: 'Reply', outcome: 'completed' },
    ],
    findings: input.findings.map((finding) => ({
      effect: 'slows',
      kind: 'flaw',
      area: 'Header',
      title: `Finding ${finding.id}`,
      where: 'The header',
      observed: 'Something',
      expected: 'Something else',
      sources: ['NR1'],
      useCases: [],
      evidence: [],
      ...finding,
    })),
    groupings: [
      { id: 'G1', title: 'First change' },
      { id: 'G2', title: 'Second change' },
    ],
    ideas: [{ id: 'I1', lens: 'WR', relates: [], text: 'An idea' }],
    unknowns: [],
    method: 'Two lenses walked the page.',
    records: input.records ?? [],
  };
}
