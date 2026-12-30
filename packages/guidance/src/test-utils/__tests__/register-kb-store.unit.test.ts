import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { registerKbStore } from '../register-kb-store.ts';

describe(registerKbStore, () => {
  it('registers the store under its name as the default store', async () => {
    const home = await registerKbStore({ name: 'fixture', storePath: '/tmp/store' });

    const registry = await readFile(join(home, '.agents', 'kb.yaml'), 'utf8');
    expect(registry).toBe('default_kb: fixture\nkbs:\n  fixture:\n    path: /tmp/store\n');
  });
});
