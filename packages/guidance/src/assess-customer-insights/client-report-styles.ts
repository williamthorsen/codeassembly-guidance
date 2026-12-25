import { renderPrintStyles, SHARED_STYLES, TOKEN_STYLES } from '../assess-usability/page-styles.ts';

/** The client report's own rules: a document that flows down the page, with each finding in a box of its own. */
const CLIENT_REPORT_RULES = `/* -- Client report -- */
main { display: block; }
.ur-root main > * + * { margin-top: 12px; }
.ur-root main > h2 { margin-top: 36px; }
.ur-root main > h3 { margin-top: 24px; }
.ur-root h3 { font-size: 17px; }
.ur-root h4 { font-size: 15px; font-weight: 600; line-height: 1.4; margin: 0; }
/* Running text keeps a readable line length; the page itself is not capped. */
main p, main li, main dd { max-width: 70ch; }
main ul { margin: 0; padding-left: 20px; }
.ur-root main li + li { margin-top: 6px; }
.ur-root main li > * + * { margin-top: 4px; }
.ur-root main dd > * + * { margin-top: 4px; }
.question + .question, .question + .observations { margin-top: 24px; }
.finding { display: flex; flex-direction: column; gap: 10px; }
.basis { color: var(--ur-muted); font-size: 13.5px; }
`;

/** The client report's stylesheet, with the print form that produces its PDF and keeps a finding on one page. */
export const CLIENT_REPORT_STYLES: string = [
  TOKEN_STYLES,
  `${SHARED_STYLES}${CLIENT_REPORT_RULES}${renderPrintStyles('  .finding { break-inside: avoid; }')}`,
].join('\n');
