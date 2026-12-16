/** A failure that a command reports as a structured `{ ok: false }` result rather than throwing to `main`. */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
