import { z } from 'zod';

import { escapeHtml } from '../lib/escape-html.ts';
import { BAND_RUNTIME_SCRIPT } from './band-runtime.ts';
import { BAND_STYLES, CONTROLS_HOST_STYLE, NOTES_HOST_STYLE } from './band-styles.ts';

export const BAND_START_MARKER = '<!-- demo-band:start -->';
export const BAND_END_MARKER = '<!-- demo-band:end -->';

const ROW_PANEL_ID = 'demo-band-more';
const SCENE_PANEL_ID = 'demo-band-more-scene';

const KeySchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'must be lowercase letters, digits, and hyphens');
const TextSchema = z.string().trim().min(1, 'must not be empty');

const BandDataSchema = z
  .object({
    id: z.string().regex(/^[1-9]\d*\.[1-9]\d*$/, 'must be {number}.{version}'),
    title: TextSchema,
    origin: TextSchema.optional(),
    steps: z.array(z.strictObject({ caption: TextSchema })).optional(),
    jumps: z.array(z.strictObject({ key: KeySchema, label: TextSchema })).optional(),
    options: z
      .array(
        z.strictObject({
          key: KeySchema,
          label: TextSchema,
          choices: z.array(z.strictObject({ key: KeySchema, label: TextSchema })).min(2, 'must list two or more'),
          initial: KeySchema,
        }),
      )
      .optional(),
    lens: TextSchema.optional(),
    dataModel: z.array(TextSchema).optional(),
    api: z.array(TextSchema).optional(),
  })
  .strict()
  .superRefine((data, context) => {
    reportDuplicateKeys(data.jumps ?? [], ['jumps'], context);
    const options = data.options ?? [];
    reportDuplicateKeys(options, ['options'], context);
    for (const [index, group] of options.entries()) {
      reportDuplicateKeys(group.choices, ['options', index, 'choices'], context);
      if (group.choices.every((choice) => choice.key !== group.initial)) {
        context.addIssue({
          code: 'custom',
          path: ['options', index, 'initial'],
          message: `must be the key of one of the group's choices`,
        });
      }
    }
  });

/** The data from which the band is rendered. */
export type BandData = z.infer<typeof BandDataSchema>;

/** A band data object that uses every field, which `band-example` prints for a builder to adapt. */
export const BAND_EXAMPLE_DATA: BandData = {
  id: '1.1',
  title: 'Next item',
  origin: 'the api-tokens page',
  steps: [
    { caption: 'The owner opens the queue' },
    { caption: 'The owner picks the first item, and `Next item` moves to the second' },
  ],
  jumps: [
    { key: 'queue', label: 'Queue' },
    { key: 'empty', label: 'Empty queue' },
  ],
  options: [
    {
      key: 'data',
      label: 'Data',
      choices: [
        { key: 'day', label: '24 hours' },
        { key: 'week', label: '7 days' },
      ],
      initial: 'day',
    },
  ],
  lens: 'Puts the next item first, so that the owner works the queue without choosing',
  dataModel: ['An item has a `priority` and a `dueAt`', 'The queue sorts by `priority`, then `dueAt`'],
  api: ['`GET /items?status=open`', '`POST /items/{id}/done`'],
};

/** The skeleton of `window.demoHooks` that `band-example` prints, stating when the runtime calls each hook. */
export const BAND_EXAMPLE_HOOKS = `// The hooks run in the page itself, also when the band docks beside it and shows it in a frame.
window.demoHooks = {
  // Called before every replay and by Reset: return the product to the state that the scene starts from.
  reset() {},
  // Called with each step's index from 0, in order, after reset. Apply the step without animation when instant.
  step(index, { instant }) {},
  // Called by a jump button with its key: show that view. The scene returns to its start without a reset.
  jump(key) {},
  // Called once per group with its initial choice when the band connects, then on each press.
  option(groupKey, choiceKey) {},
};`;

/** The band block that a page contains, with the data embedded in it. */
export interface ExtractedBand {
  block: string;
  data: unknown;
}

/**
 * Locates the band block in `html` and parses the data embedded in it. Returns `'missing'` when the page does not
 * contain a complete block, and `'unreadable'` when the block's data element is absent or is not JSON.
 */
export function extractBand(html: string): ExtractedBand | 'missing' | 'unreadable' {
  const block = locateBand(html);
  if (block === undefined) {
    return 'missing';
  }
  const match = /<script type="application\/json" id="demo-band-data">([\s\S]*?)<\/script>/.exec(block);
  if (match?.[1] === undefined) {
    return 'unreadable';
  }
  try {
    return { block, data: JSON.parse(match[1]) };
  } catch {
    return 'unreadable';
  }
}

/**
 * Returns the page with the band block in place of its current one, or right after its `<body>` open tag; returns
 * `null` for a page without a band block or a `<body>` tag.
 */
