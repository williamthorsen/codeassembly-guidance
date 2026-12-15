import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readFeeds } from '../read-feeds.ts';

const FEED = { name: 'client', channel: 'email', query: 'from:(@example.com)', kb: 'client' };

describe(readFeeds, () => {
  it('returns no feeds when the project does not have a preferences file', async () => {
    await expect(readFeeds({ projectDir: makeScratchDir('feeds-') })).resolves.toEqual({ ok: true, feeds: [] });
  });

  it('returns the declared feeds, including one whose channel is unsupported', async () => {
    const projectDir = await writePreferences({
      correspondence: { feeds: [FEED, { ...FEED, name: 'chat', channel: 'slack' }] },
    });
    await expect(readFeeds({ projectDir })).resolves.toEqual({
      ok: true,
      feeds: [FEED, { ...FEED, name: 'chat', channel: 'slack' }],
    });
  });

  it('refuses the whole config for a feed missing a field, naming its key path', async () => {
    const { kb: _omitted, ...feedWithoutKb } = FEED;
    const projectDir = await writePreferences({ correspondence: { feeds: [{ ...FEED, name: 'a' }, feedWithoutKb] } });
    const outcome = await readFeeds({ projectDir });
    expect(outcome).toMatchObject({ ok: false, error: 'invalid-config' });
    expect(outcome.ok ? '' : outcome.message).toContain('correspondence.feeds[1].kb must be a non-empty string');
  });

  it('refuses a duplicate feed name', async () => {
    const projectDir = await writePreferences({ correspondence: { feeds: [FEED, FEED] } });
    const outcome = await readFeeds({ projectDir });
    expect(outcome.ok ? '' : outcome.message).toContain(
      'correspondence.feeds[1].name duplicates the feed name "client"',
    );
  });
});

// region | Helpers

/** Writes a project `.agents/preferences.yaml` in a fresh directory, and returns the directory. */
async function writePreferences(document: unknown): Promise<string> {
  const projectDir = makeScratchDir('feeds-');
  await mkdir(join(projectDir, '.agents'), { recursive: true });
  await writeFile(join(projectDir, '.agents', 'preferences.yaml'), JSON.stringify(document), 'utf8');
  return projectDir;
}

// endregion | Helpers
