/** The shapes of the implementation-order listing: its tickets, their blockers and notes, and the proposals. */

/** A ticket's identity as the output states it. */
export type Described = Omit<ListedBlocker, 'crossRepository'> & { title: string };

/** The helper's output. */
export interface ImplementationOrder {
  /** The listed tickets that block each other, by `ref`. */
  cycle: string[];
  /** The lines that explain the list's marks, each within the line width; empty when the list uses none. */
  legend: string[];
  /** The named tickets that the list leaves out, in the order in which the arguments name them. */
  omitted: OmittedTicket[];
  /** The judged dependencies that the tracker can record and does not, in list order of the blocked ticket. */
  proposals: Proposal[];
  tickets: ListedTicket[];
}

/** An open blocker that the tracker records for a ticket. */
export interface ListedBlocker {
  /** Whether the blocker and the blocked ticket are in different repositories. */
  crossRepository: boolean;
  label: string;
  number: number | null;
  prefix: string | null;
  ref: string;
  repository: string | null;
}

/** An annotation line under a ticket: `lead`, then `text` shortened to `budget` characters. */
export type ListedNote = NoteLine &
  (
    | { kind: 'priority' }
    | { kind: 'recorded-edge'; label: string; ref: string }
    | { kind: 'unrecorded-edge'; label: string; recordable: boolean; ref: string }
  );

/** One ticket of the list, with the lines that follow it. */
export interface ListedTicket {
  /** The line that names the recorded blockers that a `recorded-edge` note does not state, or null when none remain. */
  blockerLine: string | null;
  /** The open blockers that the tracker records, native or supplied as `--edge`, listed or not. */
  blockers: ListedBlocker[];
  /** The labels of the listed tickets in another repository that this ticket blocks, in list order. */
  crossRepositoryBlocked: string[];
  /** The characters left on the gate line once `gateLead` is counted. */
  gateBudget: number;
  /**
   * The start of the line that states a publish gate after this ticket; the caller adds the package and the tickets
   * that wait for its release.
   */
  gateLead: string;
  /** The ticket's name in the list: `prefix.N`, or a key outside GitHub, after `prefix.` when it names a repository. */
  label: string;
  /** The start of the ticket's line, up to the title: the stage and the label. */
  lead: string;
  notes: ListedNote[];
  number: number | null;
  prefix: string | null;
  ref: string;
  repository: string | null;
  /** The earliest wave in which the ticket can start; tickets with the same stage can proceed in parallel. */
  stage: number;
  title: string;
  /** The characters left for the title once the stage and the label are counted. */
  titleBudget: number;
}

/** The fixed start of a note, the text that follows it, and the characters left for that text. */
export interface NoteLine {
  budget: number;
  lead: string;
  text: string;
}

/** A named ticket that the list leaves out: one that is closed, or an open umbrella, whose sub-issues do its work. */
export interface OmittedTicket {
  reason: 'closed' | 'umbrella';
  ref: string;
}

/** A judged dependency that the tracker can record as a native blocker, with what its command needs. */
export type Proposal = { blocked: string; blocker: string; reason: string } & (
  | { blockerUrl: string; number: number; repository: string; tracker: 'github' }
  | { blockedKey: string; blockerKey: string; tracker: 'jira' }
);
