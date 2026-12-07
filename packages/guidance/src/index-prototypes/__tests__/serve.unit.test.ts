import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runIndexPrototypes } from '../cli.ts';
import { MAX_BODY_BYTES, type RunningServer, startServer } from '../serve.ts';
import { buildPng } from '../test-utils/build-png.ts';
import { writePrototypeSource } from '../test-utils/write-prototype-source.ts';
import { HTTP_VERDICT_STORE } from '../verdict-store-connectors.ts';
import { reportVerdicts } from '../verdicts.ts';

const NOW = new Date('2026-12-06T22:00:00.000Z');

const VERDICT = { rejected: false, rank: 1, winner: true, updatedAt: '2026-12-06T22:05:00.000Z' };

const running: RunningServer[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

describe(startServer, () => {
  /** A set that `startServer` refuses: the case's name, how to prepare the set, and the error code. */
  type RefusedSetCase = [string, (setDir: string) => Promise<void>, string];

  /** A write that the server refuses: the case's name and the headers that it sends, given the server's port. */
  type RefusedWriteCase = [string, (port: string) => Record<string, string>];

  it.each<RefusedSetCase>([
    ['a set without a manifest', () => Promise.resolve(), 'manifest-not-found'],
    ['a set whose target is not local', (setDir) => registerPrototype(setDir, 'a', []), 'target-conflict'],
  ])('refuses %s', async (_case, prepare, error) => {
    const setDir = makeSetDir();
    await prepare(setDir);

    expect(await startServer(setDir)).toMatchObject({ ok: false, error });
  });

  it('listens on 127.0.0.1', async () => {
    const { server } = await startLocalSet();

    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  });

  it('renders the local index from the current manifest, with relative links', async () => {
    const { server, setDir } = await startLocalSet();
    await registerPrototype(setDir, 'b', []);

    const response = await send(server, { path: '/' });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.body).toContain(`<main data-verdict-store="${HTTP_VERDICT_STORE}">`);
    expect(response.body).toContain('<img src="shots/a-v1.png"');
    expect(response.body).toContain('<a href="a-v1.html" target="_blank" rel="noopener">1.1 A</a>');
    expect(response.body).toContain('data-slug="b"');
  });

  it('serves a file of the set and refuses a path outside it, a dot-prefixed one, or an unlisted type', async () => {
    const { server, setDir } = await startLocalSet();
    await writeFile(path.join(setDir, '..', 'outside.html'), 'outside');
    await writeFile(path.join(setDir, '.secret.json'), '{}');
    await writeFile(path.join(setDir, 'notes.txt'), 'notes');

    expect(await send(server, { path: '/a-v1.html' })).toMatchObject({
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const refused = ['/..%2Foutside.html', '/%2e%2e/outside.html', '/.secret.json', '/notes.txt', '/missing.png'];
    for (const refusedPath of refused) {
      expect(await send(server, { path: refusedPath }), refusedPath).toMatchObject({ status: 404 });
    }
  });

  it.each(['/', '/verdicts', '/a-v1.html'])('refuses a read of %s addressed to a foreign host', async (route) => {
    const { server } = await startLocalSet();

    const response = await send(server, { path: route, headers: { Host: 'rebound.example' } });

    expect(response.status).toBe(403);
    expect(response.body).toMatch(/^The server answers only/);
  });

  it('accepts a verdict that reportVerdicts then reports', async () => {
    const { server, setDir } = await startLocalSet();

    const response = await postVerdict(server, { a: VERDICT });

    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ a: VERDICT });
    expect(await reportVerdicts(setDir)).toMatchObject({ winner: { slug: 'a' }, undecided: false });
    expect(JSON.parse((await send(server, { path: '/verdicts' })).body)).toEqual({ a: VERDICT });
  });

  it('accepts a write from the localhost alias with a charset parameter', async () => {
    const { server } = await startLocalSet();
    const port = new URL(server.url).port;

    const response = await postVerdict(
      server,
      { a: VERDICT },
      {
        Host: `localhost:${port}`,
        Origin: `http://localhost:${port}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
    );

    expect(response.status).toBe(200);
  });

  it.each<RefusedWriteCase>([
    ['a foreign origin', (port) => ({ Origin: 'http://evil.example', Host: `127.0.0.1:${port}` })],
    ['a foreign host', () => ({ Host: 'evil.example' })],
    ['a non-JSON content type', () => ({ 'Content-Type': 'text/plain' })],
  ])('refuses a write from %s without writing', async (_case, buildHeaders) => {
    const { server, setDir } = await startLocalSet();

    const response = await postVerdict(server, { a: VERDICT }, buildHeaders(new URL(server.url).port));

    expect(response.status).toBe(403);
    expect(await reportVerdicts(setDir)).toMatchObject({ undecided: true });
  });

  it('refuses an invalid verdict with 400 and a message that names the request body', async () => {
    const { server } = await startLocalSet();

    const response = await postVerdict(server, { a: { rejected: 'no' } });

    expect(response.status).toBe(400);
    expect(response.body).toMatch(/^request body: /);
  });

  it('refuses a body over the cap with 413', async () => {
    const { server } = await startLocalSet();

    const response = await send(server, {
      method: 'POST',
      path: '/verdicts',
      headers: { 'Content-Type': 'application/json' },
      body: 'x'.repeat(MAX_BODY_BYTES + 1),
    });

    expect(response.status).toBe(413);
  });

  it('answers 500 when the verdict file itself is invalid', async () => {
    const { server, setDir } = await startLocalSet();
    await writeFile(path.join(setDir, 'verdicts.json'), '[');

    expect(await send(server, { path: '/verdicts' })).toMatchObject({ status: 500 });
    expect(await postVerdict(server, { a: VERDICT })).toMatchObject({ status: 500 });
  });

  it.each<[string, string, string]>([
    ['/verdicts', 'DELETE', 'GET, POST'],
    ['/', 'POST', 'GET'],
    ['/', 'HEAD', 'GET'],
    ['/verdicts', 'OPTIONS', 'GET, POST'],
  ])('answers %s %s with 405 and its allowed methods', async (route, method, allow) => {
    const { server } = await startLocalSet();

    const response = await send(server, { method, path: route });

    expect(response).toMatchObject({ status: 405, headers: { allow } });
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('keeps both of two concurrent writes', async () => {
    const { server, setDir } = await startLocalSet();
    await registerPrototype(setDir, 'b', []);

    await Promise.all([postVerdict(server, { a: VERDICT }), postVerdict(server, { b: { ...VERDICT, winner: false } })]);

    expect(JSON.parse(await readFile(path.join(setDir, 'verdicts.json'), 'utf8'))).toMatchObject({
      a: VERDICT,
      b: { winner: false },
    });
  });
});

// region | Helpers

/** Creates a `local` set with one registered prototype whose source and screenshot are in the set directory. */
async function makeLocalSet(): Promise<string> {
  const setDir = makeSetDir();
  await mkdir(setDir, { recursive: true });
  await writePrototypeSource(path.join(setDir, 'a-v1.html'), 'S - 1.1 A');
  const shot = path.join(path.dirname(setDir), 'a.png');
  await writeFile(shot, buildPng(2, 2));
  await registerPrototype(setDir, 'a', [
    '--set-title',
    'S',
    '--target',
    'local',
    '--source',
    path.join(setDir, 'a-v1.html'),
    '--screenshot',
    shot,
  ]);
  return setDir;
}

/** Creates an empty set directory inside a scratch directory, so that a test can place a file beside the set. */
function makeSetDir(): string {
  return path.join(makeScratchDir('index-prototypes-serve-'), 'set');
}

/** Sends a verdict body as JSON from the server's own origin, unless `headers` replace those headers. */
function postVerdict(server: RunningServer, body: unknown, headers: Record<string, string> = {}) {
  const port = new URL(server.url).port;
  return send(server, {
    method: 'POST',
    path: '/verdicts',
    headers: {
      'Content-Type': 'application/json',
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/** Registers prototype `slug` with title `A` for `a` and the slug itself otherwise. */
async function registerPrototype(setDir: string, slug: string, flags: string[]): Promise<void> {
  const title = slug === 'a' ? 'A' : slug;
  const base = flags.includes('--set-title') ? [] : ['--set-title', 'S'];
  const result = await runIndexPrototypes({
    argv: ['register', '--set-dir', setDir, '--slug', slug, '--title', title, ...base, ...flags],
    now: NOW,
  });
  if (!result.ok) {
    throw new Error(`register failed: ${result.message}`);
  }
}

/**
 * Sends a raw request, so that a test can set the `Host` header, and returns the status, the lower-cased headers, and
 * the body.
 */
function send(
  server: RunningServer,
  options: { method?: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  const url = new URL(server.url);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers,
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    request.on('error', reject);
    request.end(options.body);
  });
}

/** Creates a `local` set and starts its server, which the test closes when it finishes. */
async function startLocalSet(): Promise<{ server: RunningServer; setDir: string }> {
  const setDir = await makeLocalSet();
  const server = await startServer(setDir);
  if ('error' in server) {
    throw new Error(`startServer failed: ${server.message}`);
  }
  running.push(server);
  return { server, setDir };
}

// endregion | Helpers
