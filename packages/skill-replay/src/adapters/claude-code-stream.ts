import { z } from 'zod';

// The shape of `claude -p --output-format stream-json --verbose` events is not a documented contract; the fixtures
// under `__tests__/fixtures/` pin the fields that this reader uses, and nothing else parses the stream.
const eventSchema = z.looseObject({ type: z.string() });
const initEventSchema = z.looseObject({ type: z.literal('system'), subtype: z.literal('init'), model: z.string() });
const assistantEventSchema = z.looseObject({
  type: z.literal('assistant'),
  message: z.looseObject({
    id: z.string(),
    model: z.string().optional(),
    content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).default([]),
  }),
});
const resultEventSchema = z.looseObject({
  type: z.literal('result'),
  subtype: z.string(),
  is_error: z.boolean().default(false),
  result: z.string().optional(),
  total_cost_usd: z.number().optional(),
});

/** What a stream has reported so far. */
export interface StreamSummary {
  /** The result's text, or the last assistant text when the stream ended without a result. */
  finalText: string;
  model?: string | undefined;
  costUsd?: number | undefined;
  /** Distinct assistant messages, each of which is one turn. */
  turns: number;
  /** Whether the stream ended with a successful result. */
  succeeded: boolean;
  /** Why the stream did not succeed, when it ended. */
  error?: string | undefined;
}

/** Reads a stream of JSON events as it arrives, keeping the facts that an outcome needs. */
export class StreamReader {
  private buffer = '';
  private readonly messageIds = new Set<string>();
  private lastText = '';
  private model: string | undefined;
  private result: z.infer<typeof resultEventSchema> | undefined;

  /** Returns the number of distinct assistant messages read so far. */
  get turns(): number {
    return this.messageIds.size;
  }

  /** Consumes a chunk of the stream, which may end mid-line. */
  push(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) this.readLine(line);
  }

  /** Returns the summary, reading any final line that lacked a newline. */
  summarize(): StreamSummary {
    if (this.buffer.trim() !== '') this.readLine(this.buffer);
    this.buffer = '';
    const result = this.result;
    const succeeded = result !== undefined && result.subtype === 'success' && !result.is_error;
    let error: string | undefined;
    if (result === undefined) error = 'the stream ended without a result';
    else if (!succeeded) error = `the result reports ${result.subtype}`;
    return {
      finalText: result?.result ?? this.lastText,
      model: this.model,
      costUsd: result?.total_cost_usd,
      turns: this.messageIds.size,
      succeeded,
      error,
    };
  }

  /** Records the facts of one event line, ignoring a line that is not a JSON event. */
  private readLine(line: string): void {
    if (line.trim() === '') return;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      return;
    }
    if (!eventSchema.safeParse(raw).success) return;

    const init = initEventSchema.safeParse(raw);
    if (init.success) {
      this.model = init.data.model;
      return;
    }
    const assistant = assistantEventSchema.safeParse(raw);
    if (assistant.success) {
      this.messageIds.add(assistant.data.message.id);
      this.model ??= assistant.data.message.model;
      const text = assistant.data.message.content
        .filter((block) => block.type === 'text' && block.text !== undefined)
        .map((block) => block.text)
        .join('\n');
      if (text !== '') this.lastText = text;
      return;
    }
    const result = resultEventSchema.safeParse(raw);
    if (result.success) this.result = result.data;
  }
}
