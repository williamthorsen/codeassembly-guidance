/** A refusal or usage error of the `assessment-runs` helper, with the code that its result reports. */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
