import { isRecord } from '../lib/type-guards.ts';
import { describeTwgFailure, parseEnvelope, type RunTwg, type TwgEnvelope } from './twg.ts';

/** What a close run does: post the body unless already posted, then transition the work item unless already done. */
export interface CloseRequest {
  doneStatus: string;
  key: string;
  post: PostRequest | undefined;
}

/** A post's Markdown file, which the caller has already written, and the plain text of its first block. */
export interface PostRequest {
  firstLine: string;
  markdownPath: string;
}

/** What became of one write: made, skipped by its check, not asked for, or not reached because an earlier call failed. */
export type StepOutcome = 'made' | 'not-requested' | 'not-run' | 'skipped';

/** The fields reported for every close run. `status` is the status read before the transition, or null when unread. */
export interface CloseResult {
  error?: string;
  posted: StepOutcome;
  status: { category: string; name: string } | null;
  transitioned: StepOutcome;
}

/** A close run's result. `ok` is false when a `twg` call failed or returned output that could not be read. */
export interface CloseOutcome {
  ok: boolean;
  result: CloseResult;
}

/**
 * Posts a comment on a Jira work item and transitions it to `doneStatus`, deciding each write on its own so that a
 * rerun neither posts twice nor transitions a done item. The post is skipped when a comment's text already opens with
 * the post's first line, and the transition when the status category is `done`, whatever the status's name.
 *
 * A failed call ends the run at that call; a write is never retried, because a second comment would duplicate the post.
 */
export async function closeWorkItem(request: CloseRequest, runTwg: RunTwg): Promise<CloseOutcome> {
  const result: CloseResult = {
    posted: request.post === undefined ? 'not-requested' : 'not-run',
    status: null,
    transitioned: 'not-run',
  };

  if (request.post !== undefined) {
    const texts = await readCommentTexts(request.key, runTwg);
    if (typeof texts === 'string') {
      return fail(result, texts);
    }

    const firstLine = collapseWhitespace(request.post.firstLine);
    if (texts.some((text) => text.startsWith(firstLine))) {
      result.posted = 'skipped';
    } else {
      const created = parseEnvelope(
        await runTwg([
          'jira',
          'workitem',
          'comment',
          'create',
          '--issue-id',
          request.key,
          '--body-file',
          request.post.markdownPath,
          '--body-format',
          'markdown',
        ]),
      );
      if (!created.ok) {
        return fail(
          result,
          `${describeTwgFailure('jira workitem comment create', created)}; check the work item before posting again`,
        );
      }
      result.posted = 'made';
    }
  }

  const viewed = parseEnvelope(await runTwg(['jira', 'workitem', 'get', request.key, '--fields', 'status']));
  const status = viewed.ok ? parseStatus(viewed.data) : null;
  if (status === null) {
    return fail(result, describeCallFailure('jira workitem get', viewed));
  }
  result.status = status;

  if (status.category === 'done') {
    result.transitioned = 'skipped';
    return { ok: true, result };
  }

  const transitioned = parseEnvelope(
    await runTwg(['jira', 'workitem', 'transition', '--id', request.key, '--transition-id', request.doneStatus]),
  );
  if (!transitioned.ok) {
    return fail(result, describeTwgFailure('jira workitem transition', transitioned));
  }
  result.transitioned = 'made';
  return { ok: true, result };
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

/** Collapses each whitespace run to one space and trims the ends. */
function collapseWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

/** States that a call failed, or that its output did not have the expected shape. */
function describeCallFailure(call: string, envelope: TwgEnvelope): string {
  return envelope.ok ? `could not read the output of twg ${call}` : describeTwgFailure(call, envelope);
}

/** Records `error` on `result` and returns the failed outcome. */
function fail(result: CloseResult, error: string): CloseOutcome {
  return { ok: false, result: { ...result, error } };
}

/** Reads `[0].status`'s name and status-category key from `get`'s data, or null when either is absent. */
function parseStatus(data: unknown): CloseResult['status'] {
  const item: unknown = Array.isArray(data) ? data[0] : undefined;
  const status = isRecord(item) ? item['status'] : undefined;
  const category = isRecord(status) ? status['statusCategory'] : undefined;
  if (!isRecord(status) || typeof status['name'] !== 'string' || !isRecord(category)) {
    return null;
  }
  return typeof category['key'] === 'string' ? { category: category['key'], name: status['name'] } : null;
}

/**
 * Reads the plain text of every comment on the work item, following `pageInfo.nextCursor` until `hasNextPage` is
 * false. Returns the error to report when a page fails, has another shape, or reports a next page without a cursor.
 */
async function readCommentTexts(key: string, runTwg: RunTwg): Promise<string[] | string> {
  const call = 'jira workitem comment query';
  const texts: string[] = [];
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
      texts.push(collapseWhitespace(collectText(isRecord(comment) ? comment['body'] : undefined)));
    }
    if (page.pageInfo['hasNextPage'] !== true) {
      return texts;
    }
    const next = page.pageInfo['nextCursor'];
    if (typeof next !== 'string' || next === '') {
      return `twg ${call} reported another page without a cursor`;
    }
    cursor = next;
  }
}

// endregion | Helpers
