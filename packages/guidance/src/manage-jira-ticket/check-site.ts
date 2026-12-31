import { isRecord } from '../lib/type-guards.ts';
import { type CommandResult, parseEnvelope, type RunTwg, type TwgFailure } from './twg.ts';

/**
 * The site that the work item belongs to, and whether TWG's token reaches it. `activeSite` is the target site when the
 * token reaches it, and null otherwise.
 */
export interface SiteCheck {
  activeSite: string | null;
  match: boolean;
  targetSite: string;
}

/** Why a site check failed: the token does not reach the site, consent or a sign-in is missing, or `access` failed. */
export type SiteCheckReason = 'access-failed' | 'no-consent' | 'not-signed-in' | 'unreachable';

/** A site check, with the reason and the facts that its refusal states when it does not match. */
export interface SiteDiagnosis {
  check: SiteCheck;
  failure: TwgFailure | null;
  reachableSites: string[];
  reason: SiteCheckReason | null;
}

/** States why the token cannot be used on the target site, naming the step that fixes it. */
export function describeSiteRefusal(diagnosis: SiteDiagnosis): string {
  const site = diagnosis.check.targetSite;
  switch (diagnosis.reason) {
    case null:
      return `twg's token reaches ${site}.`;
    case 'unreachable': {
      const reached = diagnosis.reachableSites.length === 0 ? 'none' : diagnosis.reachableSites.join(', ');
      return `twg's token cannot reach ${site}; it reaches ${reached}. Run \`twg login --site ${site}\` in a terminal to sign in to it.`;
    }
    case 'no-consent':
      return "TWG's terms consent is not recorded. Run `twg setup` in a terminal, which records consent and signs in.";
    case 'not-signed-in': {
      const remedy = diagnosis.failure?.remediation ?? 'twg login';
      return `${diagnosis.failure?.message ?? 'twg is not signed in.'} Run \`${remedy}\` in a terminal.`;
    }
    case 'access-failed':
      return `could not read the sites that twg's token reaches: ${diagnosis.failure?.message ?? 'twg access failed'}`;
  }
}

/**
 * Returns the lowercase host of a ticket URL, a base URL, or a bare host, without its port. Throws when `target` is not
 * a URL or a host.
 */
export function normalizeSite(target: string): string {
  const trimmed = target.trim();
  const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  let hostname: string;
  try {
    hostname = new URL(candidate).hostname;
  } catch (error) {
    throw new Error(`not a URL or a host: '${target}'`, { cause: error });
  }
  if (hostname === '') {
    throw new Error(`not a URL or a host: '${target}'`);
  }
  return hostname.toLowerCase();
}

/**
 * Asks `twg access` whether the token reaches `target`'s site, without changing any state. When `access` fails, reads
 * `twg consent --status` to tell missing consent, which `twg setup` fixes along with a sign-in, from other failures.
 */
export async function readSiteCheck(target: string, runTwg: RunTwg): Promise<SiteDiagnosis> {
  const targetSite = normalizeSite(target);
  const access = parseEnvelope(await runTwg(['access', '--site-filter', targetSite]));
  if (access.ok) {
    const reachableSites = readSites(access.data);
    const match = reachableSites.includes(targetSite);
    return {
      check: { activeSite: match ? targetSite : null, match, targetSite },
      failure: null,
      reachableSites,
      reason: match ? null : 'unreachable',
    };
  }

  const consented = readConsented(await runTwg(['consent', '--status']));
  let reason: SiteCheckReason = 'access-failed';
  if (!consented) {
    reason = 'no-consent';
  } else if (access.code === 'AUTH_REQUIRED') {
    reason = 'not-signed-in';
  }
  return { check: { activeSite: null, match: false, targetSite }, failure: access, reachableSites: [], reason };
}

// region | Helpers

/** Reads whether `consent --status` reports consent; its JSON states `accepted` at the top level, not under `data`. */
function readConsented(result: CommandResult): boolean {
  if (result.exitCode !== 0) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    return isRecord(parsed) && parsed['accepted'] === true;
  } catch {
    return false;
  }
}

/** Reads the hosts of `access`'s `data.sites[].url`, skipping an entry that is not a URL. */
function readSites(data: unknown): string[] {
  const sites = isRecord(data) ? data['sites'] : undefined;
  if (!Array.isArray(sites)) {
    return [];
  }
  const hosts: string[] = [];
  for (const site of sites) {
    const url = isRecord(site) ? site['url'] : undefined;
    if (typeof url === 'string') {
      try {
        hosts.push(normalizeSite(url));
      } catch {
        // Skip an entry that does not name a host.
      }
    }
  }
  return hosts;
}

// endregion | Helpers
