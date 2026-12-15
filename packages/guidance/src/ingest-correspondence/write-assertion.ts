import type { AliasMap } from '@williamthorsen/kb';
import type { KbAssertion } from '@williamthorsen/kb/records';
import { findSource } from '@williamthorsen/kb/sources';

import { declareDomain, type DomainPlacement } from '../kb-add/declare-domain.ts';
import { prepareNote } from '../kb-add/prepare-note.ts';
import { writeNote } from '../kb-add/write-note.ts';
import { matchQuote } from './match-quote.ts';

/** What the agent derived from one source record: the quote on which it rests and its own statement. */
export interface AssertionInput {
  externalId: string;
  quote: string;
  statement: string;
  title: string;
  diataxis: string | null;
  folder: string | null;
  tags: string[];
}

/** The outcome of writing an assertion. */
export type WriteAssertionOutcome =
  | { ok: true; path: string; sourceLink: string; record: KbAssertion; placement?: DomainPlacement }
  | {
      ok: false;
      error: 'source-not-found' | 'quote-not-found' | 'collision' | 'invalid-args' | 'invalid-title';
      message: string;
    };

/**
 * Writes an assertion that cites the source record of `externalId`, refusing one whose quote does not occur in that
 * record's document. The body opens with the quote as a blockquote that links the record, followed by the statement,
 * so that the evidence for every assertion has one form.
 */
export async function writeAssertion(input: {
  storePath: string;
  assertion: AssertionInput;
  aliases: AliasMap;
  now: Date;
}): Promise<WriteAssertionOutcome> {
  const { assertion } = input;
  const found = await findSource({ storePath: input.storePath, externalId: assertion.externalId });
  if (found.status === 'absent') {
    return {
      ok: false,
      error: 'source-not-found',
      message: `the store does not contain a source record for ${assertion.externalId}; write the source first`,
    };
  }
  if (!matchQuote({ quote: assertion.quote, document: found.record.document })) {
    return {
      ok: false,
      error: 'quote-not-found',
      message: `the quote does not occur in the source record ${found.relativePath}; copy it from the record's document`,
    };
  }

  const prepared = prepareNote({
    args: {
      mode: 'write',
      kb: null,
      folder: assertion.folder,
      diataxis: assertion.diataxis,
      title: assertion.title,
      tags: assertion.tags,
      domainDescription: null,
      sources: [found.link],
      auto: false,
      shared: false,
    },
    aliases: input.aliases,
    now: input.now,
    body: composeBody({ quote: assertion.quote, link: found.link, statement: assertion.statement }),
  });

  const write = await writeNote({
    kbPath: input.storePath,
    folder: assertion.folder,
    title: assertion.title,
    record: prepared.record,
  });
  if (!write.ok) {
    switch (write.reason) {
      case 'collision':
        return { ok: false, error: 'collision', message: `a note already exists at ${write.existingPath}` };
      case 'invalid-folder':
        return { ok: false, error: 'invalid-args', message: write.message };
      case 'invalid-title':
        return { ok: false, error: 'invalid-title', message: write.message };
      default: {
        const _exhaustive: never = write;
        throw new Error(`unhandled WriteFailure: ${JSON.stringify(_exhaustive)}`);
      }
    }
  }

  const placement = await declareDomain({
    kbPath: input.storePath,
    notePath: write.path,
    description: null,
    auto: false,
  });
  return {
    ok: true,
    path: write.path,
    sourceLink: found.link,
    record: prepared.record,
    ...(placement !== undefined && { placement }),
  };
}

// region | Helpers

/** Composes the assertion body: the quote as a blockquote attributed to the source link, then the statement. */
function composeBody(input: { quote: string; link: string; statement: string }): string {
  const quoted = input.quote
    .trim()
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
  return `${quoted}\n>\n> Source: ${input.link}\n\n${input.statement.trim()}\n`;
}

// endregion | Helpers
