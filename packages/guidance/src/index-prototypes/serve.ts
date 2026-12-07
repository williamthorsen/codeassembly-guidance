import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEnoent } from '../lib/type-guards.ts';
import { fail } from './failure.ts';
import { listLatestEntries, readManifest } from './manifest.ts';
import { buildLocalCard, renderIndexPage } from './render-index.ts';
import type { IndexPrototypesFailure, IndexPrototypesResult, Verdict } from './types.ts';
import { mergeVerdicts, parseVerdictsText, readVerdicts } from './verdicts.ts';

/** The largest verdict body that the server reads. */
export const MAX_BODY_BYTES = 64 * 1024;

/** The content type of each file extension that the server serves from the set directory. */
const STATIC_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** A running server: its URL and a function that stops it and closes its open connections. */
export interface RunningServer {
  url: string;
  close: () => Promise<void>;
}

/**
 * Starts the server for a set and keeps it running until the process receives SIGINT or SIGTERM, returning its URL, or
 * the failure for a set that it cannot serve.
 */
export async function serve(setDir: string): Promise<IndexPrototypesResult> {
  const started = await startServer(setDir);
  if ('error' in started) {
    return started;
  }
  const { close, url } = started;
  function stop(): void {
    void close();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return { ok: true, command: 'serve', url, setDir };
}

/**
 * Starts a server on 127.0.0.1 and an ephemeral port that serves a `local` set: its index at `/`, its verdicts at
 * `/verdicts`, and its files. Refuses a set whose manifest is missing or invalid, or whose target is not `local`.
 */
export async function startServer(setDir: string): Promise<IndexPrototypesFailure | RunningServer> {
  const read = await readManifest(setDir);
  if (read.kind === 'missing') {
    return fail('manifest-not-found', `${setDir} does not contain a manifest; register a prototype first`);
  }
  if (read.kind === 'invalid') {
    return fail('invalid-manifest', read.message);
  }
  if (read.manifest.target !== 'local') {
    return fail(
      'target-conflict',
      `serve takes a set whose target is local; this set's target is ${read.manifest.target}`,
    );
  }

  let writes: Promise<unknown> = Promise.resolve();
  const server = createServer((request, response) => {
    void respond(request, response);
  });
  async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      await handleRequest({ setDir, request, response, port: readPort(server), queueWrite });
    } catch (error) {
      sendText(response, 500, `index-prototypes: ${describeError(error)}`);
    }
  }
  // Serialize the writes so that two posts cannot interleave their read-modify-write of the verdict file.
  async function queueWrite<T>(write: () => Promise<T>): Promise<T> {
    const previous = writes;
    const next = (async () => {
      try {
        await previous;
      } catch {
        // A failed write has already answered its own request; the next write still runs.
      }
      return write();
    })();
    writes = next;
    return next;
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return {
    url: `http://127.0.0.1:${readPort(server)}/`,
    close: () => closeServer(server),
  };
}

// region | Helpers

/** Returns the `Host` values from which the server accepts a write. */
function buildAllowedHosts(port: number): Set<string> {
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
}

/** Stops the server, closing its open connections so that a keep-alive socket does not hold it open. */
async function closeServer(server: Server): Promise<void> {
  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  server.closeAllConnections();
  await closed;
}

/** Routes one request. */
async function handleRequest(input: {
  setDir: string;
  request: IncomingMessage;
  response: ServerResponse;
  port: number;
  queueWrite: <T>(write: () => Promise<T>) => Promise<T>;
}): Promise<void> {
  const { setDir, request, response, port } = input;
  const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
  const method = request.method ?? 'GET';

  // A page on another site that rebinds its hostname to 127.0.0.1 sends its own hostname as `Host`.
  if (!isAllowedHost(request, port)) {
    request.resume();
    sendText(response, 403, 'The server answers only requests addressed to 127.0.0.1 or localhost');
    return;
  }

  if (pathname === '/verdicts') {
    if (method === 'GET') {
      sendVerdicts(response, await readVerdicts(setDir));
      return;
    }
    if (method === 'POST') {
      await postVerdicts(input);
      return;
    }
    sendText(response, 405, 'Method not allowed', { Allow: 'GET, POST' });
    return;
  }
  if (method !== 'GET') {
    sendText(response, 405, 'Method not allowed', { Allow: 'GET' });
    return;
  }
  if (pathname === '/') {
    await sendIndex(response, setDir);
    return;
  }
  await sendStaticFile(response, setDir, pathname);
}

