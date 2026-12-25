/**
 * The string patterns that the schemas of a customer-insights run share: IDs, names, dates, and currencies, with the
 * order of run-local conversation IDs.
 */
import { z } from 'zod';

export const CONVERSATION_ID = z.string().regex(/^C\d{4,}$/, 'expected a run-local conversation ID such as C0001');

export const CURRENCY = z.string().regex(/^[A-Z]{3}$/, 'expected an ISO 4217 currency code such as CAD');

export const ENTRY_ID = z.string().regex(/^[A-Z]{2,}\d{2}$/, 'expected a lens entry ID such as RC01');

export const FIGURE_NAME = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case figure name');

export const FINDING_ID = z.string().regex(/^[A-Z]{2,}-F\d{2}$/, 'expected a finding ID such as RC-F03');

export const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected an ISO date, YYYY-MM-DD');

export const QUESTION_ID = z.string().regex(/^[A-Z]{2,}-\d+-\d{2}$/, 'expected a question ID such as RC-1-03');

export const SLUG = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case ID');

export const TEXT = z.string().trim().min(1);

export const THEME_ID = z.string().regex(/^T\d{2,}$/, 'expected a theme ID such as T01');

/** Orders run-local conversation IDs by their number, so that `C10000` follows `C9999`. */
export function compareConversationIds(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1));
}
