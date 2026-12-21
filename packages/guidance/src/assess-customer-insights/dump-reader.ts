/**
 * Streams the events of a `pg_dump` dump: its table definitions, its keys, and its rows, without writing any of
 * them.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';

import { CommandError } from '../assess-security/command-error.ts';
import { type DumpStatement, parseStatement } from './dump-statements.ts';

/** An event of a dump: a statement that the profile reads, or one row of the `COPY` block that precedes it. */
export type DumpEvent = DumpStatement | { kind: 'row'; table: string; values: Array<string | null> };

/** The dump formats that the reader takes. */
export type DumpFormat = 'postgres-plain' | 'postgres-archive';

/**
 * Yields a dump's events in order. A plain dump is read from its file; an archive is converted to plain SQL by
 * `pg_restore`, whose output is consumed as a stream, so that no plain copy of a row reaches the disk.
 */
export async function* readDump(file: string, format: DumpFormat): AsyncGenerator<DumpEvent> {
  if (!existsSync(file)) throw new CommandError('missing-dump', `${file} does not exist`);
  if (format === 'postgres-plain') {
    yield* parseDumpLines(createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity }));
    return;
  }
  yield* readArchive(file);
}

/** Yields the events of a plain-SQL dump, given as its lines. */
export async function* parseDumpLines(lines: AsyncIterable<string> | Iterable<string>): AsyncGenerator<DumpEvent> {
  const splitter = new StatementSplitter();
  let copyTable: string | undefined;
  for await (const line of lines) {
    if (copyTable !== undefined) {
      if (line === String.raw`\.`) {
        copyTable = undefined;
      } else {
        yield { kind: 'row', table: copyTable, values: line.split('\t').map(decodeCopyField) };
      }
      continue;
    }
    const statement = splitter.push(line);
    if (statement === undefined) continue;
    for (const event of parseStatement(statement)) {
      yield event;
      if (event.kind === 'copy') copyTable = event.table;
    }
  }
}

/** Decodes one field of the `COPY` text format: `\N` is null, and backslash escapes become their characters. */
export function decodeCopyField(field: string): string | null {
  if (field === String.raw`\N`) return null;
  if (!field.includes('\\')) return field;
  return field.replaceAll(/\\(?:([0-7]{1,3})|x([\da-fA-F]{1,2})|(.))/g, (_match, octal, hex, char) => {
    if (typeof octal === 'string') return String.fromCodePoint(Number.parseInt(octal, 8));
    if (typeof hex === 'string') return String.fromCodePoint(Number.parseInt(hex, 16));
    return typeof char === 'string' ? (COPY_ESCAPES[char] ?? char) : '';
  });
}

// region | Helpers

const COPY_ESCAPES: Readonly<Record<string, string>> = {
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};

/**
 * Accumulates lines into complete SQL statements: a statement ends at a semicolon outside quotes, dollar quotes, and
 * `--` comments, so that a function body never ends one early.
 */
class StatementSplitter {
  private buffer: string[] = [];
  private quote: string | undefined;

  /** Adds a line, and returns the statement that it completes. */
  push(line: string): string | undefined {
    if (this.buffer.length === 0 && this.quote === undefined && (line.trim() === '' || line.startsWith('--'))) {
      return undefined;
    }
    const end = this.findEnd(line);
    if (end === -1) {
      this.buffer.push(line);
      return undefined;
    }
    this.buffer.push(line.slice(0, end));
    const statement = this.buffer.join('\n');
    this.buffer = [];
    return statement;
  }

  /** Returns the index of the semicolon that ends the statement on this line, tracking quotes across lines. */
  private findEnd(line: string): number {
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (this.quote !== undefined) {
        if (line.startsWith(this.quote, index)) {
          index += this.quote.length - 1;
          this.quote = undefined;
        }
      } else if (char === "'" || char === '"') {
        this.quote = char;
      } else if (char === '$') {
        const tag = /^\$(?:[A-Za-z_]\w*)?\$/.exec(line.slice(index))?.[0];
        if (tag !== undefined) {
          this.quote = tag;
          index += tag.length - 1;
        }
      } else if (char === '-' && line[index + 1] === '-') {
        return -1;
      } else if (char === ';') {
        return index;
      }
    }
    return -1;
  }
}

/** Yields the events of an archive through `pg_restore`, refusing a missing binary and a failed conversion. */
async function* readArchive(file: string): AsyncGenerator<DumpEvent> {
  const child = spawn('pg_restore', ['--file=-', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = waitForExit(child.stderr, child);
  try {
    yield* parseDumpLines(createInterface({ input: child.stdout, crlfDelay: Infinity }));
    const { code, error, stderr } = await exit;
    if (error?.code === 'ENOENT') {
      throw new CommandError('pg-restore-missing', 'reading a postgres-archive dump needs pg_restore on PATH');
    }
    if (error !== undefined) throw new CommandError('dump-unreadable', `pg_restore did not start: ${error.message}`);
    if (code !== 0) {
      const firstLine = stderr.split('\n').find((line) => line.trim() !== '') ?? `exit code ${String(code)}`;
      throw new CommandError('dump-unreadable', `pg_restore could not read ${file}: ${firstLine}`);
    }
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

/** Resolves once the child exits or fails to start, with its exit code, its start error, and its stderr. */
function waitForExit(
  stderrStream: Readable,
  child: ReturnType<typeof spawn>,
): Promise<{ code: number | null; error: NodeJS.ErrnoException | undefined; stderr: string }> {
  let stderr = '';
  stderrStream.setEncoding('utf8');
  stderrStream.on('data', (chunk: string) => {
    if (stderr.length < 4096) stderr += chunk;
  });
  return new Promise((resolve) => {
    child.on('error', (error: NodeJS.ErrnoException) => resolve({ code: null, error, stderr }));
    child.on('close', (code) => resolve({ code, error: undefined, stderr }));
  });
}

// endregion | Helpers
