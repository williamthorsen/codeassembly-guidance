import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { parse as parseYaml } from 'yaml';

import { isEnoent, isRecord } from '../lib/type-guards.ts';

/** The channels from which a feed can read. */
export const SUPPORTED_CHANNELS = ['email'] as const;

/** One entry of `correspondence.feeds`. `channel` is any string here, so that an unsupported one can be reported. */
export interface Feed {
  name: string;
  channel: string;
  query: string;
  kb: string;
}

/** The feeds that the project's preferences declare, or why they could not be read. */
export type ReadFeedsOutcome = { ok: true; feeds: Feed[] } | { ok: false; error: 'invalid-config'; message: string };

const FEED_FIELDS = ['name', 'channel', 'query', 'kb'] as const;

/**
 * Reads `correspondence.feeds` from `<projectDir>/.agents/preferences.yaml` alone, never from the global preferences,
 * because a feed names one repository's correspondents. A missing file or key yields an empty list. A malformed feed
 * fails the whole config, naming its key path, so that an authoring error never ingests part of the correspondence.
 */
export async function readFeeds(input: { projectDir: string }): Promise<ReadFeedsOutcome> {
  const filePath = path.join(input.projectDir, '.agents', 'preferences.yaml');
  let document: unknown;
  try {
    document = parseYaml(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (isEnoent(error)) {
      return { ok: true, feeds: [] };
    }
    return { ok: false, error: 'invalid-config', message: `${filePath}: ${describeError(error)}` };
  }

  const correspondence = isRecord(document) ? document['correspondence'] : undefined;
  if (correspondence === undefined) {
    return { ok: true, feeds: [] };
  }
  const feeds = isRecord(correspondence) ? correspondence['feeds'] : undefined;
  if (!Array.isArray(feeds)) {
    return fail(filePath, 'correspondence.feeds', 'must be a list of feeds');
  }

  const parsed: Feed[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of feeds.entries()) {
    const keyPath = `correspondence.feeds[${index}]`;
    if (!isRecord(entry)) {
      return fail(filePath, keyPath, 'must be an object');
    }
    for (const field of FEED_FIELDS) {
      const value = entry[field];
      if (typeof value !== 'string' || value === '') {
        return fail(filePath, `${keyPath}.${field}`, 'must be a non-empty string');
      }
    }
    const feed = {
      name: String(entry['name']),
      channel: String(entry['channel']),
      query: String(entry['query']),
      kb: String(entry['kb']),
    };
    if (seen.has(feed.name)) {
      return fail(filePath, `${keyPath}.name`, `duplicates the feed name "${feed.name}"`);
    }
    seen.add(feed.name);
    parsed.push(feed);
  }
  return { ok: true, feeds: parsed };
}

/** Reports whether the helper can ingest a feed's channel. */
export function isSupportedChannel(channel: string): boolean {
  return SUPPORTED_CHANNELS.some((supported) => supported === channel);
}

// region | Helpers

/** Builds the `invalid-config` outcome for one key path. */
function fail(filePath: string, keyPath: string, problem: string): ReadFeedsOutcome {
  return { ok: false, error: 'invalid-config', message: `${filePath}: ${keyPath} ${problem}` };
}

// endregion | Helpers