/** Returns true when a request's `Host` names the server by its loopback address or `localhost`. */
function isAllowedHost(request: IncomingMessage, port: number): boolean {
  const { host } = request.headers;
  return host !== undefined && buildAllowedHosts(port).has(host);
}

/** Returns true when an error reports that a path is a directory. */
function isDirectoryError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EISDIR';
}

/** Returns true when a write request comes from the server's own origin as JSON. */
function isSameOriginJson(request: IncomingMessage, port: number): boolean {
  const mediaType = (request.headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase();
  const { origin } = request.headers;
  return (
    mediaType === 'application/json' &&
    (origin === undefined || [...buildAllowedHosts(port)].some((allowed) => origin === `http://${allowed}`))
  );
}

/** Merges a posted verdict body into the verdict file and answers with the merged verdicts. */
async function postVerdicts(input: {
  setDir: string;
  request: IncomingMessage;
  response: ServerResponse;
  port: number;
  queueWrite: <T>(write: () => Promise<T>) => Promise<T>;
}): Promise<void> {
  const { setDir, request, response, port, queueWrite } = input;
  if (!isSameOriginJson(request, port)) {
    request.resume();
    sendText(response, 403, 'The server accepts a verdict only as JSON from its own origin');
    return;
  }
  const body = await readBody(request);
  if (body === null) {
    sendText(response, 413, `The body exceeds ${MAX_BODY_BYTES} bytes`);
    return;
  }
  const incoming = parseVerdictsText(body, 'request body');
  if (typeof incoming === 'string') {
    sendText(response, 400, incoming);
    return;
  }
  sendVerdicts(response, await queueWrite(() => mergeVerdicts(setDir, incoming)));
}

/** Reads a request body as text, returning `null` once it exceeds the cap. */
async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Returns the port on which the server listens. */
function readPort(server: Server): number {
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the server is not listening on a TCP port');
  }
  return address.port;
}

/** Renders the set's index from its current manifest. */
async function sendIndex(response: ServerResponse, setDir: string): Promise<void> {
  const read = await readManifest(setDir);
  if (read.kind !== 'ok') {
    sendText(response, 500, read.kind === 'missing' ? `${setDir} does not contain a manifest` : read.message);
    return;
  }
  const { manifest } = read;
  const cards = await Promise.all(listLatestEntries(manifest).map((entry) => buildLocalCard(setDir, entry)));
  const page = renderIndexPage({ title: manifest.title, summary: manifest.summary, cards, mode: 'local' });
  send(response, 200, 'text/html; charset=utf-8', page);
}

/** Serves a file from the set directory, refusing a path outside it, a dot-prefixed segment, or an unlisted type. */
async function sendStaticFile(response: ServerResponse, setDir: string, pathname: string): Promise<void> {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    sendText(response, 404, 'Not found');
    return;
  }
  const filePath = path.resolve(setDir, relative);
  const inside = path.relative(setDir, filePath);
  const type = STATIC_TYPES[path.extname(filePath).toLowerCase()];
  const segments = inside.split(path.sep);
  if (
    type === undefined ||
    inside === '' ||
    inside.startsWith('..') ||
    path.isAbsolute(inside) ||
    segments.some((segment) => segment.startsWith('.'))
  ) {
    sendText(response, 404, 'Not found');
    return;
  }
  let content: Buffer;
  try {
    content = await readFile(filePath);
  } catch (error) {
    if (isEnoent(error) || isDirectoryError(error)) {
      sendText(response, 404, 'Not found');
      return;
    }
    throw error;
  }
  send(response, 200, type, content);
}

/** Writes a complete response that the browser does not cache or sniff. */
function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: Buffer | string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(body);
}

/** Writes a plain-text response. */
function sendText(response: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  send(response, status, 'text/plain; charset=utf-8', text, headers);
}

/** Answers with the verdicts as one slug-keyed object, or with 500 when the verdict file is invalid. */
function sendVerdicts(response: ServerResponse, verdicts: Map<string, Verdict> | string): void {
  if (typeof verdicts === 'string') {
    sendText(response, 500, verdicts);
    return;
  }
  send(response, 200, 'application/json; charset=utf-8', JSON.stringify(Object.fromEntries(verdicts)));
}

// endregion | Helpers
