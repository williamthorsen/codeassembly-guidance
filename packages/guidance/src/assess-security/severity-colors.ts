/** The light-theme colours of each severity, which the queue page and the deliverable share. */
import type { Severity } from './input-schemas.ts';

/** Each severity's text colour and the surface on which a badge sets it, which meet 4.5:1 against each other. */
export const SEVERITY_COLORS: Readonly<Record<Severity, { text: string; surface: string }>> = {
  critical: { text: '#8b1a1a', surface: '#fde8e8' },
  high: { text: '#8a3b00', surface: '#ffe8d6' },
  medium: { text: '#6b5300', surface: '#fdf3c4' },
  low: { text: '#2f4a6b', surface: '#e5edf6' },
};
