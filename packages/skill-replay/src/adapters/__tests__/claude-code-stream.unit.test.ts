import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { StreamReader } from '../claude-code-stream.ts';

describe(StreamReader, () => {
  it('reads the final message, model, cost, and turns of a completed stream', () => {
    const reader = readFixture('completed.jsonl');

    expect(reader.summarize()).toEqual({
      finalText: 'Created #12\nhttps://github.com/example-org/example-repo/issues/12',
      model: 'claude-sonnet-5-5',
      costUsd: 0.4231,
      turns: 2,
      succeeded: true,
      error: undefined,
    });
  });

  it('reads a stream split mid-line', () => {
    const text = readFileSync(fixturePath('completed.jsonl'), 'utf8');
    const reader = new StreamReader();

    for (let index = 0; index < text.length; index += 7) reader.push(text.slice(index, index + 7));

    expect(reader.summarize()).toMatchObject({ turns: 2, succeeded: true });
  });

  it('reports an error result', () => {
    expect(readFixture('error-result.jsonl').summarize()).toMatchObject({
      succeeded: false,
      error: 'the result reports error_during_execution',
      costUsd: 0.01,
    });
  });

  it('falls back to the last assistant text for a stream that ends without a result', () => {
    expect(readFixture('no-result.jsonl').summarize()).toMatchObject({
      finalText: 'Partial answer',
      succeeded: false,
      error: 'the stream ended without a result',
      turns: 1,
    });
  });
});

// region | Helpers

/** Returns the path of a fixture stream. */
function fixturePath(name: string): string {
  return path.join(import.meta.dirname, 'fixtures', name);
}

/** Returns a reader that has consumed a fixture stream whole. */
function readFixture(name: string): StreamReader {
  const reader = new StreamReader();
  reader.push(readFileSync(fixturePath(name), 'utf8'));
  return reader;
}

// endregion | Helpers
