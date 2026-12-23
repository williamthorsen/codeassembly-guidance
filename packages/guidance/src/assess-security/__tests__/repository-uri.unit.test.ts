import { describe, expect, it } from 'vitest';

import { readRepositoryUri } from '../repository-uri.ts';

describe(readRepositoryUri, () => {
  it.each([
    ['https://github.com/example/shop.git', 'https://github.com/example/shop.git'],
    ['https://token:x-oauth@github.com/example/shop', 'https://github.com/example/shop'],
    ['ssh://git@git.example.com:2222/team/shop.git', 'ssh://git.example.com:2222/team/shop.git'],
    ['git@github.com:example/shop.git', 'https://github.com/example/shop.git'],
    ['github.com:example/shop', 'https://github.com/example/shop'],
  ])('returns %s as %s', (remote, uri) => {
    expect(readRepositoryUri('/repo', () => `${remote}\n`)).toBe(uri);
  });

  it.each(['/srv/git/shop.git', '../shop', 'file:///srv/git/shop.git'])(
    'returns null for the local remote %s',
    (remote) => {
      expect(readRepositoryUri('/repo', () => remote)).toBeNull();
    },
  );

  it('returns null when git cannot read the origin remote', () => {
    expect(
      readRepositoryUri('/repo', () => {
        throw new Error('git remote failed: No such remote');
      }),
    ).toBeNull();
  });

  it('asks git for the origin remote of the root', () => {
    const calls: Array<[readonly string[], string]> = [];
    readRepositoryUri('/repo', (args, root) => {
      calls.push([args, root]);
      return 'https://github.com/example/shop.git';
    });

    expect(calls).toStrictEqual([[['remote', 'get-url', 'origin'], '/repo']]);
  });
});
