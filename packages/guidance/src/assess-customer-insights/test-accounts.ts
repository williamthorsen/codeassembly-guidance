/**
 * Resolves a dump source's test-account markers to the accounts that they mark, from the dump's events, so that the
 * marker fields' text never enters the database that the aggregates read.
 */
import { CommandError } from '../assess-security/command-error.ts';
import { listKeyColumns } from './classification.ts';
import type { DumpEvent } from './dump-reader.ts';
import type { Classification, Profile, TestAccountMarker, TestAccounts } from './dump-schemas.ts';

/**
 * Binds each marker to the account key column of its field's table, refusing, with the marker named, a field that the
 * profile does not record and a table that does not hold exactly one account key column.
 */
export function bindMarkers(input: {
  markers: readonly TestAccountMarker[];
  classification: Classification;
  profile: Profile;
}): BoundMarker[] {
  return input.markers.map((marker) => {
    const { table, column } = marker.field;
    const profiled = input.profile.tables.find((entry) => entry.table === table);
    if (profiled?.columns.some((entry) => entry.column === column) !== true) {
      refuse(marker, 'unknown-field', `${table}.${column} is not in the profile`);
    }
    if (input.classification.keys.account === null) {
      refuse(marker, 'missing-key', 'the classification does not confirm an account key');
    }
    const columns = listKeyColumns(input.classification.keys, table, 'account');
    const [accountColumn] = columns;
    if (accountColumn === undefined) refuse(marker, 'unjoinable', `${table} does not hold an account key column`);
    if (columns.length > 1) {
      refuse(marker, 'ambiguous-key', `${table} has ${columns.length} account key columns`);
    }
    return { marker, accountColumn: accountColumn.column };
  });
}

/** A marker bound to the account key column of its field's table. */
export interface BoundMarker {
  marker: TestAccountMarker;
  accountColumn: string;
}

/** Returns the count of accounts that each marker matched, the distinct accounts across them, and the unmatched IDs. */
export function summarizeMatches(collector: TestAccountCollector): Omit<TestAccounts, 'source'> {
  const markers = collector.bound.map(({ marker }) => ({
    id: marker.id,
    field: marker.field,
    accounts: collector.matches.get(marker.id)?.size ?? 0,
  }));
  return {
    markers,
    excluded: collector.listExcluded().size,
    unmatched: markers.filter((marker) => marker.accounts === 0).map((marker) => marker.id),
  };
}

/** Collects, from a dump's events, the accounts that each bound marker matches. */
export class TestAccountCollector {
  private readonly definitions = new Map<string, string[]>();
  private readonly matched = new Map<string, Set<string>>();
  private active: ActiveMarker[] = [];

  constructor(readonly bound: readonly BoundMarker[]) {
    for (const { marker } of bound) this.matched.set(marker.id, new Set());
  }

  /** Returns the accounts that each marker matched, by marker ID. */
  get matches(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.matched;
  }

  /** Returns the distinct accounts that any marker matched. */
  listExcluded(): Set<string> {
    return new Set(this.matched.values().flatMap((accounts) => accounts.values()));
  }

  /** Reads one dump event: a table definition, the header of a `COPY` block, or one of its rows. */
  observe(event: DumpEvent): void {
    switch (event.kind) {
      case 'table':
        this.definitions.set(
          event.table,
          event.columns.map((column) => column.name),
        );
        break;
      case 'copy':
        this.active = this.activate(event.table, event.columns ?? this.definitions.get(event.table) ?? []);
        break;
      case 'row':
        for (const active of this.active) {
          const account = event.values[active.accountIndex] ?? null;
          const value = event.values[active.fieldIndex] ?? null;
          if (account === null || value === null || !matchesValue(active, value)) continue;
          this.matched.get(active.id)?.add(account);
        }
        break;
      default:
        this.active = [];
    }
  }

  /** Passes a dump's events through, observing each. */
  async *tap(events: AsyncIterable<DumpEvent>): AsyncGenerator<DumpEvent> {
    for await (const event of events) {
      this.observe(event);
      yield event;
    }
  }

  /** Returns the markers on a table whose field and account column a `COPY` block's column order contains. */
  private activate(table: string, order: readonly string[]): ActiveMarker[] {
    return this.bound
      .filter(({ marker }) => marker.field.table === table)
      .map(({ marker, accountColumn }) => ({
        id: marker.id,
        match: marker.match,
        values: marker.values.map((value) => value.toLowerCase()),
        fieldIndex: order.indexOf(marker.field.column),
        accountIndex: order.indexOf(accountColumn),
      }))
      .filter((active) => active.fieldIndex !== -1 && active.accountIndex !== -1);
  }
}

// region | Helpers

/** A marker that applies to the current `COPY` block: its lowercased values and the positions that it reads. */
interface ActiveMarker {
  id: string;
  match: TestAccountMarker['match'];
  values: string[];
  fieldIndex: number;
  accountIndex: number;
}

/** Returns whether a field's text matches a marker, without regard to case. */
function matchesValue(active: ActiveMarker, value: string): boolean {
  const text = value.toLowerCase();
  return active.match === 'equals'
    ? active.values.includes(text)
    : active.values.some((needle) => text.includes(needle));
}

/** Throws a refusal that names the marker. */
function refuse(marker: TestAccountMarker, code: string, message: string): never {
  throw new CommandError(code, `the test-account marker "${marker.id}": ${message}`);
}

// endregion | Helpers
