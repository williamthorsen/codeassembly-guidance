import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { EventImpact } from '@williamthorsen/kb/records';
import type { NewObservation } from '@williamthorsen/kb/store';

import { createKbStoreFixture } from './create-kb-store-fixture.ts';
import { makeScratchDir } from './make-scratch-dir.ts';

/** The fields of a fixture feedback observation; any field left out takes a fixed default. */
export interface SeedEvent {
  id: string;
  capturedAt?: string;
  summary?: string;
  tags?: string[];
  addressedBy?: string[];
  impact?: EventImpact;
  skill?: string;
  repo?: string;
  body?: string;
}

/**
 * Returns a ULID that ends in `tail` and is otherwise zeros, so that a test can name its ids by letter and keep their
 * order. `tail` must contain only Crockford base-32 characters.
 */
export function buildTestUlid(tail: string): string {
  return `01J${tail.padStart(23, '0')}`;
}

/**
 * Writes `events` into a new store of `layout` through `kb`'s own writers, and creates an isolated home whose `kb.yaml`
 * registers the store under `name` and as `feedback_kb`.
 */
export async function seedFeedbackStore(input: {
  layout: StoreLayout;
  events: readonly SeedEvent[];
  name?: string;
}): Promise<{ storePath: string; home: string }> {
  const name = input.name ?? 'fixture';
  const fixture = await createKbStoreFixture({
    layout: input.layout,
    records: input.events.map((event) => ({ key: event.id, kind: 'observation', observation: toObservation(event) })),
  });
  const home = makeScratchDir('feedback-home-');
  await mkdir(join(home, '.agents'), { recursive: true });
  await writeFile(
    join(home, '.agents', 'kb.yaml'),
    `feedback_kb: ${name}\nkbs:\n  ${name}:\n    path: ${fixture.root}\n`,
    'utf8',
  );
  return { storePath: fixture.root, home };
}

// region | Helpers

/** Maps a fixture event onto the observation that `kb`'s writers take. */
function toObservation(event: SeedEvent): NewObservation {
  return {
    id: event.id,
    createdAt: event.capturedAt ?? '2026-06-18T09:41:02Z',
    title: event.summary ?? `Summary of ${event.id}`,
    cwd: '/tmp/work',
    tags: event.tags ?? ['feedback'],
    addressedBy: event.addressedBy ?? [],
    ...(event.impact !== undefined && { impact: event.impact }),
    extra: {
      ...(event.skill !== undefined && { skill: event.skill }),
      ...(event.repo !== undefined && { repo: event.repo }),
    },
    body: `${event.body ?? 'Body.'}\n`,
  };
}

// endregion | Helpers
