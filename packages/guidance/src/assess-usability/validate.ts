import { PAGE_ELEMENT_IDS } from './page-markup.ts';
import { EFFECT_IDS, type Report, ReportSchema } from './schema.ts';

/** A defect in a report file: the path of the failing field, such as `findings[3].effect`, and the problem. */
export interface ValidationError {
  path: string;
  message: string;
}

export type ValidationResult = { ok: true; report: Report } | { ok: false; errors: ValidationError[] };

/**
 * Checks a parsed report file against the schema, then checks the references between its collections. Returns every
 * defect that the failing check finds, not only the first.
 */
export function validateReport(input: unknown): ValidationResult {
  const parsed = ReportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({ path: formatPath(issue.path), message: issue.message })),
    };
  }
  const errors: ValidationError[] = [];
  checkEffects(parsed.data, errors);
  checkUniqueIds(parsed.data, errors);
  checkAnchorIds(parsed.data, errors);
  checkReferences(parsed.data, errors);
  return errors.length === 0 ? { ok: true, report: parsed.data } : { ok: false, errors };
}

// region | Helpers

/**
 * Adds an error for each finding, grouping, or idea id that another of those sections or the page's own elements also
 * use: Each becomes a row's anchor on the page, and a record's subject names a grouping, an idea, or an ungrouped
 * finding by it.
 */
function checkAnchorIds(report: Report, errors: ValidationError[]): void {
  const owners = new Map<string, string>();
  const sections = [
    ['findings', 'finding', report.findings],
    ['groupings', 'grouping', report.groupings],
    ['ideas', 'idea', report.ideas],
  ] as const;
  for (const [name, noun, entries] of sections) {
    for (const [index, entry] of entries.entries()) {
      const owner = owners.get(entry.id);
      if (PAGE_ELEMENT_IDS.has(entry.id)) {
        errors.push({
          path: `${name}[${index}].id`,
          message: `"${entry.id}" is the id of one of the page's own elements`,
        });
      } else if (owner !== undefined && owner !== noun) {
        errors.push({ path: `${name}[${index}].id`, message: `"${entry.id}" is also a ${owner} id` });
      }
      if (owner === undefined) owners.set(entry.id, noun);
    }
  }
}

/** Adds an error for each effect that the vocabulary repeats or lacks. */
function checkEffects(report: Report, errors: ValidationError[]): void {
  const seen = new Set<string>();
  for (const [index, effect] of report.vocabulary.effects.entries()) {
    if (seen.has(effect.id)) {
      errors.push({ path: `vocabulary.effects[${index}].id`, message: `repeats the effect "${effect.id}"` });
    }
    seen.add(effect.id);
  }
  for (const id of EFFECT_IDS) {
    if (!seen.has(id)) errors.push({ path: 'vocabulary.effects', message: `lacks the effect "${id}"` });
  }
}

/** Adds an error for each reference that names an entry which the report lacks, or which is ambiguous. */
function checkReferences(report: Report, errors: ValidationError[]): void {
  const ids = {
    kind: new Set(report.vocabulary.kinds.map((kind) => kind.id)),
    lens: new Set(report.lenses.map((lens) => lens.id)),
    'use case': new Set(report.useCases.map((useCase) => useCase.id)),
    finding: new Set(report.findings.map((finding) => finding.id)),
    grouping: new Set(report.groupings.map((grouping) => grouping.id)),
  };
  const ideas = new Set(report.ideas.map((idea) => idea.id));
  const check: (path: string, collection: keyof typeof ids, id: string | undefined) => void = (
    path,
    collection,
    id,
  ) => {
    if (id !== undefined && !ids[collection].has(id)) {
      errors.push({ path, message: `names the ${collection} "${id}", which the report lacks` });
    }
  };

  for (const [index, finding] of report.findings.entries()) {
    check(`findings[${index}].kind`, 'kind', finding.kind);
    check(`findings[${index}].grouping`, 'grouping', finding.grouping);
    for (const [position, id] of finding.useCases.entries())
      check(`findings[${index}].useCases[${position}]`, 'use case', id);
  }
  for (const [index, useCase] of report.useCases.entries()) check(`useCases[${index}].lens`, 'lens', useCase.lens);
  for (const [index, idea] of report.ideas.entries()) {
    check(`ideas[${index}].lens`, 'lens', idea.lens);
    for (const [position, id] of idea.relates.entries()) check(`ideas[${index}].relates[${position}]`, 'finding', id);
  }
  const groupingOfFinding = new Map(report.findings.map((finding) => [finding.id, finding.grouping]));
  for (const [index, record] of report.records.entries()) {
    const grouping = groupingOfFinding.get(record.subject);
    if (grouping !== undefined) {
      errors.push({
        path: `records[${index}].subject`,
        message: `names the finding "${record.subject}", which takes the status of its grouping "${grouping}"`,
      });
    } else if (!ids.grouping.has(record.subject) && !ideas.has(record.subject) && !ids.finding.has(record.subject)) {
      errors.push({
        path: `records[${index}].subject`,
        message: `names "${record.subject}", which is neither a grouping, an idea, nor a finding outside every grouping`,
      });
    }
    if (record.type === 'disposition' && record.disposition === 'ticket' && record.ticket === undefined) {
      errors.push({ path: `records[${index}].ticket`, message: 'is required when the disposition is "ticket"' });
    }
  }
}

/** Adds an error for each id that repeats within its collection. */
function checkUniqueIds(report: Report, errors: ValidationError[]): void {
  const collections = [
    ['vocabulary.kinds', report.vocabulary.kinds],
    ['lenses', report.lenses],
    ['useCases', report.useCases],
    ['findings', report.findings],
    ['groupings', report.groupings],
    ['ideas', report.ideas],
  ] as const;
  for (const [name, entries] of collections) {
    const seen = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      if (seen.has(entry.id)) errors.push({ path: `${name}[${index}].id`, message: `repeats the id "${entry.id}"` });
      seen.add(entry.id);
    }
  }
}

/** Formats a schema issue's path as `findings[3].effect`, or `(root)` for the file itself. */
function formatPath(path: readonly PropertyKey[]): string {
  let text = '';
  for (const segment of path) {
    text += typeof segment === 'number' ? `[${segment}]` : `${text === '' ? '' : '.'}${String(segment)}`;
  }
  return text === '' ? '(root)' : text;
}

// endregion | Helpers
