import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import {
  listTemplateBlocks,
  listTemplateSections,
  parseReportTemplate,
  readReportTemplate,
  renderTemplate,
  REPORT_BLOCKS,
} from '../report-template.ts';
import { resolveReportTemplate } from '../test-utils/library-content.ts';

const FILE = 'template.md';

describe(parseReportTemplate, () => {
  it('splits a template into its variant, text, blocks, and sections', () => {
    const template = parseReportTemplate(
      [
        '---',
        'variant: interim',
        '---',
        '',
        '# Title',
        '',
        '<!-- report:limitations condensed -->',
        'Fixed prose.',
        '<!-- report:section client-terms -->',
      ].join('\n'),
      FILE,
    );

    expect(template).toEqual({
      file: FILE,
      variant: 'interim',
      parts: [
        { kind: 'text', text: '# Title\n' },
        { kind: 'block', block: 'limitations', condensed: true },
        { kind: 'text', text: 'Fixed prose.' },
        { kind: 'section', key: 'client-terms' },
      ],
    });
    expect(listTemplateBlocks(template)).toEqual(['limitations']);
    expect(listTemplateSections(template)).toEqual(['client-terms']);
  });

  it('reads a template without frontmatter as the default variant', () => {
    expect(parseReportTemplate('# Title\n', FILE).variant).toBe('default');
  });

  it('places every block in the default template, and only known blocks in the interim one', () => {
    expect(listTemplateBlocks(readReportTemplate(resolveReportTemplate('default')))).toEqual([...REPORT_BLOCKS]);
    expect(readReportTemplate(resolveReportTemplate('interim')).variant).toBe('interim');
  });

  it.each([
    ['an unknown block', '<!-- report:appendix -->', 'appendix'],
    ['a malformed directive', '<!-- report:header', 'malformed'],
    ['`condensed` on a block without a condensed form', '<!-- report:risk-matrix condensed -->', 'risk-matrix'],
    ['another argument on a block', '<!-- report:header short -->', 'short'],
    ['a section without a key', '<!-- report:section -->', 'kebab-case'],
    ['a section key that is not kebab-case', '<!-- report:section Client_Terms -->', 'kebab-case'],
    ['a section key placed twice', '<!-- report:section a -->\n<!-- report:section a -->', 'section a'],
    ['a block placed twice in one form', '<!-- report:header -->\n<!-- report:header -->', 'header'],
    [
      'condensed detailed findings without full ones after them',
      '<!-- report:detailed-findings -->\n<!-- report:detailed-findings condensed -->',
      'detailed-findings condensed',
    ],
    ['frontmatter with another key', '---\nvariant: default\nformat: pdf\n---\n', 'variant'],
    ['an unknown variant', '---\nvariant: final\n---\n', 'variant'],
  ])('refuses %s', (_label, content, named) => {
    expect(() => parseReportTemplate(content, FILE)).toThrow(expect.objectContaining({ code: 'invalid-input' }));
    expect(() => parseReportTemplate(content, FILE)).toThrow(named);
  });

  it('accepts condensed detailed findings followed by full ones', () => {
    const content = '<!-- report:detailed-findings condensed -->\n<!-- report:detailed-findings -->\n';

    expect(listTemplateBlocks(parseReportTemplate(content, FILE))).toEqual(['detailed-findings']);
  });
});

describe(readReportTemplate, () => {
  it('refuses a missing file, naming it', () => {
    const file = path.join(makeScratchDir('security-template-'), 'missing.md');

    expect(() => readReportTemplate(file)).toThrow(file);
  });
});

describe(renderTemplate, () => {
  it('replaces each directive with its fill, keeps the text verbatim, and ends with one newline', () => {
    const template = parseReportTemplate('# Title\n\n<!-- report:header -->\n\n<!-- report:section a -->\n\n', FILE);

    expect(renderTemplate(template, (part) => (part.kind === 'section' ? `section ${part.key}` : part.block))).toBe(
      '# Title\n\nheader\n\nsection a\n',
    );
  });
});
