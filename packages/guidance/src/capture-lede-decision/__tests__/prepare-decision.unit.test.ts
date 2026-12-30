import { describe, expect, it } from 'vitest';

import type { LedeQuality } from '../../lede-corpus/lede-quality.ts';
import { prepareDecision } from '../prepare-decision.ts';
import type { LedeEpisode } from '../types.ts';

const ID = '01HZZZZZZZZZZZZZZZZZZZZZZZZ';
const CAPTURED_AT = '2026-07-30T20:41:17Z';

const AGENT_LEDE = 'Rulebooks can now address a file by linking to it.';
const MERGED_LEDE = 'Rulebooks can now address a file by linking to it: a Markdown link reaches each harness.';

describe(prepareDecision, () => {
  it('writes the group, the namespaced work type, the verdict, and the namespaced rating as tags', () => {
    const { observation } = prepareDecision(decisionFor({ differ: true, quality: 'strong' }));

    expect(observation.tags).toEqual(['lede-decision', 'type:feat', 'revised', 'quality:strong']);
  });

  it('marks a breaking change with the field and the tag, for which the doctrine sets a longer contract', () => {
    const { observation } = prepareDecision({
      ...decisionFor({}),
      episode: { ...episodeFor({}), identity: { ...IDENTITY, breaking: true } },
    });

    expect(observation.extra['breaking']).toBe(true);
    expect(observation.tags).toEqual(['lede-decision', 'type:feat', 'breaking', 'revised', 'quality:strong']);
  });

  it('leaves a non-breaking change unmarked rather than writing the negative on every record', () => {
    const { observation } = prepareDecision(decisionFor({}));

    expect(observation.extra).not.toHaveProperty('breaking');
    expect(observation.tags).toEqual(['lede-decision', 'type:feat', 'revised', 'quality:strong']);
  });

  it('records the rating as a field, where the exemplar selector reads a record', () => {
    const { observation } = prepareDecision(decisionFor({ quality: 'exemplary' }));

    expect(observation.extra['quality']).toBe('exemplary');
  });

  it('records the change identity and the doctrine fingerprint as fields', () => {
    const { observation } = prepareDecision(decisionFor({}));

    expect(observation.extra).toMatchObject({
      type: 'feat',
      tier: 'public',
      scope: 'agents',
      pr: '1124',
      'merge-commit': '35aa58d7',
      'doctrine-hash': 'sha256:abc',
    });
  });

  it('titles the decision so that recall names the verdict, the change, and the rating', () => {
    const { observation } = prepareDecision(decisionFor({ differ: true, quality: 'good' }));

    expect(observation.title).toBe('Lede revised for agents #1124, rated good');
  });

  it('omits the scope from the fields and from the title for a change that names none', () => {
    const { scope: _scope, ...identity } = IDENTITY;

    const { observation } = prepareDecision({
      ...decisionFor({ differ: true, quality: 'good' }),
      episode: { ...episodeFor({}), identity },
    });

    expect(observation.extra).not.toHaveProperty('scope');
    expect(observation.title).toBe('Lede revised for #1124, rated good');
  });

  it('takes the id and the capture timestamp as given', () => {
    const { observation } = prepareDecision(decisionFor({}));

    expect(observation.id).toBe(ID);
    expect(observation.createdAt).toBe(CAPTURED_AT);
    expect(observation.addressedBy).toEqual([]);
  });

  it('derives a revised verdict when the two texts differ', () => {
    const prepared = prepareDecision(decisionFor({ differ: true }));

    expect(prepared.observation.tags).toContain('revised');
    expect(prepared.verdict).toBe('revised');
  });

  it('derives an accepted verdict when the two texts match', () => {
    const prepared = prepareDecision(decisionFor({ differ: false }));

    expect(prepared.observation.tags).toContain('accepted');
    expect(prepared.verdict).toBe('accepted');
  });

  it('records only the agent lede when the two texts match', () => {
    const { observation } = prepareDecision(decisionFor({ differ: false }));

    expect(observation.body).toContain('## Agent lede');
    expect(observation.body).not.toContain('## Merged lede');
  });

  it('records the merged lede whenever the two texts differ', () => {
    const { observation } = prepareDecision(decisionFor({ differ: true }));

    expect(observation.body).toContain(`## Merged lede\n\n${MERGED_LEDE}`);
  });

  it('omits the comment section when the author did not give a comment', () => {
    const { observation } = prepareDecision(decisionFor({ comment: '   \n' }));

    expect(observation.body).not.toContain('## Comment');
  });

  it('records a comment when the author explained the decision', () => {
    const { observation } = prepareDecision(decisionFor({ comment: 'Cut the setup clause.\n' }));

    expect(observation.body).toContain('## Comment\n\nCut the setup clause.');
  });

  it('omits every optional field that the episode and context did not supply', () => {
    const { observation } = prepareDecision(decisionFor({}));

    for (const key of ['ticket', 'agents-version', 'repo', 'harness']) {
      expect(observation.extra).not.toHaveProperty(key);
    }
    expect(observation).not.toHaveProperty('session');
  });

  it('records the optional fields that the episode and context did supply', () => {
    const { observation } = prepareDecision({
      ...decisionFor({}),
      episode: { ...episodeFor({}), agentsVersion: '1.2.3', identity: { ...IDENTITY, ticket: '1107' } },
      context: { cwd: '/tmp/work', session: 'session-abc', repo: 'owner/name' },
      harness: 'claude',
    });

    expect(observation.extra).toMatchObject({
      ticket: '1107',
      'agents-version': '1.2.3',
      repo: 'owner/name',
      harness: 'claude',
    });
    expect(observation.session).toBe('session-abc');
  });
});

// region | Helpers

const IDENTITY = {
  type: 'feat',
  tier: 'public',
  breaking: false,
  scope: 'agents',
  pr: '1124',
  mergeCommit: '35aa58d7',
} as const;

/** Builds a decision input over a minimal episode, applying the overrides that a test cares about. */
function decisionFor(overrides: {
  quality?: LedeQuality;
  differ?: boolean;
  comment?: string;
}): Parameters<typeof prepareDecision>[0] {
  return {
    episode: episodeFor(overrides),
    quality: overrides.quality ?? 'strong',
    comment: overrides.comment ?? '',
    context: { cwd: '/tmp/work' },
    harness: null,
    id: ID,
    capturedAt: CAPTURED_AT,
  };
}

/** Builds a minimal resolved episode without any optional field unless a test supplies one. */
function episodeFor(overrides: { differ?: boolean }): LedeEpisode {
  return {
    agentLede: AGENT_LEDE,
    mergedLede: MERGED_LEDE,
    differ: overrides.differ ?? true,
    identity: { ...IDENTITY },
    doctrineHash: 'sha256:abc',
  };
}

// endregion | Helpers
