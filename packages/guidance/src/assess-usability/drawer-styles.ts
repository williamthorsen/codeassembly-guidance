import { COMPONENT_STYLES, renderThemeTokens } from './page-styles.ts';

/** Resets what the host page's styles pass into a shadow root by inheritance, before the tokens are declared. */
const HOST_RESET = ':host { all: initial; }';

/**
 * The drawer's own rules. It follows the editor side-panel model: A tab at the edge of the window opens it, and a
 * close button sits in its header.
 */
const DRAWER_RULES = `/* -- Drawer -- */
.opener {
  position: fixed; top: 12px; right: 0; z-index: 2147483000; border-radius: 6px 0 0 6px; border-right: 0;
  box-shadow: 0 1px 6px rgb(0 0 0 / 0.18); padding: 8px 12px;
}
.panel {
  position: fixed; top: 0; right: 0; bottom: 0; z-index: 2147483000; width: min(27rem, 100vw);
  background: var(--ur-page); border-left: 1px solid var(--ur-line); box-shadow: -2px 0 12px rgb(0 0 0 / 0.12);
  display: flex; flex-direction: column;
}
.panel > header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 16px 10px; }
.panel > header > div { display: flex; flex-direction: column; gap: 2px; }
.icon-button { width: 32px; height: 32px; padding: 0; justify-content: center; flex: none; }
.icon-button .ur-icon { width: 16px; height: 16px; }
.controls { display: flex; flex-direction: column; gap: 10px; padding: 0 16px 12px; border-bottom: 1px solid var(--ur-line); }
.controls .ur-control { gap: 6px; }
.controls .ur-button { padding: 5px 9px; font-size: 13px; }
.ur-label { color: var(--ur-muted); font-size: 12.5px; font-weight: 600; }
.body { overflow-y: auto; padding: 14px 16px 24px; display: flex; flex-direction: column; gap: 12px; }
.legend { background: var(--ur-surface); border: 1px solid var(--ur-line); border-radius: 8px; padding: 10px 12px; }
.legend summary { font-weight: 500; font-size: 13.5px; }
.legend .ur-definitions { margin-top: 10px; }
.list { display: flex; flex-direction: column; gap: 12px; }
.card {
  background: var(--ur-surface); border: 1px solid var(--ur-line); border-radius: 8px; padding: 12px;
  display: flex; flex-direction: column; gap: 10px; align-items: flex-start;
}
.card[data-selected] { border-color: var(--ur-accent); box-shadow: 0 0 0 1px var(--ur-accent); }
.card-head { display: flex; gap: 10px; align-items: flex-start; align-self: stretch; }
.card-head h3 { flex: 1; text-wrap: wrap; }
.card p { font-size: 14px; }
.card .ur-label { margin-bottom: -4px; }
.number {
  display: inline-block; height: 22px; padding: 0 9px; margin-right: 4px; border-radius: 4px;
  background: var(--ur-accent); color: var(--ur-page); font: 600 12.5px/22px var(--ur-body);
}
.findings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; align-self: stretch; }
.findings li { border-top: 1px solid var(--ur-line); padding-top: 8px; }
.findings li:first-child { border-top: 0; padding-top: 0; }
.findings summary { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; list-style: none; }
.findings summary::-webkit-details-marker { display: none; }
.findings summary::after {
  content: ''; flex: none; width: 7px; height: 7px; margin: 6px 4px 0 2px; border-right: 2px solid var(--ur-muted);
  border-bottom: 2px solid var(--ur-muted); transform: rotate(45deg);
}
.findings details[open] > summary::after { transform: rotate(-135deg); margin-top: 9px; }
.findings .title { flex: 1; }
.findings .ur-definitions { grid-template-columns: 1fr; gap: 2px; margin: 8px 0 2px; }
.findings .ur-definitions > div { display: block; }
.findings .ur-definitions dd { margin-bottom: 6px; font-size: 14px; }
/* The way from a finding to its change is a link, because it navigates. */
a.goto { font-size: 14px; cursor: pointer; }
a.goto:hover { text-decoration-thickness: 2px; }
/* The host element's inline reset clears the color scheme that the theme tokens set on it. */
@media (prefers-color-scheme: dark) { :host(:not([data-theme='light'])) .ur-root { color-scheme: dark; } }
:host([data-theme='dark']) .ur-root { color-scheme: dark; }
@media (prefers-reduced-motion: no-preference) { .panel { animation: slide 160ms ease-out; } }
@keyframes slide { from { transform: translateX(24px); opacity: 0; } }
`;

/** The stylesheet of the drawer's shadow root: the reset, the tokens of both themes, the components, and the drawer. */
export const DRAWER_STYLES: string = [HOST_RESET, renderThemeTokens(':host'), COMPONENT_STYLES, DRAWER_RULES].join(
  '\n',
);

/**
 * The stylesheet of a marker's shadow root. A marker is a button labelled with its change's number, which the drawer
 * places at the top right of the element that shows the change.
 */
export const MARKER_STYLES: string = [
  HOST_RESET,
  renderThemeTokens(':host'),
  `button {
  box-sizing: border-box; height: 24px; padding: 0 10px; border: 2px solid var(--ur-page); border-radius: 4px;
  background: var(--ur-accent); color: var(--ur-page); font: 600 12.5px/20px var(--ur-body); white-space: nowrap;
  cursor: pointer;
}
button:hover { filter: brightness(1.15); box-shadow: 0 0 0 1px var(--ur-accent); }
button:focus-visible { outline: 2px solid var(--ur-accent); outline-offset: 2px; }`,
].join('\n');
