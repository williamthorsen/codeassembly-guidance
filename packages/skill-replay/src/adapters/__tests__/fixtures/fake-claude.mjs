// Stands in for `claude` in the adapter's tool test; `FAKE_CLAUDE_MODE` selects its behavior, and
// `FAKE_CLAUDE_FILLER_LINES` sets how many lines a complete run writes to stdout and stderr before its result.
if (process.argv.includes('--version')) {
  process.stdout.write('9.9.9 (Claude Code)\n');
  process.exit(0);
}
const mode = process.env.FAKE_CLAUDE_MODE;
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
emit({ type: 'system', subtype: 'init', model: 'fake-model' });
if (mode === 'complete') {
  const fillerLines = Number(process.env.FAKE_CLAUDE_FILLER_LINES ?? 0);
  for (let index = 0; index < fillerLines; index++) {
    emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'x'.repeat(1000) }] } });
    process.stderr.write(`stderr line ${index}\n`);
  }
  emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'done' }] } });
  const cmux = Object.keys(process.env).filter((name) => name.startsWith('CMUX_'));
  const result = `prefix=${process.env.CLAUDE_CODE_SHELL_PREFIX} shell=${process.env.SHELL} cmux=[${cmux.join(',')}] args=${process.argv.slice(2).join(' ')}`;
  emit({ type: 'result', subtype: 'success', is_error: false, result, total_cost_usd: 0.5 });
} else if (mode === 'chatty') {
  let id = 0;
  setInterval(() => emit({ type: 'assistant', message: { id: `m${++id}`, content: [] } }), 5);
} else {
  setInterval(() => {}, 1000);
}
