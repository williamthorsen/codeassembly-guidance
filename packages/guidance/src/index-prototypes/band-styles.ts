/** The media query below which the top band folds its secondary controls behind the More toggle. */
export const BAND_NARROW_QUERY = '(max-width: 40rem)';

/**
 * The media query that a window matches at load for the band to dock beside the prototype: a laptop's width or more,
 * with a pointer that hovers and is fine. Tablets and phones get the top band.
 */
export const BAND_DOCK_QUERY = '(min-width: 64rem) and (hover: hover) and (pointer: fine)';

/** The query parameter whose value selects a mode of the band, and its two values. */
export const BAND_MODE_PARAMETER = 'demo-band';
export const BAND_FRAME_MODE = 'frame';
export const BAND_TOP_MODE = 'top';

/** How long the docked band waits for the framed copy to report that it is ready before it falls back to the top band. */
export const BAND_READY_TIMEOUT_MS = 3000;

export const BAND_THEME_NAMES = ['dark', 'light'] as const;

export type BandThemeName = (typeof BAND_THEME_NAMES)[number];

export const BAND_TOKEN_NAMES = [
  'accent',
  'accent-hover',
  'code-bg',
  'control-bg',
  'control-border',
  'control-hover',
  'on-accent',
  'surface',
  'text',
  'text-muted',
] as const;

export type BandTokenName = (typeof BAND_TOKEN_NAMES)[number];

/** A foreground token that the band sets on a background token, with the contrast ratio that the pair must meet. */
export interface BandTokenPairing {
  foreground: BandTokenName;
  background: BandTokenName;
  minimumRatio: number;
}

/** The demo band's colours, rendered as CSS custom properties named after each token. */
export const BAND_THEME_TOKENS: Record<BandThemeName, Record<BandTokenName, string>> = {
  dark: {
    accent: '#8cb6ff',
    'accent-hover': '#a9c8ff',
    'code-bg': '#2c3345',
    'control-bg': '#262c3b',
    'control-border': '#8790a3',
    'control-hover': '#323a4d',
    'on-accent': '#0b1730',
    surface: '#1d2230',
    text: '#e7e9ee',
    'text-muted': '#b0b6c3',
  },
  light: {
    accent: '#1d5bbf',
    'accent-hover': '#174a9c',
    'code-bg': '#dfe4ec',
    'control-bg': '#ffffff',
    'control-border': '#6b7385',
    'control-hover': '#e4e8ef',
    'on-accent': '#ffffff',
    surface: '#eef1f6',
    text: '#1b1f27',
    'text-muted': '#4a5160',
  },
};

/**
 * Every pair of tokens that the band's styles set together. Text pairs take the 4.5:1 floor for body text; the
 * borders and focus ring that identify a control or a state take the 3:1 floor for non-text contrast.
 */
export const BAND_CONTRAST_PAIRINGS: readonly BandTokenPairing[] = [
  { foreground: 'accent', background: 'surface', minimumRatio: 3 },
  { foreground: 'control-border', background: 'control-bg', minimumRatio: 3 },
  { foreground: 'control-border', background: 'surface', minimumRatio: 3 },
  { foreground: 'on-accent', background: 'accent', minimumRatio: 4.5 },
  { foreground: 'on-accent', background: 'accent-hover', minimumRatio: 4.5 },
  { foreground: 'text', background: 'code-bg', minimumRatio: 4.5 },
  { foreground: 'text', background: 'control-bg', minimumRatio: 4.5 },
  { foreground: 'text', background: 'control-hover', minimumRatio: 4.5 },
  { foreground: 'text', background: 'surface', minimumRatio: 4.5 },
  { foreground: 'text-muted', background: 'surface', minimumRatio: 4.5 },
];

/**
 * The inline style of the controls host. Position and stacking are repeated here, outside the shadow root, so that a
 * product rule on `*` cannot unstick the row; `align-self` and `grid-column` keep the band across the full width of
 * a `<body>` laid out as a flex column or a grid.
 */
export const CONTROLS_HOST_STYLE =
  'display:block;position:sticky;top:0;z-index:2147483000;margin:0;padding:0;width:auto;flex:none;align-self:stretch;grid-column:1/-1;';

/** The inline style of the notes host, which scrolls with the page. */
export const NOTES_HOST_STYLE =
  'display:block;position:relative;margin:0;padding:0;width:auto;flex:none;align-self:stretch;grid-column:1/-1;';

/** The inline style of a host that the docked band moves into its panel, where the controls stay at the panel's top. */
export const PANEL_HOST_STYLE = 'display:block;position:sticky;top:0;z-index:1;margin:0;padding:0;';

