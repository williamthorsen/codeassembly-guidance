/** Parses the `pg_dump` statements that a profile needs: table definitions, keys, and the headers of `COPY` blocks. */

/** A column of a table definition, with its type as the dump spells it, lowercased. */
export interface DumpColumn {
  name: string;
  type: string;
}

/** A statement that the profile reads. Every table name is schema-qualified, such as `public.notes`. */
export type DumpStatement =
  | { kind: 'table'; table: string; columns: DumpColumn[] }
  | { kind: 'primary-key'; table: string; columns: string[] }
  | { kind: 'foreign-key'; table: string; column: string; references: { table: string; column: string } }
  | { kind: 'copy'; table: string; columns: string[] | null };

/** Returns the statements that one complete SQL statement contributes, or none for a statement that is not read. */
export function parseStatement(sql: string): DumpStatement[] {
  const text = stripComments(sql).trim();
  const head = /^(\w+)\s+(?:(?:global|local)\s+)?(?:(?:temporary|temp|unlogged)\s+)?(\w+)/i.exec(text);
  const verb = head?.[1]?.toLowerCase();
  const noun = head?.[2]?.toLowerCase();
  if (verb === 'create' && noun === 'table') return parseCreateTable(text);
  if (verb === 'alter' && noun === 'table') return parseAlterTable(text);
  if (verb === 'copy') return parseCopy(text);
  return [];
}

/** Splits a statement's text into the identifiers of a comma-separated list, unquoting each. */
export function parseIdentifierList(text: string): string[] {
  return splitOnCommas(text).map((part) => readIdentifier(part.trim(), 0)?.name ?? part.trim());
}

/**
 * Reads a possibly schema-qualified, possibly quoted name at `start`, and returns it qualified with `public` when the
 * dump omits the schema, with the index after it.
 */
export function readQualifiedName(text: string, start: number): { name: string; end: number } | undefined {
  const first = readIdentifier(text, start);
  if (first === undefined) return undefined;
  if (text[first.end] !== '.') return { name: `public.${first.name}`, end: first.end };
  const second = readIdentifier(text, first.end + 1);
  if (second === undefined) return undefined;
  return { name: `${first.name}.${second.name}`, end: second.end };
}

// region | Helpers

/** The keywords after which a column definition's type ends. */
const COLUMN_CONSTRAINT =
  /\s+(?:not\s+null|null|default|constraint|generated|collate|primary\s+key|references|unique|check)\b/i;

/** The keywords that open a table constraint rather than a column definition. */
const TABLE_CONSTRAINT = /^(?:constraint|primary\s+key|foreign\s+key|unique|check|exclude|like)\b/i;

/** Returns the index of the parenthesis that closes the one at `open`, skipping quoted text. */
function findClosingParen(text: string, open: number): number {
  return walkTopLevel(text, open, (char, depth) => char === ')' && depth === 0);
}

/** Returns the keys that an `ALTER TABLE … ADD CONSTRAINT` statement declares. */
function parseAlterTable(text: string): DumpStatement[] {
  const nameStart = /^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?/i.exec(text)?.[0].length;
  const table = nameStart === undefined ? undefined : readQualifiedName(text, nameStart);
  if (table === undefined) return [];
  return parseConstraint(table.name, text.slice(table.end));
}

/** Returns the keys that one constraint clause declares, inline in a table definition or in `ALTER TABLE`. */
function parseConstraint(table: string, clause: string): DumpStatement[] {
  const primary = /primary\s+key\s*\(([^)]*)\)/i.exec(clause);
  if (primary?.[1] !== undefined) return [{ kind: 'primary-key', table, columns: parseIdentifierList(primary[1]) }];
  const foreign = /foreign\s+key\s*\(([^)]*)\)\s*references\s+/i.exec(clause);
  if (foreign?.[1] === undefined) return [];
  const target = readQualifiedName(clause, foreign.index + foreign[0].length);
  const targetColumns = target === undefined ? undefined : /^\s*\(([^)]*)\)/.exec(clause.slice(target.end))?.[1];
  if (target === undefined || targetColumns === undefined) return [];
  const referenced = parseIdentifierList(targetColumns);
  return parseIdentifierList(foreign[1]).map((column, index) => ({
    kind: 'foreign-key',
    table,
    column,
    references: { table: target.name, column: referenced[index] ?? column },
  }));
}

