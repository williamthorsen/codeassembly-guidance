import { describe, expect, it } from 'vitest';

import { prepareEvent } from '../prepare-event.ts';
import type { CaptureContext, ParsedArgs } from '../types.ts';

const ID = '01HZZZZZZZZZZZZZZZZZZZZZZZZ';
const CAPTURED_AT = '2026-06-04T06:57:22Z';

const CONTEXT: CaptureContext = { session: 'session-abc', cwd: '/tmp/work', repo: 'owner/name' };

/** Builds the parsed args of a fresh capture, with overrides merged in. */
function argsFor(overrides: Partial<ParsedArgs>): ParsedArgs {
  return {
    store: 'codeassembly',
    summary: 'Something noticed',
    skill: null,
    model: null,
    harness: null,
    tags: [],
    impact: null,
    amend: null,
    shared: false,
    ...overrides,
  };
}

describe(prepareEvent, () => {
  it('composes the observation from the auto-derived id and capture timestamp and the agent-supplied summary', () => {
    const observation = prepareEvent({
      args: argsFor({}),
      context: CONTEXT,
      id: ID,
      capturedAt: CAPTURED_AT,
      body: 'Noticed a thing.',
    });

    expect(observation).toEqual({
      id: ID,
      createdAt: CAPTURED_AT,
      session: 'session-abc',
      cwd: '/tmp/work',
      title: 'Something noticed',
      tags: [],
      addressedBy: [],
      extra: { repo: 'owner/name' },
      body: 'Noticed a thing.',
    });
  });

  it('omits repo when the context does not include a resolvable remote', () => {
    const observation = prepareEvent({
      args: argsFor({}),
      context: { session: 'session-abc', cwd: '/tmp/work' },
      id: ID,
      capturedAt: CAPTURED_AT,
      body: '',
    });

    expect(observation.extra).not.toHaveProperty('repo');
  });

  it('omits session when the harness does not expose a session id', () => {
    const observation = prepareEvent({
      args: argsFor({}),
      context: { cwd: '/tmp/work' },
      id: ID,
      capturedAt: CAPTURED_AT,
      body: '',
    });

    expect(observation).not.toHaveProperty('session');
  });

  it('records the agent-supplied skill, model, harness, and tags', () => {
    const observation = prepareEvent({
      args: argsFor({ skill: 'kb-retrieve', model: 'claude-opus-4-8', harness: 'claude', tags: ['recall', 'kb'] }),
      context: CONTEXT,
      id: ID,
      capturedAt: CAPTURED_AT,
      body: '',
    });

    expect(observation.extra).toEqual({
      repo: 'owner/name',
      skill: 'kb-retrieve',
      model: 'claude-opus-4-8',
      harness: 'claude',
    });
    expect(observation.tags).toEqual(['recall', 'kb']);
  });

  it('records the supplied impact', () => {
    const observation = prepareEvent({
      args: argsFor({ impact: 'high' }),
      context: CONTEXT,
      id: ID,
      capturedAt: CAPTURED_AT,
      body: '',
    });

    expect(observation.impact).toBe('high');
  });

  it('omits impact when none is supplied', () => {
    const observation = prepareEvent({
      args: argsFor({}),
      context: CONTEXT,
      id: ID,
      capturedAt: CAPTURED_AT,
      body: '',
    });

    expect(observation).not.toHaveProperty('impact');
  });
});
