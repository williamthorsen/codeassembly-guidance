import { renderPrintStyles, SHARED_STYLES, TABLE_STYLES, TOKEN_STYLES } from '../assess-usability/page-styles.ts';

/** The client report's own rules: a document that flows down the page, with each finding in a box of its own. */
const CLIENT_REPORT_RULES = `/* -- Client report -- */
main { display: block; }
.ur-root main > * + * { margin-top: 12px; }
.ur-root main > h2 { margin-top: 36px; }
.ur-root main > h3 { margin-top: 24px; }
.ur-root h3 { font-size: 17px; }
.ur-root h4 { font-size: 15px; font-weight: 600; line-height: 1.4; margin: 0; }
.ur-root main > h4 { margin-top: 20px; }
/* Running text keeps a readable line length; the page itself is not capped. */
main p, main li, main dd, main h3, main h4 { max-width: 70ch; }
main ul { margin: 0; padding-left: 20px; }
.ur-root main li + li { margin-top: 6px; }
.ur-root main li > * + * { margin-top: 4px; }
.ur-root main dd > * + * { margin-top: 4px; }
.question + .question, .question + .observations { margin-top: 24px; }
.finding { display: flex; flex-direction: column; gap: 10px; }
/* A term sits above its definition, so that the nested list does not widen the article past a narrow screen. */
.finding dd > .ur-definitions { grid-template-columns: 1fr; gap: 2px; }
.finding dd > .ur-definitions > div { display: block; }
.basis { color: var(--ur-muted); font-size: 13.5px; }
.ur-root a:hover { text-decoration-thickness: 2px; }
/* A table of a notes section scrolls sideways on a narrow screen, and a row stays on one page in print. */
main > table { display: block; overflow-x: auto; }
`;

/** The client report's stylesheet, with the print form that produces its PDF and keeps a finding on one page. */
export const CLIENT_REPORT_STYLES: string = [
  TOKEN_STYLES,
  `${SHARED_STYLES}${TABLE_STYLES}${CLIENT_REPORT_RULES}${renderPrintStyles('  .finding, tr { break-inside: avoid; }')}`,
].join('\n');
