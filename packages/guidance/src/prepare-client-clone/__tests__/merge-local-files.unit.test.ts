import { describe, expect, it } from 'vitest';

import {
  EMPTY_STATE,
  mergeCodeassemblyLocal,
  mergeExcludes,
  mergeKbBinding,
  mergeOwnedList,
  mergeSettings,
  parseState,
  serializeState,
} from '../merge-local-files.ts';

const KB = { name: 'engagement', path: '/vaults/engagement' };

describe(mergeOwnedList, () => {
  it('drops an owned entry that is no longer wanted and keeps the developer entries', () => {
    const merge = mergeOwnedList(['mine', 'old'], ['old'], ['new']);

    expect(merge).toStrictEqual({ list: ['mine', 'new'], owned: ['new'], added: ['new'], removed: ['old'] });
  });

  it('leaves an entry that the developer already had as the developer entry', () => {
    const merge = mergeOwnedList(['shared'], [], ['shared']);

    expect(merge).toStrictEqual({ list: ['shared'], owned: [], added: [], removed: [] });
  });
});

describe(mergeSettings, () => {
  it('adds the deny rules and the write grant, keeping the other settings', () => {
    const text = JSON.stringify({ model: 'x', permissions: { deny: ['Bash(rm *)'], allow: ['Read'] } });

    const merge = mergeSettings({
      text,
      owned: { denyRules: [], allowWrite: [] },
      denyRules: ['Bash(git push *)'],
      allowWrite: [KB.path],
    });

    expect(merge.ok && JSON.parse(merge.text)).toStrictEqual({
      model: 'x',
      permissions: { deny: ['Bash(rm *)', 'Bash(git push *)'], allow: ['Read'] },
      sandbox: { filesystem: { allowWrite: [KB.path] } },
    });
  });

  it('yields the same text and ownership on a second run', () => {
    const input = { owned: { denyRules: [], allowWrite: [] }, denyRules: ['Bash(a *)'], allowWrite: [KB.path] };
    const first = mergeSettings({ ...input, text: undefined });
    if (!first.ok) throw new Error(first.message);

    const second = mergeSettings({
      ...input,
      text: first.text,
      owned: { denyRules: first.deny.owned, allowWrite: first.allowWrite.owned },
    });

    expect(second).toMatchObject({ ok: true, text: first.text, deny: { added: [], removed: [] } });
  });

  it('refuses settings that do not parse, rather than overwriting them', () => {
    const merge = mergeSettings({ text: '{ // comment', owned: EMPTY_STATE, denyRules: [], allowWrite: [] });

    expect(merge).toMatchObject({ ok: false, error: 'invalid-settings' });
  });
});

describe(mergeCodeassemblyLocal, () => {
  const source = { name: 'guidance', path: '/content' };

  it('creates the declaration, with the source that provides the collection, in a missing file', () => {
    expect(mergeCodeassemblyLocal(undefined, source)).toStrictEqual({
      ok: true,
      text: 'sources:\n  - name: guidance\n    path: /content\ncollections:\n  use:\n    - client-engagement\n',
    });
  });

  it('adds the source and the collection beside the existing ones, once', () => {
    const text = '# local\nsources:\n  - name: other\n    path: /other\ncollections:\n  use:\n    - triage\n';
    const first = mergeCodeassemblyLocal(text, source);
    const second = first.ok ? mergeCodeassemblyLocal(first.text, source) : first;

    expect(second).toStrictEqual({
      ok: true,
      text:
        '# local\nsources:\n  - name: other\n    path: /other\n  - name: guidance\n    path: /content\n' +
        'collections:\n  use:\n    - triage\n    - client-engagement\n',
    });
  });

  it('keeps a source of the same name that the developer declared', () => {
    const text = 'sources:\n  - name: guidance\n    path: /mine\n';

    expect(mergeCodeassemblyLocal(text, source)).toMatchObject({ ok: true, text: expect.stringContaining('/mine') });
  });
});

describe(mergeKbBinding, () => {
  it('registers the KB and makes it the default', () => {
    expect(mergeKbBinding({ text: undefined, owned: undefined, kb: KB })).toStrictEqual({
      ok: true,
      text: 'kbs:\n  engagement:\n    path: /vaults/engagement\ndefault_kb: engagement\n',
    });
  });

  it('replaces the KB that the skill bound before', () => {
    const first = mergeKbBinding({ text: undefined, owned: undefined, kb: { name: 'old', path: '/vaults/old' } });
    if (!first.ok) throw new Error(first.message);

    const second = mergeKbBinding({ text: first.text, owned: { name: 'old', path: '/vaults/old' }, kb: KB });

    expect(second).toStrictEqual({
      ok: true,
      text: 'kbs:\n  engagement:\n    path: /vaults/engagement\ndefault_kb: engagement\n',
    });
  });

  it('refuses to replace a default that the skill did not write', () => {
    expect(mergeKbBinding({ text: 'default_kb: theirs\n', owned: undefined, kb: KB })).toMatchObject({
      ok: false,
      error: 'kb-binding-conflict',
    });
  });
});

describe(mergeExcludes, () => {
  it('appends the skill lines after the existing ones, once', () => {
    const first = mergeExcludes({ text: '# git ls-files\n*.log\n', owned: [], desired: ['/.agents/kb.yaml'] });
    const second = mergeExcludes({ text: first.text, owned: first.owned, desired: ['/.agents/kb.yaml'] });

    expect(second.text).toBe('# git ls-files\n*.log\n/.agents/kb.yaml\n');
    expect(second.added).toStrictEqual([]);
  });
});

describe(parseState, () => {
  it('treats a missing file as a first run', () => {
    expect(parseState(undefined)).toStrictEqual({ ok: true, state: EMPTY_STATE });
  });

  it('reads back what it serializes', () => {
    const state = { ...EMPTY_STATE, kb: KB, denyRules: ['Bash(a *)'] };

    expect(parseState(serializeState(state))).toStrictEqual({ ok: true, state });
  });

  it.each(['not json', '{"version": 2}', '{"version": 1, "denyRules": "x"}'])('refuses %s', (text) => {
    expect(parseState(text)).toMatchObject({ ok: false, error: 'invalid-state' });
  });
});