export function insertBand(html: string, block: string): string | null {
  const current = locateBand(html);
  if (current !== undefined) {
    return html.replace(current, () => block);
  }
  const body = /<body(?:\s[^>]*)?>/i.exec(html);
  if (body === null) {
    return null;
  }
  const at = body.index + body[0].length;
  return `${html.slice(0, at)}\n${block}${html.slice(at)}`;
}

/**
 * Returns the number of elements with a `data-demo` attribute that sit outside the page's band block. Comments and
 * the contents of `<script>` and `<style>` elements are not read, so that a selector in the product's script does not
 * count.
 */
export function countLegacyDemoElements(html: string): number {
  const current = locateBand(html);
  const outside = current === undefined ? html : html.replace(current, '');
  const stripped = outside
    .replaceAll(/<!--[\s\S]*?-->/g, '')
    .replaceAll(/<(script|style)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, '');
  return stripped.matchAll(/<[a-z][\w-]*\s(?:[^>]*\s)?data-demo(?=[\s=/>])/gi).toArray().length;
}

/**
 * Returns the band block between its markers, whether or not its data is readable, or `undefined` when the page does
 * not contain a complete block.
 */
export function locateBand(html: string): string | undefined {
  const start = html.indexOf(BAND_START_MARKER);
  const end = html.indexOf(BAND_END_MARKER, start);
  return start === -1 || end === -1 ? undefined : html.slice(start, end + BAND_END_MARKER.length);
}

/** Validates band data, returning the parsed data or a message that names the first invalid field. */
export function parseBandData(value: unknown): { ok: true; data: BandData } | { ok: false; message: string } {
  const result = BandDataSchema.safeParse(value);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  const issue = result.error.issues[0];
  const field = issue === undefined || issue.path.length === 0 ? 'the data' : issue.path.join('.');
  return { ok: false, message: `${field}: ${issue?.message ?? 'is invalid'}` };
}

/**
 * Renders the band block: the controls host, the notes host when the data has a note, the embedded data, and the
 * runtime script. The same data always yields the same block.
 */
export function renderBand(data: BandData): string {
  const notes = renderNotes(data);
  return [
    BAND_START_MARKER,
    renderHost('controls', CONTROLS_HOST_STYLE, renderControls(data, notes !== null)),
    ...(notes === null ? [] : [renderHost('notes', NOTES_HOST_STYLE, notes)]),
    `<script type="application/json" id="demo-band-data">${serializeData(data)}</script>`,
    `<script>${BAND_RUNTIME_SCRIPT}</script>`,
    BAND_END_MARKER,
  ].join('\n');
}

// region | Helpers

