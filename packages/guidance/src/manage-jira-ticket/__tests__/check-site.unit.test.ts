import { describe, expect, it } from 'vitest';

import { describeSiteRefusal, normalizeSite, readSiteCheck, type SiteDiagnosis } from '../check-site.ts';
import type { CommandResult } from '../twg.ts';

const SITE = 'example.atlassian.net';

const ACCESS_REACHABLE = JSON.stringify({ data: { sites: [{ url: 'https://Example.atlassian.net' }] } });
const ACCESS_OTHER = JSON.stringify({ data: { sites: [{ url: 'https://other.atlassian.net' }] } });
const AUTH_REQUIRED = JSON.stringify({
  error: { code: 'AUTH_REQUIRED', remediation: { command: 'twg login --force' }, summary: 'Not signed in to TWG.' },
  ok: false,
});
const NETWORK_ERROR = JSON.stringify({ error: { code: 'TWG_NETWORK_ERROR', message: 'fetch failed' }, ok: false });
const CONSENT_ACCEPTED = JSON.stringify({ accepted: true, consentPath: '/home/user/.config/twg/consent.json' });
const CONSENT_MISSING = JSON.stringify({ accepted: false });

describe(normalizeSite, () => {
  it.each([
    ['a ticket URL', 'https://Example.atlassian.net/browse/ABC-42'],
    ['a base URL with a trailing slash', 'https://example.atlassian.net/browse/'],
    ['a bare host', 'example.atlassian.net'],
    ['a host with a port', 'example.atlassian.net:443'],
  ])('returns the lowercase host of %s', (_label, target) => {
    expect(normalizeSite(target)).toBe(SITE);
  });

  it('throws on a value that is not a URL or a host', () => {
    expect(() => normalizeSite('https://')).toThrow("not a URL or a host: 'https://'");
  });
});

describe(readSiteCheck, () => {
  it('matches when the token reaches the target site, with one access call', async () => {
    const twg = fakeTwg({ access: ok(ACCESS_REACHABLE) });

    const diagnosis = await readSiteCheck('https://example.atlassian.net/browse/ABC-1', twg.run);

    expect(twg.calls).toEqual([['access', '--site-filter', SITE]]);
    expect(diagnosis).toEqual({
      check: { activeSite: SITE, match: true, targetSite: SITE },
      failure: null,
      reachableSites: [SITE],
      reason: null,
    });
  });

  it('reports an unreachable site when access lists other sites', async () => {
    const diagnosis = await readSiteCheck(SITE, fakeTwg({ access: ok(ACCESS_OTHER) }).run);

    expect(diagnosis).toMatchObject({
      check: { activeSite: null, match: false, targetSite: SITE },
      reachableSites: ['other.atlassian.net'],
      reason: 'unreachable',
    });
  });

  it('does not tolerate a subdomain of a reachable site', async () => {
    const diagnosis = await readSiteCheck(`jira.${SITE}`, fakeTwg({ access: ok(ACCESS_REACHABLE) }).run);

    expect(diagnosis.reason).toBe('unreachable');
  });

  it('reports a missing sign-in when access requires one and consent is recorded', async () => {
    const twg = fakeTwg({ access: failed(77, AUTH_REQUIRED), consent: ok(CONSENT_ACCEPTED) });

    const diagnosis = await readSiteCheck(SITE, twg.run);

    expect(twg.calls).toEqual([
      ['access', '--site-filter', SITE],
      ['consent', '--status'],
    ]);
    expect(diagnosis.reason).toBe('not-signed-in');
  });

  it.each([
    ['reports accepted: false', ok(CONSENT_MISSING)],
    ['fails', failed(1, '')],
  ])('reports missing consent when access fails and consent --status %s', async (_label, consent) => {
    const diagnosis = await readSiteCheck(SITE, fakeTwg({ access: failed(77, AUTH_REQUIRED), consent }).run);

    expect(diagnosis.reason).toBe('no-consent');
  });

  it('reports another access failure as such', async () => {
    const twg = fakeTwg({ access: failed(1, NETWORK_ERROR), consent: ok(CONSENT_ACCEPTED) });

    const diagnosis = await readSiteCheck(SITE, twg.run);

    expect(diagnosis).toMatchObject({ failure: { message: 'fetch failed' }, reason: 'access-failed' });
  });
});

describe(describeSiteRefusal, () => {
  const check = { activeSite: null, match: false, targetSite: SITE };

  it('names the reachable sites and the sign-in command for an unreachable site', () => {
    expect(
      describeSiteRefusal({ check, failure: null, reachableSites: ['other.atlassian.net'], reason: 'unreachable' }),
    ).toBe(
      `twg's token cannot reach ${SITE}; it reaches other.atlassian.net. ` +
        `Run \`twg login --site ${SITE}\` in a terminal to sign in to it.`,
    );
  });

  it('says that the token reaches none when the list is empty', () => {
    expect(describeSiteRefusal({ check, failure: null, reachableSites: [], reason: 'unreachable' })).toContain(
      'it reaches none.',
    );
  });

  it('names twg setup for missing consent', () => {
    expect(describeSiteRefusal(diagnosisFor('no-consent'))).toBe(
      "TWG's terms consent is not recorded. Run `twg setup` in a terminal, which records consent and signs in.",
    );
  });

  it("repeats TWG's summary and remedy for a missing sign-in", () => {
    expect(describeSiteRefusal(diagnosisFor('not-signed-in'))).toBe(
      'Not signed in to TWG. Run `twg login --force` in a terminal.',
    );
  });

  it("repeats TWG's message for another access failure", () => {
    expect(describeSiteRefusal(diagnosisFor('access-failed'))).toBe(
      "could not read the sites that twg's token reaches: Not signed in to TWG.",
    );
  });

  /** Builds a failed diagnosis whose access call reported a missing sign-in. */
  function diagnosisFor(reason: SiteDiagnosis['reason']): SiteDiagnosis {
    return {
      check,
      failure: {
        code: 'AUTH_REQUIRED',
        exitCode: 77,
        message: 'Not signed in to TWG.',
        ok: false,
        remediation: 'twg login --force',
      },
      reachableSites: [],
      reason,
    };
  }
});

// region | Helpers

/** Builds a failed `twg` result. */
function failed(exitCode: number, stdout: string): CommandResult {
  return { exitCode, stderr: '', stdout };
}

/** Builds a `twg` stand-in that records each call and answers `access` and `consent`. */
function fakeTwg(results: { access: CommandResult; consent?: CommandResult }) {
  const calls: string[][] = [];
  function run(args: readonly string[]): Promise<CommandResult> {
    calls.push([...args]);
    const result = args[0] === 'access' ? results.access : results.consent;
    return result === undefined
      ? Promise.reject(new Error(`unexpected twg call: ${args.join(' ')}`))
      : Promise.resolve(result);
  }
  return { calls, run };
}

/** Builds a successful `twg` result. */
function ok(stdout: string): CommandResult {
  return { exitCode: 0, stderr: '', stdout };
}

// endregion | Helpers
