import type { EventImpact } from '@williamthorsen/kb/records';
import type { KbObservation } from '@williamthorsen/kb/store';

/** Replaces an observation's impact rating, overwriting any prior value. */
export function setImpact(record: KbObservation, impact: EventImpact): KbObservation {
  return { ...record, impact };
}