/** Returns the header of a `COPY … FROM stdin` block, with its column list when the dump states one. */
function parseCopy(text: string): DumpStatement[] {
  if (!/\bfrom\s+stdin\b/i.test(text)) return [];
  const table = readQualifiedName(text, /^copy\s+/i.exec(text)?.[0].length ?? 0);
  if (table === undefined) return [];
  const list = /^\s*\(/.test(text.slice(table.end)) ? text.indexOf('(', table.end) : -1;
  const close = list === -1 ? -1 : findClosingParen(text, list);
  const columns = close === -1 ? null : parseIdentifierList(text.slice(list + 1, close));
  return [{ kind: 'copy', table: table.name, columns }];
}

/** Returns a table definition and the keys declared inline in it; a definition without a column list returns none. */
function parseCreateTable(text: string): DumpStatement[] {
  const nameStart =
    /^create\s+(?:(?:global|local)\s+)?(?:(?:temporary|temp|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?/i.exec(
      text,
    )?.[0].length;
  const table = nameStart === undefined ? undefined : readQualifiedName(text, nameStart);
  if (table === undefined || !/^\s*\(/.test(text.slice(table.end))) return [];
  const open = text.indexOf('(', table.end);
  const close = findClosingParen(text, open);
  if (close === -1) return [];
  const columns: DumpColumn[] = [];
  const keys: DumpStatement[] = [];
  const elements = splitOnCommas(text.slice(open + 1, close));
  for (const element of elements) {
    const trimmed = element.trim();
    if (trimmed === '') continue;
    if (TABLE_CONSTRAINT.test(trimmed)) {
      keys.push(...parseConstraint(table.name, trimmed));
      continue;
    }
    const column = readIdentifier(trimmed, 0);
    if (column === undefined) continue;
    const rest = trimmed.slice(column.end);
    const typeEnd = COLUMN_CONSTRAINT.exec(rest)?.index ?? rest.length;
    columns.push({ name: column.name, type: rest.slice(0, typeEnd).trim().toLowerCase() });
    keys.push(...parseInlineKeys(table.name, column.name, rest.slice(typeEnd)));
  }
  return [{ kind: 'table', table: table.name, columns }, ...keys];
}

/** Returns the keys that a column definition's own `PRIMARY KEY` or `REFERENCES` clause declares. */
function parseInlineKeys(table: string, column: string, constraints: string): DumpStatement[] {
  const keys: DumpStatement[] = [];
  if (/\bprimary\s+key\b/i.test(constraints)) keys.push({ kind: 'primary-key', table, columns: [column] });
  const references = /\breferences\s+/i.exec(constraints);
  if (references !== null) {
    const target = readQualifiedName(constraints, references.index + references[0].length);
    const targetColumn = target === undefined ? undefined : /^\s*\(([^)]*)\)/.exec(constraints.slice(target.end))?.[1];
    if (target !== undefined) {
      const referenced = targetColumn === undefined ? 'id' : (parseIdentifierList(targetColumn)[0] ?? 'id');
      keys.push({ kind: 'foreign-key', table, column, references: { table: target.name, column: referenced } });
    }
  }
  return keys;
}

/**
 * Reads one identifier at `start`: a quoted one with `""` unescaped, or an unquoted one folded to lowercase, as
 * Postgres folds it.
 */
function readIdentifier(text: string, start: number): { name: string; end: number } | undefined {
  if (text[start] === '"') {
    let name = '';
    for (let index = start + 1; index < text.length; index += 1) {
      if (text[index] !== '"') {
        name += text.charAt(index);
      } else if (text[index + 1] === '"') {
        name += '"';
        index += 1;
      } else {
        return { name, end: index + 1 };
      }
    }
    return undefined;
  }
  const match = /^[A-Za-z_][\w$]*/.exec(text.slice(start));
  return match === null ? undefined : { name: match[0].toLowerCase(), end: start + match[0].length };
}

/** Splits text on the commas that are outside parentheses and quotes. */
function splitOnCommas(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  walkTopLevel(text, 0, (char, depth, index) => {
    if (char === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
    return false;
  });
  parts.push(text.slice(start));
  return parts;
}

/** Removes the `--` comment lines that `pg_dump` writes before a statement. */
function stripComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

/**
 * Visits each character outside quotes, with the parenthesis depth after it, and returns the index at which `visit`
 * returns true, or -1.
 */
function walkTopLevel(
  text: string,
  start: number,
  visit: (char: string, depth: number, index: number) => boolean,
): number {
  let depth = 0;
  let quote: string | undefined;
  for (let index = start; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      continue;
    }
    switch (char) {
      case '"':
      case "'":
        quote = char;
        continue;
      case '(':
        depth += 1;
        break;
      case ')':
        depth -= 1;
        break;
    }
    if (visit(char, depth, index)) return index;
  }
  return -1;
}

// endregion | Helpers
