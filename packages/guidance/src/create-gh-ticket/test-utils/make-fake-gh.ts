import type { GhResult, GhRunner } from '../../shared/gh.ts';
import type { GuardDeps } from '../guard-text.ts';

/** Deps whose `gh` is a fake, with the argument list of every call that it received. */
export interface FakeGh {
  calls: string[][];
  deps: GuardDeps;
}

/**
 * Builds deps whose `gh` records each call and answers it from `respond`, or with an empty success when `respond`
 * returns `undefined`. The public-reference check sees `acme/site` as a public origin, the user as `me`, and every
 * referenced repository as one that GitHub does not show, unless `respond` answers the `api` call itself.
 */
export function makeFakeGh(
  respond: (args: readonly string[]) => Partial<GhResult> | undefined = () => undefined,
): FakeGh {
  const calls: string[][] = [];
  const gh: GhRunner = (args) => {
    calls.push([...args]);
    const answer = respond(args) ?? (args[0] === 'api' ? answerCheck(args) : {});
    return Promise.resolve({ exitCode: 0, stderr: '', stdout: '', ...answer });
  };
  return { calls, deps: { gh, readOriginUrl: () => Promise.resolve('git@github.com:acme/site.git') } };
}

// region | Helpers

/** Answers the check's GraphQL lookups: a public target, and a null node for each aliased repository. */
function answerCheck(args: readonly string[]): Partial<GhResult> {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  if (query.includes('viewer')) {
    return { stdout: JSON.stringify({ data: { repository: { visibility: 'PUBLIC' }, viewer: { login: 'me' } } }) };
  }
  const data: Record<string, null> = {};
  for (const [, alias = ''] of query.matchAll(/(r\d+): repository/g)) {
    data[alias] = null;
  }
  return { stdout: JSON.stringify({ data }) };
}

// endregion | Helpers
