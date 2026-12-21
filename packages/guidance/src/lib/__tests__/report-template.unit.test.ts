import { describe, expect, it } from 'vitest';

import { listTemplateBlocks, parseReportTemplate, renderTemplate, type TemplateSpec } from '../report-template.ts';

class SpecError extends Error {}

const FILE = 'template.md';

const SPEC: TemplateSpec<'intro' | 'findings', 'only'> = {
  blocks: ['intro', 'findings'],
  condensable: new Set(),
  variants: ['only'],
  requireFullAfterCondensed: null,
  fail: (message) => new SpecError(message),
};

describe(parseReportTemplate, () => {
  it('reads a template without frontmatter as the first variant of the spec', () => {
    const template = parseReportTemplate(SPEC, '# Report\n<!-- report:intro -->\n', FILE);

    expect(template.variant).toBe('only');
    expect(listTemplateBlocks(template)).toEqual(['intro']);
  });

  it('fails through the spec on a block that the spec does not name', () => {
    expect(() => parseReportTemplate(SPEC, '<!-- report:header -->\n', FILE)).toThrow(SpecError);
  });

  it('fails on a condensed form of a block that the spec does not make condensable', () => {
    expect(() => parseReportTemplate(SPEC, '<!-- report:findings condensed -->\n', FILE)).toThrow(
      'template.md: "findings" has no condensed form',
    );
  });

  it("names the spec's variants when the frontmatter names another", () => {
    expect(() => parseReportTemplate(SPEC, '---\nvariant: interim\n---\n', FILE)).toThrow('variant (only)');
  });

  it('does not require a full form after a condensed one when the spec names no such block', () => {
    const spec = { ...SPEC, condensable: new Set(['findings'] as const) };

    expect(() => parseReportTemplate(spec, '<!-- report:findings condensed -->\n', FILE)).not.toThrow();
  });

  it('requires the full form after the condensed form of the block that the spec names', () => {
    const spec = {
      ...SPEC,
      condensable: new Set(['findings'] as const),
      requireFullAfterCondensed: 'findings' as const,
    };

    expect(() => parseReportTemplate(spec, '<!-- report:findings condensed -->\n', FILE)).toThrow(
      'without a full "findings" after it',
    );
  });
});

describe(renderTemplate, () => {
  it('fills each directive and keeps the text', () => {
    const template = parseReportTemplate(
      SPEC,
      '# Report\n<!-- report:intro -->\n<!-- report:section extra -->\n',
      FILE,
    );

    const rendered = renderTemplate(template, (part) => (part.kind === 'block' ? 'INTRO' : `SECTION ${part.key}`));

    expect(rendered).toBe('# Report\nINTRO\nSECTION extra\n');
  });
});