/** Removes the backticks of each matched pair, leaving an unmatched one literal, for text that cannot hold markup. */
function removeCodeMarks(text: string): string {
  return text.replaceAll(/`([^`]+)`/g, '$1');
}

/** Renders a button that the runtime enables once it connects. */
function renderButton(label: string, attributes: string, className?: string): string {
  const classAttribute = className === undefined ? '' : ` class="${className}"`;
  return `<button type="button"${classAttribute} ${attributes} disabled>${escapeHtml(label)}</button>`;
}

/**
 * Renders the controls row. The step picker, the view jumps, the option groups, and the Notes toggle sit in two panel
 * parts, one in the Scene group and one in the row, that the band's styles lay out in place at a wide viewport and
 * fold behind the More toggle at a narrow one.
 */
function renderControls(data: BandData, hasNotes: boolean): string {
  const steps = data.steps ?? [];
  const firstLine = `${data.id} ${data.title}${data.origin === undefined ? '' : `, from ${data.origin}`}`;
  const scenePanel = steps.length === 0 ? undefined : renderStepPicker(steps);
  const rowPanel = renderRowPanelContents(data, hasNotes);
  const panelIds = [
    ...(scenePanel === undefined ? [] : [SCENE_PANEL_ID]),
    ...(rowPanel.length === 0 ? [] : [ROW_PANEL_ID]),
  ];
  const sceneControls = [
    renderButton('Previous', 'data-action="previous"'),
    renderButton('Next', 'data-action="next"', 'primary'),
    renderButton('Reset', 'data-action="reset"'),
  ];
  if (panelIds.length > 0) {
    sceneControls.push(
      renderButton(
        'More',
        `data-action="more" aria-expanded="false" aria-controls="${panelIds.join(' ')}"`,
        'more-toggle',
      ),
    );
  }
  if (scenePanel !== undefined) {
    sceneControls.push(renderPanel(SCENE_PANEL_ID, [scenePanel]));
  }
  const parts = [
    `<span class="id">${renderText(firstLine)}</span>`,
    renderGroup('Scene', sceneControls, false, 'scene'),
  ];
  if (rowPanel.length > 0) {
    parts.push(renderPanel(ROW_PANEL_ID, rowPanel));
  }
  // The caption comes last, on a line of its own, so that its length cannot move a control.
  parts.push(
    [
      '<p class="status"><span class="caption" data-part="caption" aria-live="polite">',
      steps.length === 0 ? 'This prototype does not have a scene' : 'Scene not started',
      '</span></p>',
    ].join(''),
  );
  return `<div class="row">${parts.join('')}</div>`;
}

/** Renders a labelled group of controls; a visible label is shown when `showLabel` is set. */
function renderGroup(label: string, controls: string[], showLabel = false, className?: string): string {
  const visible = showLabel ? `<span class="label">${escapeHtml(label)}</span>` : '';
  const classes = className === undefined ? 'group' : `group ${className}`;
  return `<div class="${classes}" role="group" aria-label="${escapeHtml(label)}">${visible}${controls.join('')}</div>`;
}

/**
 * Renders one host element and the declarative shadow root that contains its markup and the band's styles. The host is
 * a custom element, so that a product's element selectors, such as `div`, do not match it.
 */
function renderHost(part: 'controls' | 'notes', style: string, content: string): string {
  return [
    `<demo-band-${part} data-demo style="${style}">`,
    `<template shadowrootmode="open"><style>${BAND_STYLES}</style>${content}</template>`,
    `</demo-band-${part}>`,
  ].join('');
}

/** Renders the notes sections that the data contains, or `null` when it does not contain any. */
function renderNotes(data: BandData): string | null {
  const sections: string[] = [];
  if (data.lens !== undefined) {
    sections.push(`<section><h2>Lens</h2><p>${renderText(data.lens)}</p></section>`);
  }
  const lists = [
    ['Data model', data.dataModel],
    ['API', data.api],
  ] as const;
  for (const [heading, items] of lists) {
    if (items === undefined || items.length === 0) {
      continue;
    }
    const list = items.map((item) => `<li>${renderText(item)}</li>`).join('');
    sections.push(`<section><h2>${heading}</h2><ul>${list}</ul></section>`);
  }
  return sections.length === 0 ? null : `<div class="notes">${sections.join('')}</div>`;
}

/** Renders one part of the More panel, which the runtime opens and closes with the More toggle. */
function renderPanel(id: string, contents: string[]): string {
  return `<div class="more" id="${id}" data-part="more">${contents.join('')}</div>`;
}

/** Renders the controls of the row's part of the More panel, in row order; empty when the data does not have any. */
function renderRowPanelContents(data: BandData, hasNotes: boolean): string[] {
  const contents: string[] = [];
  const jumps = data.jumps ?? [];
  if (jumps.length > 0) {
    contents.push(
      renderGroup(
        'Views',
        jumps.map((jump) => renderButton(jump.label, `data-jump="${jump.key}"`)),
        true,
      ),
    );
  }
  const options = data.options ?? [];
  for (const group of options) {
    const choices = group.choices.map((choice) =>
      renderButton(
        choice.label,
        `data-option="${group.key}" data-choice="${choice.key}" aria-pressed="${String(choice.key === group.initial)}"`,
      ),
    );
    contents.push(renderGroup(group.label, choices, true));
  }
  if (hasNotes) {
    contents.push(renderButton('Notes', 'data-action="notes" aria-expanded="true"', 'end disclosure'));
  }
  return contents;
}

/**
 * Renders the step picker, which lists the scene's start and every step by number and caption, followed by the step
 * total. The runtime enables it once it connects.
 */
function renderStepPicker(steps: ReadonlyArray<{ caption: string }>): string {
  const entries = [
    '<option value="0" selected>Not started</option>',
    ...steps.map(
      (step, index) =>
        `<option value="${index + 1}">${escapeHtml(`${index + 1}. ${removeCodeMarks(step.caption)}`)}</option>`,
    ),
  ];
  return [
    '<span class="picker"><label class="label" for="demo-band-step">Step</label>',
    `<select id="demo-band-step" data-part="step" disabled>${entries.join('')}</select>`,
    `<span class="count">of ${steps.length}</span></span>`,
  ].join('');
}

/** Escapes plain text, rendering each matched pair of backticks as a code span and leaving an unmatched one literal. */
function renderText(text: string): string {
  const parts = text.split(/`([^`]+)`/);
  return parts.map((part, index) => (index % 2 === 1 ? `<code>${escapeHtml(part)}</code>` : escapeHtml(part))).join('');
}

/** Adds an issue for each key that repeats an earlier key of the same list. */
function reportDuplicateKeys(
  items: ReadonlyArray<{ key: string }>,
  path: Array<string | number>,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (!seen.has(item.key)) {
      seen.add(item.key);
      continue;
    }
    context.addIssue({ code: 'custom', path: [...path, index, 'key'], message: `repeats the key "${item.key}"` });
  }
}

/** Serializes the data for a JSON script element, escaping `<` so that the text cannot end the element. */
function serializeData(data: BandData): string {
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`);
}

// endregion | Helpers
