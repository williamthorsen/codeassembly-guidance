import { isRecord } from '../lib/type-guards.ts';
import { resolveChildIssueType } from './resolve-target.ts';
import { describeTwgFailure, parseEnvelope, type RunTwg } from './twg.ts';

/**
 * What a create call submits. `fieldsPath` names a JSON file, which the caller has already written, whose
 * `description` is the ADF description. `subtaskIssueType` replaces `issueType` under a level-0 parent, and is
 * undefined for an umbrella.
 */
export interface CreateRequest {
  fieldsPath: string;
  issueType: string;
  parent: string | undefined;
  projectKey: string;
  subtaskIssueType: string | undefined;
  summary: string;
}

/**
 * The fields reported for every run that made the create call. `key` is null when it could not be read, and `issueType`
 * is the type with which the work item was created.
 */
export interface CreateResult {
  issueType: string;
  key: string | null;
  parentSkipped: boolean;
  rawOutput: string;
}

/** A create run's result, and the diagnostics to report on stderr. `ok` is false when the result's key is null. */
export interface CreateOutcome {
  diagnostics: string[];
  ok: boolean;
  result: CreateResult;
}

/**
 * Creates one Jira work item through `twg`. A requested parent is checked first with `twg jira workitem get`, which
 * also reports its hierarchy level, from which the work item's issue type follows. A parent that the check rejects,
 * whose level cannot be read, or that cannot take the work item at that level is dropped and reported as skipped rather
 * than failing the create, which is the only call that can set one.
 *
 * The create command runs exactly once. When it fails, or its output does not yield a top-level `key`, the outcome is
 * not ok and contains the raw output, from which the caller reads the key: A second create would duplicate the item.
 */
export async function createWorkItem(request: CreateRequest, runTwg: RunTwg): Promise<CreateOutcome> {
  const diagnostics: string[] = [];

  let parent = request.parent;
  let issueType = request.issueType;
  if (parent !== undefined) {
    const view = parseEnvelope(await runTwg(['jira', 'workitem', 'get', parent, '--fields', 'issuetype']));
    const parentLevel = view.ok ? parseHierarchyLevel(view.data) : undefined;
    const placement = parentLevel === undefined ? undefined : resolveChildIssueType(request, parentLevel);
    if (!view.ok) {
      diagnostics.push(
        `parent ${parent} rejected; creating without it: ${describeTwgFailure('jira workitem get', view)}`,
      );
      parent = undefined;
    } else if (placement === undefined) {
      diagnostics.push(`could not read the hierarchy level of parent ${parent}; creating without it`);
      parent = undefined;
    } else if (placement.parentAllowed) {
      issueType = placement.issueType;
    } else {
      diagnostics.push(
        `parent ${parent} is at hierarchy level ${String(parentLevel)}, which cannot take a ${issueType}; ` +
          'creating without it',
      );
      parent = undefined;
    }
  }
  const parentSkipped = request.parent !== undefined && parent === undefined;

  const args = [
    'jira',
    'workitem',
    'create',
    '--space',
    request.projectKey,
    '--type',
    issueType,
    '--summary',
    request.summary,
    '--fields-json-input',
    request.fieldsPath,
  ];
  if (parent !== undefined) {
    args.push('--parent', parent);
  }
  const created = await runTwg(args);
  const envelope = parseEnvelope(created);

  if (!envelope.ok && created.exitCode !== 0) {
    diagnostics.push(`${describeTwgFailure('jira workitem create', envelope)}; check Jira before creating again`);
    return { diagnostics, ok: false, result: { issueType, key: null, parentSkipped, rawOutput: created.stdout } };
  }

  const key = envelope.ok ? parseKey(envelope.data) : null;
  if (key === null) {
    diagnostics.push('could not read a key from the twg create output; read it from rawOutput and do not create again');
  }
  return { diagnostics, ok: key !== null, result: { issueType, key, parentSkipped, rawOutput: created.stdout } };
}

// region | Helpers

/** Reads `[0].issuetype.hierarchyLevel` from `get`'s data, or undefined when it is not an integer. */
function parseHierarchyLevel(data: unknown): number | undefined {
  const item: unknown = Array.isArray(data) ? data[0] : undefined;
  const issueType = isRecord(item) ? item['issuetype'] : undefined;
  const level = isRecord(issueType) ? issueType['hierarchyLevel'] : undefined;
  return typeof level === 'number' && Number.isSafeInteger(level) ? level : undefined;
}

/** Reads `issue.key` from `create`'s data, or null when it is not a non-empty string. */
function parseKey(data: unknown): string | null {
  const issue = isRecord(data) ? data['issue'] : undefined;
  const key = isRecord(issue) ? issue['key'] : undefined;
  return typeof key === 'string' && key !== '' ? key : null;
}

// endregion | Helpers
