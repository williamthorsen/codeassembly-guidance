import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { KB_MEMEX_RECORD_TYPES, KB_MEMEX_SIDECARS } from '@williamthorsen/kb/layout';
import { stringify } from 'yaml';

import { makeSmokeScratchDir } from './smoke-scratch.ts';

/** Creates an empty memex store, whose `store.yaml` declares `kb`'s record types and sidecars, and returns its path. */
export function makeMemexSmokeStore(prefix: string): string {
  const storePath = makeSmokeScratchDir(prefix);
  const manifest = {
    'spec-version': 1,
    id: 'smoke-kb',
    title: 'Smoke-test knowledge base',
    scope: 'Records that the bundle smoke tests write.',
    visibility: 'private',
    sidecars: [...KB_MEMEX_SIDECARS],
    'record-types': KB_MEMEX_RECORD_TYPES,
  };
  writeFileSync(path.join(storePath, 'store.yaml'), stringify(manifest), 'utf8');
  return storePath;
}
