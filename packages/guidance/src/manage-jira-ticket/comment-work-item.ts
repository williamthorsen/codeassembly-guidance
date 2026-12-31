import { isRecord } from '../lib/type-guards.ts';
import { describeTwgFailure, parseEnvelope, type RunTwg, type TwgEnvelope } from './twg.ts';

/** A post's Markdown file, which the caller has already written, and the plain text of its first block. */
export interface PostRequest {
  firstLine: string;
  markdownPath: string;
}

/**
 * What a post did: `posted` is `made` or `skipped`, and `commentId` is the id of the comment that it made or found, or
 * null when it did not read the comments after a post or they did not contain it.
 */
export interface PostResult {
  commentId: string | null;
  posted: 'made' | 'skipped';
}

/** A post's outcome: its result, a diagnostic when its comment was not found again, or the error of a failed call. */
export type PostOutcome = { diagnostic: string | null; ok: true; result: PostResult } | { error: string; ok: false };

/**
 * Posts the Markdown as a comment on the work item unless a comment's text already opens with the post's first line,
 * and returns the id of the comment made or found. Under `readBack`, it reads the comments again after a post and takes
 * the newest one that opens with the first line, so that the id does not depend on the create call's output.
 *
 * A failed create is never retried, because a second call would duplicate the post.
 */
export async function postComment(
  key: string,
  post: PostRequest,
  runTwg: RunTwg,
  { readBack }: { readBack: boolean },
): Promise<PostOutcome> {
  const firstLine = collapseWhitespace(post.firstLine);
  const before = await readComments(key, runTwg);
  if (typeof before === 'string') {
    return { error: before, ok: false };
  }
  const existing = findNewestMatch(before, firstLine);
  if (existing !== undefined) {
    return { diagnostic: null, ok: true, result: { commentId: existing.id, posted: 'skipped' } };
  }

  const created = parseEnvelope(
    await runTwg([
      'jira',
      'workitem',
      'comment',
      'create',
      '--issue-id',
      key,
      '--body-file',
      post.markdownPath,
      '--body-format',
      'markdown',
    ]),
  );
  if (!created.ok) {
    return {
      error: `${describeTwgFailure('jira workitem comment create', created)}; check the work item before posting again`,
      ok: false,
    };
  }

  if (!readBack) {
    return { diagnostic: null, ok: true, result: { commentId: null, posted: 'made' } };
  }
  const after = await readComments(key, runTwg);
  const made = typeof after === 'string' ? undefined : findNewestMatch(after, firstLine);
  const diagnostic =
    made === undefined
      ? `the comment was posted, but ${typeof after === 'string' ? after : 'the comments read after the post did not contain it'}; do not post again`
      : null;
  return { diagnostic, ok: true, result: { commentId: made?.id ?? null, posted: 'made' } };
}

/**
 * Reads the plain text of an ADF document's first top-level block, whatever its type: its text nodes in order, with
 * hard breaks read as spaces and whitespace collapsed. Returns an empty string when the document does not have one.
 */
export function readFirstLine(adf: unknown): string {
  const content = isRecord(adf) ? adf['content'] : undefined;
  const first: unknown = Array.isArray(content) ? content[0] : undefined;
  return collapseWhitespace(collectText(first));
}

// region | Helpers

const COMMENT_PAGE_SIZE = 100;

const TEXT_BLOCKS: ReadonlySet<string> = new Set(['codeBlock', 'heading', 'paragraph']);

/** A comment's id, or null when TWG did not report one, and its plain text with whitespace collapsed. */
interface CommentText {
  id: string | null;
  text: string;
}

/** Collapses each whitespace run to one space and trims the ends. */
function collapseWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

/** Joins the text of `node` and its descendants, separating nested blocks and reading a hard break as a space. */
function collectText(node: unknown): string {
  if (!isRecord(node)) {
    return '';
  }
  if (node['type'] === 'text') {
    return typeof node['text'] === 'string' ? node['text'] : '';
  }
  if (node['type'] === 'hardBreak') {
    return ' ';
  }
  const content = node['content'];
  if (!Array.isArray(content)) {
    return '';
  }
  // A text block holds inline nodes, which join directly; any other node holds blocks, which join with a space.
  const separator = typeof node['type'] === 'string' && TEXT_BLOCKS.has(node['type']) ? '' : ' ';
  return content.map((child) => collectText(child)).join(separator);
}

/** States that a call failed, or that its output did not have the expected shape. */
function describeCallFailure(call: string, envelope: TwgEnvelope): string {
  return envelope.ok ? `could not read the output of twg ${call}` : describeTwgFailure(call, envelope);
}

/** Returns the last comment, in TWG's oldest-first order, whose text opens with `firstLine`. */
function findNewestMatch(comments: readonly CommentText[], firstLine: string): CommentText | undefined {
  return comments.findLast((comment) => comment.text.startsWith(firstLine));
}

/**
 * Reads every comment on the work item, oldest first, following `pageInfo.nextCursor` until `hasNextPage` is false.
 * Returns the error to report when a page fails, has another shape, or reports a next page without a cursor.
 */
async function readComments(key: string, runTwg: RunTwg): Promise<CommentText[] | string> {
  const call = 'jira workitem comment query';
  const comments: CommentText[] = [];
  let cursor: string | undefined;
  for (;;) {
    const args = ['jira', 'workitem', 'comment', 'query', '--issue-id', key, '--first', String(COMMENT_PAGE_SIZE)];
    if (cursor !== undefined) {
      args.push('--after', cursor);
    }
    const page = parseEnvelope(await runTwg(args));
    if (!page.ok || !Array.isArray(page.data) || !isRecord(page.pageInfo)) {
      return describeCallFailure(call, page);
    }
    for (const comment of page.data) {
      const id = isRecord(comment) ? comment['id'] : undefined;
      comments.push({
        id: typeof id === 'string' ? id : null,
        text: collapseWhitespace(collectText(isRecord(comment) ? comment['body'] : undefined)),
      });
    }
    if (page.pageInfo['hasNextPage'] !== true) {
      return comments;
    }
    const next = page.pageInfo['nextCursor'];
    if (typeof next !== 'string' || next === '') {
      return `twg ${call} reported another page without a cursor`;
    }
    cursor = next;
  }
}

// endregion | Helpers
