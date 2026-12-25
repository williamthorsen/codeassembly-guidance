/** The usability helper's `render` command, which writes a report in one of its forms at one of its stages. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { type AssessUsabilityResult, fail, type Form, FORMS } from './cli-result.ts';
import { clientViewOf } from './client-view.ts';
import { renderDrawerScript } from './drawer-script.ts';
import { inlineDrawer } from './inline-drawer.ts';
import { isStageReached, latestStage, type ReportView, viewAt } from './model.ts';
import { renderClientPage } from './render-client-page.ts';
import { renderReportPage } from './render-page.ts';
import { readReport, replaceFile } from './report-files.ts';
import { STAGE_IDS, type StageId } from './schema.ts';

/**
 * Renders the report in the requested form at the requested stage, and writes it to its own file or, for the drawer,
 * inlines it into a page.
 */
export async function render(
  filePath: string,
  target: { out: string } | { page: string },
  stage: string | undefined,
  form = 'detailed',
): Promise<AssessUsabilityResult> {
  const report = await readReport(filePath);
  if ('ok' in report) {
    return report;
  }
  if (!isForm(form)) {
    return fail('unknown-form', `--form "${form}" is not one of ${FORMS.join(', ')}`);
  }
  const targetStage = stage ?? latestStage(report);
  if (!isStageId(targetStage)) {
    return fail('unknown-stage', `--stage "${targetStage}" is not one of ${STAGE_IDS.join(', ')}`);
  }
  if (!isStageReached(report, targetStage)) {
    return fail('stage-not-reached', `the records reach ${latestStage(report)}, not ${targetStage}`);
  }
  const output = renderForm(form, viewAt(report, targetStage));
  if ('page' in target) {
    return inlineIntoPage(target.page, output, targetStage);
  }
  const outPath = path.resolve(target.out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, output, 'utf8');
  return {
    ok: true,
    command: 'render',
    out: outPath,
    form,
    stage: targetStage,
    bytes: Buffer.byteLength(output, 'utf8'),
  };
}

/** Returns where `render` writes, from its `--out` and `--page` flags, or the failure of a wrong combination. */
export function resolveRenderTarget(
  values: Record<string, string | undefined>,
): AssessUsabilityResult | { out: string } | { page: string } {
  const out = values['out'];
  const page = values['page'];
  if (page === undefined) {
    return out === undefined
      ? fail('invalid-args', 'render requires --out <file>, or --page <page.html> with --form drawer; see --help')
      : { out };
  }
  if (out !== undefined) {
    return fail('invalid-args', 'render takes --out or --page, not both; see --help');
  }
  if (values['form'] !== 'drawer') {
    return fail('invalid-args', 'render takes --page only with --form drawer; see --help');
  }
  return { page };
}

// region | Helpers

/** Inlines the drawer's script into a page and replaces the page, or fails without writing it. */
async function inlineIntoPage(page: string, script: string, stage: StageId): Promise<AssessUsabilityResult> {
  const pagePath = path.resolve(page);
  let html: string;
  try {
    html = await readFile(pagePath, 'utf8');
  } catch (error) {
    return fail('unreadable-file', `${pagePath} could not be read: ${describeError(error)}`);
  }
  const inlined = inlineDrawer(html, script);
  if (!inlined.ok) {
    return fail('invalid-page', `${pagePath}: ${inlined.message}`);
  }
  await replaceFile(pagePath, inlined.html);
  return {
    ok: true,
    command: 'render',
    out: pagePath,
    form: 'drawer',
    stage,
    bytes: Buffer.byteLength(inlined.html, 'utf8'),
    replaced: inlined.replaced,
  };
}

/** Returns whether a value names a form. */
function isForm(value: string): value is Form {
  return FORMS.some((form) => form === value);
}

/** Returns whether a value names a stage. */
function isStageId(value: string): value is StageId {
  return STAGE_IDS.some((stage) => stage === value);
}

/** Renders the report's view in a form: a page, or the drawer's script. */
function renderForm(form: Form, view: ReportView): string {
  switch (form) {
    case 'client':
      return renderClientPage(clientViewOf(view));
    case 'detailed':
      return renderReportPage(view);
    case 'drawer':
      return renderDrawerScript(clientViewOf(view));
  }
}

// endregion | Helpers
