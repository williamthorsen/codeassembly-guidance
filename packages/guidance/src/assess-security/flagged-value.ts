/** Facts about a flagged value, each a number, an entry of this module's tables, or null, so none repeats the value. */
export interface FlaggedValueFacts {
  length: number;
  prefix: string | null;
  prefixKind: string | null;
  entropy: number;
  dummy: string | null;
}

/**
 * Describes a value that a secret scan flagged by facts that identify its kind without revealing it: the known type
 * prefix that it starts with, its length, its Shannon entropy in bits per character, and the dummy pattern that it
 * matches.
 */
export function describeFlaggedValue(value: string): FlaggedValueFacts {
  const known = KNOWN_PREFIXES.find(({ prefix }) => value.startsWith(prefix));
  return {
    length: value.length,
    prefix: known?.prefix ?? null,
    prefixKind: known?.kind ?? null,
    entropy: Math.round(measureEntropy(value) * 10) / 10,
    dummy: DUMMY_PATTERNS.find(({ test }) => test(value))?.name ?? null,
  };
}

// region | Helpers

/** Type prefixes that vendors give their keys, longest first within a vendor so that the more specific one wins. */
const KNOWN_PREFIXES: ReadonlyArray<{ prefix: string; kind: string }> = [
  { prefix: 'sk_live_', kind: 'Stripe live secret key' },
  { prefix: 'sk_test_', kind: 'Stripe test secret key' },
  { prefix: 'pk_live_', kind: 'Stripe live publishable key' },
  { prefix: 'pk_test_', kind: 'Stripe test publishable key' },
  { prefix: 'rk_live_', kind: 'Stripe live restricted key' },
  { prefix: 'rk_test_', kind: 'Stripe test restricted key' },
  { prefix: 'AKIA', kind: 'AWS long-term access key ID' },
  { prefix: 'ASIA', kind: 'AWS temporary access key ID' },
  { prefix: 'github_pat_', kind: 'GitHub fine-grained token' },
  { prefix: 'ghp_', kind: 'GitHub personal access token' },
  { prefix: 'gho_', kind: 'GitHub OAuth token' },
  { prefix: 'ghu_', kind: 'GitHub user-to-server token' },
  { prefix: 'ghs_', kind: 'GitHub server-to-server token' },
  { prefix: 'ghr_', kind: 'GitHub refresh token' },
  { prefix: 'glpat-', kind: 'GitLab personal access token' },
  { prefix: 'xoxb-', kind: 'Slack bot token' },
  { prefix: 'xoxp-', kind: 'Slack user token' },
  { prefix: 'xoxa-', kind: 'Slack app token' },
  { prefix: 'AIza', kind: 'Google API key' },
  { prefix: 'npm_', kind: 'npm access token' },
  { prefix: 'sk-ant-', kind: 'Anthropic API key' },
  { prefix: 'sk-proj-', kind: 'OpenAI project key' },
  { prefix: '-----BEGIN ', kind: 'PEM block' },
];

/**
 * Patterns that mark a placeholder rather than a credential, checked in order. `test` is not among them, because a
 * vendor's test key is a real credential, which its prefix reports.
 */
const DUMMY_PATTERNS: ReadonlyArray<{ name: string; test: (value: string) => boolean }> = [
  ...['example', 'changeme', 'dummy', 'placeholder', 'sample', 'fake', 'redacted'].map((word) => ({
    name: word,
    test: (value: string) => value.toLowerCase().includes(word),
  })),
  { name: 'your', test: (value) => /(?<![a-z])your[\s_-]/i.test(value) },
  { name: 'xxx', test: (value) => value.toLowerCase().includes('xxx') },
  { name: 'repeated-character', test: (value) => value.length > 1 && new Set(value).size === 1 },
  { name: 'few-distinct-characters', test: (value) => value.length >= 8 && new Set(value).size <= 3 },
  { name: 'ascending-run', test: isAscendingRun },
  { name: 'template', test: (value) => /^<.*>$|^\$\{.*\}$/s.test(value) },
];

/**
 * Reports whether a value of at least six characters ascends by one code point at each character, with `0` also
 * following `9`, as in `1234567890`.
 */
function isAscendingRun(value: string): boolean {
  if (value.length < 6) return false;
  for (let index = 1; index < value.length; index += 1) {
    const previous = value[index - 1] ?? '';
    const current = value[index] ?? '';
    const isNext =
      current.codePointAt(0) === (previous.codePointAt(0) ?? NaN) + 1 || (previous === '9' && current === '0');
    if (!isNext) return false;
  }
  return true;
}

/** Returns the Shannon entropy of a value's characters, in bits per character. */
function measureEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const character of value) counts.set(character, (counts.get(character) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const share = count / value.length;
    entropy -= share * Math.log2(share);
  }
  return entropy;
}

// endregion | Helpers
