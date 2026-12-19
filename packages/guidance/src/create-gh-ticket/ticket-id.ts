const ISSUE_URL_PATTERN = /https:\/\/\S+\/issues\/([1-9]\d*)/;

/** Builds the ticket ID of issue `number`: the bare number under a `#` or empty prefix, which is display-only. */
export function buildTicketId(refPrefix: string, number: number): string {
  return refPrefix === '#' || refPrefix === '' ? String(number) : `${refPrefix}${number}`;
}

/** Reads the URL and number of the issue from what `gh issue create` printed, or `undefined` when it does not contain one. */
export function parseIssueUrl(stdout: string): { number: number; url: string } | undefined {
  const match = ISSUE_URL_PATTERN.exec(stdout);
  const [url, digits] = match ?? [];
  return url === undefined || digits === undefined ? undefined : { number: Number(digits), url };
}

/** Reads the issue number from a ticket ID built with `refPrefix`. Throws when the ID does not have that form. */
export function parseIssueNumber(ticketId: string, refPrefix: string): number {
  const prefix = refPrefix === '#' ? '' : refPrefix;
  const bare = ticketId.startsWith('#') ? ticketId.slice(1) : ticketId;
  const digits = bare.startsWith(prefix) ? bare.slice(prefix.length) : '';
  if (!/^[1-9]\d*$/.test(digits)) {
    throw new Error(`--ticket-id ${ticketId} is not an issue number with the prefix '${refPrefix}'`);
  }
  return Number(digits);
}
