/** A dependency between two tickets: `blocked` cannot start until `blocker` is merged. */
export interface Edge {
  blocked: string;
  blocker: string;
}

/** A ticket's place in the list: its id, and the earliest wave in which it can start. */
export interface StagedTicket {
  id: string;
  /** 1 for a ticket without a listed blocker, otherwise 1 + the greatest stage among its listed blockers. */
  stage: number;
}

/**
 * Orders tickets so that each follows its blockers, and returns the order with each ticket's stage and the tickets that
 * block each other. Tickets that the edges do not order keep the order of `ids`. Two tickets with the same stage never
 * block each other, except inside a cycle. An edge naming a ticket outside `ids` is ignored.
 */
export function orderTickets(
  ids: readonly string[],
  edges: readonly Edge[],
): { cycle: string[]; ordered: StagedTicket[] } {
  const known = new Set(ids);
  const blockersOf = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
  for (const { blocked, blocker } of edges) {
    if (known.has(blocked) && known.has(blocker) && blocked !== blocker) {
      blockersOf.get(blocked)?.add(blocker);
    }
  }

  const cycle = findCycleMembers(ids, blockersOf);
  const stages = new Map<string, number>();
  const ordered = sortAfterBlockers(ids, blockersOf, new Set(cycle)).map((id) => {
    // Count only the blockers already placed, so that a cycle member taken as ready still has a stage.
    const placedStages = [...(blockersOf.get(id) ?? [])].flatMap((blocker) => stages.get(blocker) ?? []);
    const stage = 1 + Math.max(0, ...placedStages);
    stages.set(id, stage);
    return { id, stage };
  });
  return { cycle, ordered };
}

// region | Helpers

/** Returns the tickets that lie on a cycle or between two cycles, in the order of `ids`. */
function findCycleMembers(ids: readonly string[], blockersOf: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const remaining = new Set(ids);
  // Remove, until neither rule applies, each ticket without a remaining blocker and each that does not block any.
  for (let removed = true; removed;) {
    removed = false;
    for (const id of remaining) {
      const hasBlocker = [...(blockersOf.get(id) ?? [])].some((blocker) => remaining.has(blocker));
      const blocksAny = [...remaining].some((other) => blockersOf.get(other)?.has(id) === true);
      if (hasBlocker && blocksAny) {
        continue;
      }

      remaining.delete(id);
      removed = true;
    }
  }
  return ids.filter((id) => remaining.has(id));
}

/**
 * Sorts tickets so that each follows its blockers, taking at each step the ready ticket that comes first in `ids`.
 * When every remaining ticket waits on another, the first of `cycleMembers` in `ids` is taken as though it were ready,
 * so that a ticket that only waits on a cycle stays below it.
 */
function sortAfterBlockers(
  ids: readonly string[],
  blockersOf: ReadonlyMap<string, ReadonlySet<string>>,
  cycleMembers: ReadonlySet<string>,
): string[] {
  const sorted: string[] = [];
  const done = new Set<string>();
  while (sorted.length < ids.length) {
    const pending = ids.filter((id) => !done.has(id));
    const next =
      pending.find((id) => [...(blockersOf.get(id) ?? [])].every((blocker) => done.has(blocker))) ??
      pending.find((id) => cycleMembers.has(id)) ??
      pending[0];
    if (next === undefined) {
      break;
    }
    sorted.push(next);
    done.add(next);
  }
  return sorted;
}

// endregion | Helpers
