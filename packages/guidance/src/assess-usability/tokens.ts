export const THEME_NAMES = ['dark', 'light'] as const;

export type ThemeName = (typeof THEME_NAMES)[number];

/** The colour tokens of the report page. Only an effect, a status, or an outcome has a hue of its own. */
export const TOKEN_NAMES = [
  'accent',
  'accent-soft',
  'blocks-fill',
  'blocks-text',
  'code',
  'confuses-fill',
  'confuses-text',
  'fixed-fill',
  'fixed-text',
  'line',
  'muted',
  'page',
  'polish-fill',
  'polish-text',
  'prototyped-fill',
  'prototyped-text',
  'slows-fill',
  'slows-text',
  'surface',
  'text',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];

/** A foreground token that the page sets on a background token, with the contrast ratio that the pair must meet. */
export interface TokenPairing {
  foreground: TokenName;
  background: TokenName;
  minimumRatio: number;
}

/** The report page's colours, rendered as CSS custom properties named `--ur-{token}`. */
export const THEME_TOKENS: Record<ThemeName, Record<TokenName, string>> = {
  dark: {
    accent: '#7fd0b8',
    'accent-soft': '#23382f',
    'blocks-fill': '#401b1a',
    'blocks-text': '#ffb3ad',
    code: '#28322e',
    'confuses-fill': '#322e10',
    'confuses-text': '#ebdc7c',
    'fixed-fill': '#1a3322',
    'fixed-text': '#a5dcb2',
    line: '#3d4a45',
    muted: '#a3b0aa',
    page: '#141a18',
    'polish-fill': '#1d2b3a',
    'polish-text': '#adc8e6',
    'prototyped-fill': '#2b2444',
    'prototyped-text': '#cbbdf2',
    'slows-fill': '#3b2810',
    'slows-text': '#ffc98a',
    surface: '#1c2421',
    text: '#e4eae7',
  },
  light: {
    accent: '#1f6f5c',
    'accent-soft': '#dcebe5',
    'blocks-fill': '#fbe4e2',
    'blocks-text': '#8b1d1d',
    code: '#eaeeeb',
    'confuses-fill': '#f6f0c2',
    'confuses-text': '#5c5200',
    'fixed-fill': '#dff0e2',
    'fixed-text': '#1c5a2e',
    line: '#cdd4cf',
    muted: '#55615c',
    page: '#f4f5f2',
    'polish-fill': '#e3ecf5',
    'polish-text': '#33506e',
    'prototyped-fill': '#e9e4f6',
    'prototyped-text': '#4a3a7a',
    'slows-fill': '#fdebd0',
    'slows-text': '#7a4400',
    surface: '#ffffff',
    text: '#1d2522',
  },
};

const HUES = ['blocks', 'confuses', 'fixed', 'polish', 'prototyped', 'slows'] as const;

/**
 * Every text-on-surface pair that the stylesheet sets, each at the 4.5:1 floor for body text. A hue's text sits on its
 * own fill, and on a mix of that fill with the surface, which a pair with each end covers.
 */
export const CONTRAST_PAIRINGS: readonly TokenPairing[] = [
  { foreground: 'accent', background: 'page', minimumRatio: 4.5 },
  { foreground: 'accent', background: 'surface', minimumRatio: 4.5 },
  { foreground: 'muted', background: 'accent-soft', minimumRatio: 4.5 },
  { foreground: 'muted', background: 'code', minimumRatio: 4.5 },
  { foreground: 'muted', background: 'page', minimumRatio: 4.5 },
  { foreground: 'muted', background: 'surface', minimumRatio: 4.5 },
  { foreground: 'page', background: 'accent', minimumRatio: 4.5 },
  { foreground: 'text', background: 'accent-soft', minimumRatio: 4.5 },
  { foreground: 'text', background: 'code', minimumRatio: 4.5 },
  { foreground: 'text', background: 'page', minimumRatio: 4.5 },
  { foreground: 'text', background: 'surface', minimumRatio: 4.5 },
  ...HUES.flatMap((hue): TokenPairing[] => [
    { foreground: `${hue}-text`, background: `${hue}-fill`, minimumRatio: 4.5 },
    { foreground: `${hue}-text`, background: 'surface', minimumRatio: 4.5 },
  ]),
];

/** Renders a theme's tokens as CSS custom-property declarations. */
export function renderTokenDeclarations(theme: ThemeName): string {
  return TOKEN_NAMES.map((name) => `--ur-${name}: ${THEME_TOKENS[theme][name]};`).join(' ');
}
