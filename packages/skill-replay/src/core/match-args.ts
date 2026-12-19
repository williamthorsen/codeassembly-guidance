/** Matches one argv element: a string exactly, or a pattern. */
export type ArgMatcher = string | { regex: string };

/** Reports whether `argv` starts with elements matching each of `matchers`, in order. */
export function matchArgs(matchers: ReadonlyArray<ArgMatcher>, argv: ReadonlyArray<string>): boolean {
  if (matchers.length > argv.length) return false;
  return matchers.every((matcher, index) => matchArg(matcher, argv[index] ?? ''));
}

/** Reports whether one argv element satisfies `matcher`. */
export function matchArg(matcher: ArgMatcher, value: string): boolean {
  return typeof matcher === 'string' ? matcher === value : new RegExp(matcher.regex, 'u').test(value);
}

/** Returns the value given to `flag` as `--flag value` or `--flag=value`, the last one when repeated. */
export function readFlagValue(argv: ReadonlyArray<string>, flag: string): string | undefined {
  let found: string | undefined;
  for (const [index, arg] of argv.entries()) {
    if (arg === flag) found = argv[index + 1];
    else if (arg.startsWith(`${flag}=`)) found = arg.slice(flag.length + 1);
  }
  return found;
}

/** Returns every value given to `flag` as `--flag value` or `--flag=value`, in order. */
export function readFlagValues(argv: ReadonlyArray<string>, flag: string): string[] {
  const values: string[] = [];
  for (const [index, arg] of argv.entries()) {
    const next = argv[index + 1];
    if (arg === flag && next !== undefined) values.push(next);
    else if (arg.startsWith(`${flag}=`)) values.push(arg.slice(flag.length + 1));
  }
  return values;
}

/** Reports whether `argv` contains `flag`, alone or as `--flag=value`. */
export function hasFlag(argv: ReadonlyArray<string>, flag: string): boolean {
  return argv.some((arg) => arg === flag || arg.startsWith(`${flag}=`));
}

/** Renders a matcher for an evidence line. */
export function describeMatcher(matcher: ArgMatcher): string {
  return typeof matcher === 'string' ? matcher : `/${matcher.regex}/`;
}
