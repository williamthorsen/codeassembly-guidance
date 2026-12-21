/** Derives a branch's ticket ID from the current preferences, for the deriver's read-only `ticket-id` subcommand. */
import { extractTicketIdFromPreferences } from './extract-ticket-id.ts';
import { readPreferences } from './read-preferences.ts';
import type { TicketIdResult } from './types.ts';

/**
 * Returns the ticket ID and display ref of `branch` from the current preferences, without reading or writing a
 * manifest file. Both are null when the branch name does not encode a ticket.
 */
export async function deriveTicketId(input: {
  cwd: string;
  branch: string;
  home?: string | null;
}): Promise<TicketIdResult> {
  const { preferences } = await readPreferences({
    cwd: input.cwd,
    ...(input.home !== undefined && input.home !== null && { home: input.home }),
  });
  return extractTicketIdFromPreferences(preferences, input.branch);
}
