/** Parses a rendered queue page, and probes the page's escaping with a queue whose strings are all a payload. */
import { type Document, Window } from 'happy-dom';

import type { QueueFile } from '../queue-schemas.ts';

/** Parses a page into a happy-dom document. */
export function parsePage(html: string): Document {
  const window = new Window();
  window.document.write(html);
  return window.document;
}

/** A value that breaks out of its element or attribute unless the page escapes it. */
export const PAYLOAD = `<b data-probe="1">&"'</b>`;

/** Replaces every string of the queue that is not an enum value with the probe payload, keeping its shape. */
export function probeStrings(queue: QueueFile): QueueFile {
  const probed = structuredClone(queue);
  replaceStrings(probed);
  return probed;
}

// region | Helpers

/** The enum values of the queue, which the renderer branches on and the probe therefore leaves as they are. */
const ENUM_VALUES: ReadonlySet<string> = new Set([
  'agree',
  'carried',
  'challenged',
  'changed',
  'confirmed',
  'coverage',
  'critical',
  'disagree',
  'dismissed-lead',
  'disputed',
  'duplicate-of',
  'false-positive',
  'finding',
  'fixed',
  'follow-up',
  'full',
  'high',
  'link',
  'low',
  'medium',
  'no-recommendation',
  'not-retested',
  'open',
  'outside-export',
  'recommendation',
  'rehearsal',
  'rejected',
  'review',
  'risk-based',
  'ruling',
  'sensitive-code',
  'severity',
  'untraced-flow',
  'upheld',
]);

/** Replaces, in place, every string of an object or array that is not an enum value with the probe payload. */
function replaceStrings(value: object): void {
  const entries: [string, unknown][] = Object.entries(value);
  for (const [key, entry] of entries) {
    if (typeof entry === 'string') {
      if (!ENUM_VALUES.has(entry)) Reflect.set(value, key, PAYLOAD);
    } else if (typeof entry === 'object' && entry !== null) {
      replaceStrings(entry);
    }
  }
}

// endregion | Helpers
