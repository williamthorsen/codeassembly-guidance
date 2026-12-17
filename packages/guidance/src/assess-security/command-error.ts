/**
 * A failure that a command reports as a structured `{ ok: false }` result rather than throwing to `main`. `details`
 * adds fields to that result, for a failure that the caller resolves from data rather than from the message.
 */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
  }
}
