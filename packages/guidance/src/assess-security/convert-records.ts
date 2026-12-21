/** The rulings and the finding texts that `convert` builds from a finished run's report dispositions. */
import { z } from 'zod';

import { CommandError } from './command-error.ts';
import { ScoreSchema } from './input-schemas.ts';
import type { MergedItem } from './merge-schemas.ts';
import { QUEUE_DISPOSITIONS } from './queue-input-schemas.ts';
import { QUEUE_ROW_TYPES, type QueueRowType } from './queue-schemas.ts';
import type { RecordInput } from './records-schemas.ts';
import type { Consolidations, FindingTexts } from './report-input-schemas.ts';

export type RulingInput = Extract<RecordInput, { type: 'observation-ruling' }>;

type ReportDisposition = z.infer<typeof ReportDispositionSchema>;

type TextInput = Extract<RecordInput, { type: 'finding-text' }>;

/** A disposition of the report section, read without the fields that `convert` does not use. */
export const ReportDispositionSchema = z.looseObject({
  row: z.string().min(1),
  type: z.enum(QUEUE_ROW_TYPES),
  disposition: z.enum(QUEUE_DISPOSITIONS),
  severity: z
    .looseObject({ likelihood: ScoreSchema, impact: ScoreSchema, condition: z.string().min(1).nullable().optional() })
    .nullable(),
  into: z.array(z.string().min(1)).optional(),
  reason: z.string().min(1),
  reviewer: z.string().optional(),
});

/**
 * Builds the ruling of each finding row of the report section, by the person whom its reviewer names: a consolidation
 * that `consolidations` states in place of its `rejected`, and a confirmed ruling at the text's condition when the
 * text states one. Each disposition of another row type is counted in `skipped`.
 */
export function buildRulings(
  dispositions: readonly ReportDisposition[],
  items: readonly MergedItem[],
  consolidations: Consolidations | undefined,
  texts: FindingTexts | undefined,
  skipped: Partial<Record<QueueRowType, number>>,
): RulingInput[] {
  const findingRows = dispositions.filter((disposition) => {
    if (disposition.type === 'finding') return true;
    skipped[disposition.type] = (skipped[disposition.type] ?? 0) + 1;
    return false;
  });
  checkSameRows(findingRows, items);
  const dispositionOf = new Map(findingRows.map((disposition) => [disposition.row, disposition]));
  const consolidationOf = indexConsolidations(consolidations, dispositionOf);
  const conditionOf = new Map((texts?.texts ?? []).map(({ row, condition }) => [row, condition]));
  return findingRows.map((disposition): RulingInput => {
    const consolidation = consolidationOf.get(disposition.row);
    const observation = toObservation(disposition.row);
    if (consolidation !== undefined) {
      return {
        type: 'observation-ruling',
        by: { kind: 'person', name: consolidation.reviewer },
        observation,
        ruling: { decision: 'consolidated', into: consolidation.into.map(toObservation) },
        reason: consolidation.reason,
        supersedes: null,
      };
    }
    const reviewer = disposition.reviewer?.trim() ?? '';
    if (reviewer === '') throw new CommandError('invalid-input', `${disposition.row}'s disposition names no reviewer`);
    const base = { type: 'observation-ruling', by: { kind: 'person', name: reviewer }, observation } as const;
    const rest = { reason: disposition.reason, supersedes: null };
    switch (disposition.disposition) {
      case 'rejected':
        return { ...base, ruling: { decision: 'rejected' }, ...rest };
      case 'consolidated': {
        const into = disposition.into ?? [];
        if (into.length === 0)
          throw new CommandError('invalid-input', `${disposition.row} is consolidated into nothing`);
        return { ...base, ruling: { decision: 'consolidated', into: into.map(toObservation) }, ...rest };
      }
      case 'confirmed':
      case 'changed': {
        const { severity } = disposition;
        if (severity === null) {
          throw new CommandError(
            'invalid-input',
            `${disposition.row} is ${disposition.disposition} without a severity`,
          );
        }
        const approved = conditionOf.get(disposition.row);
        const condition = approved === undefined ? (severity.condition ?? null) : approved;
        const { likelihood, impact } = severity;
        return { ...base, ruling: { decision: 'confirmed', likelihood, impact, condition }, ...rest };
      }
    }
  });
}

/**
 * Builds the finding text of each entry, by the entry's or the file's reviewer, refusing one for a row that the report
 * section does not confirm or change.
 */
export function buildTexts(texts: FindingTexts | undefined, dispositions: readonly ReportDisposition[]): TextInput[] {
  const reported = new Set(
    dispositions
      .filter(
        ({ type, disposition }) => type === 'finding' && (disposition === 'confirmed' || disposition === 'changed'),
      )
      .map(({ row }) => row),
  );
  return (texts?.texts ?? []).map(({ row, title, description, attackPath, fix, locations, weakness, reviewer }) => {
    if (!reported.has(row)) {
      throw new CommandError('invalid-input', `finding-texts: ${row} is not a confirmed or changed finding row`);
    }
    return {
      type: 'finding-text',
      by: { kind: 'person', name: reviewer ?? texts?.reviewer ?? '' },
      observation: toObservation(row),
      title,
      description,
      attackPath,
      fix,
      ...(locations !== undefined && { locations }),
      ...(weakness !== undefined && { weakness }),
      supersedes: null,
    };
  });
}

/** Returns the observation of a finding row, `O{nn}` for `M{nn}`. */
export function toObservation(row: string): string {
  return `O${row.slice(1)}`;
}

// region | Helpers

/** Refuses a finding row of the report section without a merged item, and a merged item without a finding row. */
function checkSameRows(findingRows: readonly ReportDisposition[], items: readonly MergedItem[]): void {
  const rows = new Set(findingRows.map(({ row }) => row));
  const merged = new Set(items.map(({ id }) => id));
  const unmerged = [...rows.difference(merged)];
  if (unmerged.length > 0) {
    throw new CommandError(
      'invalid-input',
      `the report section disposes of ${unmerged.join(', ')}, which no merged item has`,
    );
  }
  const unreported = [...merged.difference(rows)];
  if (unreported.length > 0) {
    throw new CommandError('invalid-input', `the report section does not dispose of ${unreported.join(', ')}`);
  }
}

/**
 * Indexes each consolidation by its row, with its reviewer resolved, refusing one whose row the report section does
 * not reject, and one absorbed by a row that it does not confirm or change.
 */
function indexConsolidations(
  consolidations: Consolidations | undefined,
  dispositionOf: ReadonlyMap<string, ReportDisposition>,
): Map<string, { into: string[]; reason: string; reviewer: string }> {
  const indexed = new Map<string, { into: string[]; reason: string; reviewer: string }>();
  const entries = consolidations?.consolidations ?? [];
  for (const { row, into, reason, reviewer } of entries) {
    const disposition = dispositionOf.get(row);
    if (disposition === undefined) {
      throw new CommandError('invalid-input', `consolidations: the report section has no finding row ${row}`);
    }
    if (disposition.disposition !== 'rejected') {
      throw new CommandError(
        'invalid-input',
        `consolidations: ${row} is ${disposition.disposition} in the report section, not rejected`,
      );
    }
    for (const target of into) {
      const absorber = dispositionOf.get(target)?.disposition;
      if (absorber !== 'confirmed' && absorber !== 'changed') {
        throw new CommandError('invalid-input', `consolidations: ${target}, which absorbs ${row}, is not a finding`);
      }
    }
    indexed.set(row, { into: [...into], reason, reviewer: reviewer ?? consolidations?.reviewer ?? '' });
  }
  return indexed;
}

// endregion | Helpers
