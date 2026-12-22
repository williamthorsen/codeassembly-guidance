import { describe, expect, it } from 'vitest';

import { type Edge, orderTickets } from '../order.ts';

describe(orderTickets, () => {
  it('moves each ticket of a chain below its blocker, whatever the input order', () => {
    const { cycle, ordered } = orderTickets(['c', 'a', 'b'], [edge('a', 'b'), edge('b', 'c')]);

    expect(ordered).toEqual([
      { id: 'a', stage: 1 },
      { id: 'b', stage: 2 },
      { id: 'c', stage: 3 },
    ]);
    expect(cycle).toEqual([]);
  });

  it('keeps the input order of tickets that the edges do not order, and gives them one stage', () => {
    const { ordered } = orderTickets(['b', 'c', 'a'], []);

    expect(ordered).toEqual([
      { id: 'b', stage: 1 },
      { id: 'c', stage: 1 },
      { id: 'a', stage: 1 },
    ]);
  });

  it('keeps a recommended order in which a ticket without a blocker follows a blocked one', () => {
    const { ordered } = orderTickets(['one', 'three', 'two'], [edge('one', 'three')]);

    expect(ordered).toEqual([
      { id: 'one', stage: 1 },
      { id: 'three', stage: 2 },
      { id: 'two', stage: 1 },
    ]);
  });

  it('moves only the ticket whose blocker follows it, and keeps the rest in input order', () => {
    const { ordered } = orderTickets(['x', 'blocked', 'y', 'blocker', 'z'], [edge('blocker', 'blocked')]);

    expect(ordered.map(({ id }) => id)).toEqual(['x', 'y', 'blocker', 'blocked', 'z']);
  });

  it('gives a ticket the stage after the greatest stage among its blockers', () => {
    const edges = [edge('r1', 'p'), edge('r2', 'b'), edge('b', 't'), edge('p', 't'), edge('r1', 't')];

    const { ordered } = orderTickets(['r1', 'r2', 'b', 'p', 't'], edges);

    expect(ordered).toEqual([
      { id: 'r1', stage: 1 },
      { id: 'r2', stage: 1 },
      { id: 'b', stage: 2 },
      { id: 'p', stage: 2 },
      { id: 't', stage: 3 },
    ]);
  });

  it('ignores an edge whose blocker is not among the tickets', () => {
    const { ordered } = orderTickets(['a'], [edge('elsewhere', 'a')]);

    expect(ordered).toEqual([{ id: 'a', stage: 1 }]);
  });

  it('reports the tickets that block each other, and still orders and stages every ticket', () => {
    const edges = [edge('a', 'b'), edge('b', 'a'), edge('b', 'after')];

    const { cycle, ordered } = orderTickets(['before', 'a', 'b', 'after'], edges);

    expect(cycle).toEqual(['a', 'b']);
    expect(ordered).toEqual([
      { id: 'before', stage: 1 },
      { id: 'a', stage: 1 },
      { id: 'b', stage: 2 },
      { id: 'after', stage: 3 },
    ]);
  });

  it('places a ticket that waits on a cycle below the cycle, although it comes first in the input', () => {
    const edges = [edge('a', 'b'), edge('b', 'a'), edge('a', 'down')];

    const { cycle, ordered } = orderTickets(['down', 'a', 'b'], edges);

    expect(cycle).toEqual(['a', 'b']);
    expect(ordered.map(({ id }) => id)).toEqual(['a', 'down', 'b']);
    expect(ordered.find(({ id }) => id === 'down')?.stage).toBe(2);
  });
});

// region | Helpers

/** Builds the edge that `blocker` blocks `blocked`. */
function edge(blocker: string, blocked: string): Edge {
  return { blocked, blocker };
}

// endregion | Helpers
