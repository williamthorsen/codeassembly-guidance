import type { ClientView } from './client-view.ts';
import { DRAWER_RUNTIME } from './drawer-runtime.ts';
import { DRAWER_STYLES, MARKER_STYLES } from './drawer-styles.ts';
import { embedJson } from './page-markup.ts';
import { renderDrawerMarkup } from './render-drawer.ts';

/**
 * Renders the prototype drawer as one self-contained script for one client view: the view, the drawer's markup, and
 * its stylesheets, embedded as JSON, followed by the runtime that defines and mounts the drawer. Every embedded value
 * escapes `<`, so that a page can inline the script in a `<script>` element.
 */
export function renderDrawerScript(view: ClientView): string {
  return `(() => {
'use strict';
const VIEW = ${embedJson(view)};
const MARKUP = ${embedJson(renderDrawerMarkup(view))};
const STYLES = ${embedJson(DRAWER_STYLES)};
const MARKER_STYLES = ${embedJson(MARKER_STYLES)};
${DRAWER_RUNTIME}})();
`;
}