/** The stylesheet of the docked band's shell: the prototype's frame, and the panel on its right. */
export const BAND_SHELL_STYLES = [
  `:host { all: initial; position: fixed; inset: 0; display: flex; ${renderBandTokens('light')}`,
  '  background: var(--surface); }',
  `@media (prefers-color-scheme: dark) { :host { ${renderBandTokens('dark')} } }`,
  'iframe { flex: 1 1 auto; min-width: 0; height: 100%; border: 0; background: Canvas; }',
  'aside { flex: none; width: 24rem; height: 100%; overflow-y: auto; background: var(--surface);',
  '  border-inline-start: 1px solid var(--control-border); }',
  'aside > demo-band-notes { display: block; }',
].join('\n');

/** The stylesheet that each of the band's shadow roots contains. */
export const BAND_STYLES = [
  `:host { all: initial; display: block; box-sizing: border-box; ${renderBandTokens('light')}`,
  '  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 14px; line-height: 1.45;',
  '  color: var(--text); background: var(--surface); border-bottom: 1px solid var(--control-border); }',
  `@media (prefers-color-scheme: dark) { :host { ${renderBandTokens('dark')} } }`,
  '*, *::before, *::after { box-sizing: border-box; }',
  '.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px; padding: 8px 16px; }',
  '.id { font-weight: 700; }',
  '.group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
  '.label { font-size: 12px; font-weight: 600; color: var(--text-muted); }',
  '.picker { display: flex; align-items: center; gap: 6px; }',
  '.status { flex: 1 0 100%; min-width: 0; max-width: none; margin: 0; }',
  '.count { font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; }',
  '.caption { display: block; max-width: 70ch; overflow-wrap: anywhere; }',
  '.end { margin-inline-start: auto; }',
  'button { font: inherit; color: var(--text); background: var(--control-bg); cursor: pointer; min-height: 30px;',
  '  border: 1px solid var(--control-border); border-radius: 6px; padding: 3px 12px; }',
  'button:hover { background: var(--control-hover); }',
  'button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }',
  'button.primary { color: var(--on-accent); background: var(--accent); border-color: var(--accent); }',
  'button.primary:hover { background: var(--accent-hover); }',
  'button[aria-pressed="true"], button[aria-expanded="true"] { font-weight: 700; border-width: 2px;',
  '  border-color: var(--text); padding: 2px 11px; }',
  'button:disabled, button:disabled:hover { cursor: default; color: var(--text-muted); background: var(--surface);',
  '  opacity: 0.6; }',
  'select { font: inherit; color: var(--text); background: var(--control-bg); cursor: pointer; height: 30px;',
  '  max-width: min(20rem, 100vw - 9rem); border: 1px solid var(--control-border); border-radius: 6px;',
  '  padding: 3px 8px; }',
  'select:hover { background: var(--control-hover); }',
  'select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }',
  'select:disabled, select:disabled:hover { cursor: default; color: var(--text-muted); background: var(--surface);',
  '  opacity: 0.6; }',
  // At a wide viewport the panel parts' controls are items of the row and of the Scene group.
  '.more { display: contents; }',
  '.more-toggle { display: none; }',
  `@media ${BAND_NARROW_QUERY} {`,
  '  .scene { flex: 1 0 100%; }',
  '  .more-toggle { display: inline-block; margin-inline-start: auto; }',
  '  .more { display: none; }',
  '  .more[data-open] { display: flex; flex: 1 0 100%; flex-wrap: wrap; align-items: center; gap: 8px 24px; }',
  '  .row > .more[data-open] { max-height: 50dvh; overflow-y: auto; }',
  '}',
  '@media (pointer: coarse) {',
  '  button { min-height: 44px; min-width: 44px; }',
  '  select { height: 44px; }',
  '}',
  '.notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: 12px 32px;',
  '  padding: 8px 16px 12px; }',
  'h2 { margin: 0 0 4px; font-size: 12px; font-weight: 700; color: var(--text-muted); }',
  'p, ul { margin: 0; max-width: 70ch; overflow-wrap: anywhere; }',
  'ul { padding-inline-start: 1.25em; }',
  'li + li { margin-top: 2px; }',
  'code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; padding: 0 4px;',
  '  border-radius: 4px; background: var(--code-bg); overflow-wrap: anywhere; }',
].join('\n');

// region | Helpers

/** Renders a theme's tokens as CSS custom-property declarations. */
function renderBandTokens(theme: BandThemeName): string {
  return BAND_TOKEN_NAMES.map((name) => `--${name}: ${BAND_THEME_TOKENS[theme][name]};`).join(' ');
}

// endregion | Helpers
