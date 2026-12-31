import type { KbAssertion } from '@williamthorsen/kb/records';
import type { AssertionChanges, KbStoredAssertion } from '@williamthorsen/kb/store';

/**
 * Projects a legacy note's record onto `kb`'s layout-independent model, as `kb`'s reader does for a legacy store, so
 * that the helper reports one record shape in both layouts. `path` is the note's slash-separated path relative to the
 * store's root. The body drops the newline that separates it from the frontmatter, as the reader's body does.
 */
export function toStoredAssertion(record: KbAssertion, path: string): KbStoredAssertion {
  return {
    recordType: 'assertion',
    path,
    title: record.title,
    createdAt: record.created,
    updatedAt: record.updated,
    ...(record.lastVerified !== undefined && { verifiedAt: record.lastVerified }),
    tags: record.tags,
    addressedBy: record.addressedBy,
    ...(record.supersedes !== undefined && { supersedes: record.supersedes }),
    extra: {
      ...record.extra,
      ...(record.supersededBy !== undefined && { 'superseded-by': record.supersededBy }),
    },
    body: record.body.startsWith('\n') ? record.body.slice(1) : record.body,
  };
}

/**
 * Applies an operation's changes to a legacy note's record, restoring the frontmatter separator that
 * `toStoredAssertion` dropped from a changed body.
 */
export function applyLegacyChanges(record: KbAssertion, changes: AssertionChanges): KbAssertion {
  return {
    ...record,
    ...(changes.title !== undefined && { title: changes.title }),
    ...(changes.body !== undefined && { body: record.body.startsWith('\n') ? `\n${changes.body}` : changes.body }),
    ...(changes.tags !== undefined && { tags: changes.tags }),
    ...(changes.addressedBy !== undefined && { addressedBy: changes.addressedBy }),
    ...(changes.updatedAt !== undefined && { updated: changes.updatedAt }),
    ...(changes.verifiedAt !== undefined && { lastVerified: changes.verifiedAt }),
  };
}
