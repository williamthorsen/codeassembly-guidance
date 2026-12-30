import type { NewObservation } from '@williamthorsen/kb/store';

import type { LedeQuality } from '../lede-corpus/lede-quality.ts';
import {
  AGENT_LEDE_HEADING,
  COMMENT_HEADING,
  LEDE_DECISION_TAG,
  MERGED_LEDE_HEADING,
} from '../lede-corpus/lede-sections.ts';
import type { LedeEpisode, LedeVerdict } from './types.ts';

/** A prepared decision: the observation to write and the verdict that it declares. */
export interface PreparedDecision {
  /** The verdict derived for this decision, reported so that a caller states the same one that the record declares. */
  verdict: LedeVerdict;
  observation: NewObservation;
}

/**
 * Composes a lede decision as a knowledge-base observation, which `kb`'s writer renders and validates. A decision is a
 * third consumer of the observation substrate rather than a record type of its own, so it has the same typed core
 * fields that every captured observation does and stores its change identity, doctrine fingerprint, and provenance in
 * `extra`.
 *
 * Tags name the group (`lede-decision`), the work type under a `type:` namespace, `breaking` for a change whose type
 * declared the marker, the verdict, and the rating under a `quality:` namespace. The namespaces keep a work type or a
 * rating from colliding with the topical tags that an event already uses: A bare `fix` already means a solved-problem
 * episode. `breaking` needs none: Existing events do not use it topically, and it matches the label that `create-pr`
 * and `create-ticket` derive from the same marker.
 *
 * The verdict is derived from whether the two ledes differ, which also decides whether the body includes a merged
 * section. One derivation determines both, so the verdict and the sections can never describe different episodes.
 */
export function prepareDecision(input: {
  episode: LedeEpisode;
  quality: LedeQuality;
  comment: string;
  context: { cwd: string; session?: string; repo?: string };
  harness: string | null;
  id: string;
  capturedAt: string;
}): PreparedDecision {
  const { episode, quality, context, harness, id, capturedAt } = input;
  const { identity } = episode;
  const verdict: LedeVerdict = episode.differ ? 'revised' : 'accepted';

  const extra: Record<string, unknown> = {
    quality,
    type: identity.type,
    tier: identity.tier,
    ...(identity.breaking && { breaking: true }),
    ...(identity.scope !== undefined && { scope: identity.scope }),
    pr: identity.pr,
    'merge-commit': identity.mergeCommit,
    ...(identity.ticket !== undefined && { ticket: identity.ticket }),
    'doctrine-hash': episode.doctrineHash,
    ...(episode.agentsVersion !== undefined && { 'agents-version': episode.agentsVersion }),
    ...(context.repo !== undefined && { repo: context.repo }),
    ...(harness !== null && { harness }),
  };

  const observation: NewObservation = {
    id,
    createdAt: capturedAt,
    ...(context.session !== undefined && { session: context.session }),
    cwd: context.cwd,
    title: `Lede ${verdict} for ${identity.scope === undefined ? '' : `${identity.scope} `}#${identity.pr}, rated ${quality}`,
    tags: [
      LEDE_DECISION_TAG,
      `type:${identity.type}`,
      ...(identity.breaking ? ['breaking'] : []),
      verdict,
      `quality:${quality}`,
    ],
    addressedBy: [],
    extra,
    body: composeBody({ episode, comment: input.comment }),
  };

  return { verdict, observation };
}

// region | Helpers

/** Renders the decision body: the agent's lede, the merged lede when it differs, and the comment when one was given. */
function composeBody(input: { episode: LedeEpisode; comment: string }): string {
  const sections = [`## ${AGENT_LEDE_HEADING}\n\n${input.episode.agentLede}`];
  if (input.episode.differ) {
    sections.push(`## ${MERGED_LEDE_HEADING}\n\n${input.episode.mergedLede}`);
  }
  const comment = input.comment.trim();
  if (comment.length > 0) {
    sections.push(`## ${COMMENT_HEADING}\n\n${comment}`);
  }
  return `${sections.join('\n\n')}\n`;
}

// endregion | Helpers
