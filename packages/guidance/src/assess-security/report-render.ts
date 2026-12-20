/** The rendering of a built report through its template, and the brief's severity definitions that it places. */
import { CommandError } from './command-error.ts';
import type { ReportResult } from './report.ts';
import { renderBlock } from './report-blocks.ts';
import { renderTemplate, type ReportTemplate } from './report-template.ts';

/**
 * Returns the likelihood and impact definitions of a brief's `## Severity scale` section: the `**Likelihood**:` and
 * `**Impact**:` lines, each with the bullet list after it, verbatim. A brief without the section, or a section without
 * either label or its list, is `invalid-input`.
 */
export function readSeverityDefinitions(brief: string, file: string): string {
  const start = brief.search(/^## Severity scale$/m);
  if (start === -1) throw new CommandError('invalid-input', `${file} has no "## Severity scale" section`);
  const rest = brief.slice(start + '## Severity scale'.length);
  const end = rest.search(/^## /m);
  const lines = (end === -1 ? rest : rest.slice(0, end)).split('\n');
  return ['Likelihood', 'Impact']
    .map((label) => {
      const at = lines.indexOf(`**${label}**:`);
      if (at === -1) throw new CommandError('invalid-input', `${file}: the severity scale has no **${label}**: line`);
      const following = lines.slice(at + 1);
      const first = following.findIndex((line) => line.trim() !== '');
      const items = first === -1 ? [] : following.slice(first);
      const stop = items.findIndex((line) => !line.startsWith('- '));
      const list = stop === -1 ? items : items.slice(0, stop);
      if (list.length === 0) {
        throw new CommandError('invalid-input', `${file}: the severity scale has no list after **${label}**:`);
      }
      return `**${label}**:\n\n${list.join('\n')}`;
    })
    .join('\n\n');
}

/** Renders the report through its template. */
export function renderReport(report: ReportResult, template: ReportTemplate, severityDefinitions: string): string {
  return renderTemplate(template, (part) => {
    if (part.kind === 'section') {
      const section = report.sections.find(({ key }) => key === part.key);
      if (section === undefined) throw new Error(`the report has no section ${part.key}`);
      return section.text;
    }
    return renderBlock(part.block, part.condensed, { report, severityDefinitions });
  });
}
