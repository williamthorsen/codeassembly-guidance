import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveCaptureTarget } from '../resolve-capture-target.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const VAULT_A = join(FIXTURES, 'vault-a');
const VAULT_B = join(FIXTURES, 'vault-b');
const VAULT_READONLY = join(FIXTURES, 'vault-readonly');
const HOME_WITH_DEFAULT = join(FIXTURES, 'home-with-default');
const HOME_DEFAULT_NAMED = join(FIXTURES, 'home-default-named');
const HOME_READONLY_DEFAULT = join(FIXTURES, 'home-readonly-default');
const HOME_UNRESOLVABLE_DEFAULT = join(FIXTURES, 'home-unresolvable-default');
const HOME_WITH_FEEDBACK = join(FIXTURES, 'home-with-feedback');
const HOME_READONLY_FEEDBACK = join(FIXTURES, 'home-readonly-feedback');
const HOME_UNRESOLVABLE_FEEDBACK = join(FIXTURES, 'home-unresolvable-feedback');
const HOME_WITH_LOCAL_TIER = join(FIXTURES, 'home-with-local-tier');
// A working directory whose `.agents/kb.yaml` declares `project-vault` as a store, the `default_kb`, and the
// `feedback_kb`.
const PROJECT_REGISTRY = join(FIXTURES, 'project-registry');
// A home directory without a `.agents/kb.yaml`, so the user-global registry is empty.
const HOME_EMPTY = FIXTURES;

describe(resolveCaptureTarget, () => {
  it('resolves an explicit --store by registry name', async () => {
    const result = await resolveCaptureTarget({ explicitName: 'named-vault-a', home: HOME_WITH_DEFAULT });

    expect(result).toEqual({ ok: true, store: { name: 'named-vault-a', path: VAULT_A } });
  });

  it('returns not-registered when the explicit name does not match any entry', async () => {
    const result = await resolveCaptureTarget({ explicitName: 'no-such-store', home: HOME_WITH_DEFAULT });

    expect(result).toEqual({ ok: false, reason: 'not-registered', requestedName: 'no-such-store' });
  });

  it('resolves the @default sentinel to the configured default_kb', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_WITH_DEFAULT });

    expect(result).toEqual({ ok: true, store: { name: 'global-vault', path: VAULT_B } });
  });

  it('treats --store default as a concrete name, resolving the KB named "default" not the sentinel target', async () => {
    const result = await resolveCaptureTarget({ explicitName: 'default', home: HOME_DEFAULT_NAMED });

    expect(result).toEqual({ ok: true, store: { name: 'default', path: VAULT_A } });
  });

  it('resolves @default to the configured default even when a KB named "default" is registered', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_DEFAULT_NAMED });

    expect(result).toEqual({ ok: true, store: { name: 'other-vault', path: VAULT_B } });
  });

  it('refuses a readonly default_kb resolved via @default', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_READONLY_DEFAULT });

    expect(result).toEqual({ ok: false, reason: 'readonly-store', name: 'readonly-default', path: VAULT_READONLY });
  });

  it('returns no-default when @default is given but the registry does not configure default_kb', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_EMPTY });

    expect(result).toEqual({ ok: false, reason: 'no-default' });
  });

  it('includes the registry error when @default names an unresolvable default_kb', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_UNRESOLVABLE_DEFAULT });

    expect(result).toEqual({
      ok: false,
      reason: 'no-default',
      registryError: expect.stringMatching(/default_kb "ghost" does not match any registered KB/),
    });
  });

  it('resolves the @feedback sentinel to the configured feedback_kb', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_WITH_FEEDBACK });

    expect(result).toEqual({ ok: true, store: { name: 'feedback-vault', path: VAULT_A } });
  });

  it('refuses a readonly feedback_kb resolved via @feedback', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_READONLY_FEEDBACK });

    expect(result).toEqual({ ok: false, reason: 'readonly-store', name: 'readonly-feedback', path: VAULT_READONLY });
  });

  it('returns no-feedback when @feedback is given but only default_kb is configured', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_WITH_DEFAULT });

    expect(result).toEqual({ ok: false, reason: 'no-feedback' });
  });

  it('includes the registry error when @feedback names an unresolvable feedback_kb', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_UNRESOLVABLE_FEEDBACK });

    expect(result).toEqual({
      ok: false,
      reason: 'no-feedback',
      registryError: expect.stringMatching(/feedback_kb "ghost" does not match any registered KB/),
    });
  });

  it('includes the feedback store in missing-store when feedback_kb is configured', async () => {
    const result = await resolveCaptureTarget({ explicitName: null, home: HOME_WITH_FEEDBACK });

    expect(result).toEqual({
      ok: false,
      reason: 'missing-store',
      registeredStores: ['feedback-vault', 'global-vault'],
      defaultName: 'global-vault',
      feedbackName: 'feedback-vault',
    });
  });

  it('refuses an omitted --store with missing-store, listing the registered stores and the default', async () => {
    const result = await resolveCaptureTarget({ explicitName: null, home: HOME_WITH_DEFAULT });

    expect(result).toEqual({
      ok: false,
      reason: 'missing-store',
      registeredStores: ['global-vault', 'named-vault-a'],
      defaultName: 'global-vault',
    });
  });

  it('returns missing-store with an empty store list and without a default when the registry is empty', async () => {
    const result = await resolveCaptureTarget({ explicitName: null, home: HOME_EMPTY });

    expect(result).toEqual({ ok: false, reason: 'missing-store', registeredStores: [] });
  });

  it('includes the registry error in missing-store when the registry is unresolvable', async () => {
    const result = await resolveCaptureTarget({ explicitName: null, home: HOME_UNRESOLVABLE_DEFAULT });

    expect(result).toEqual({
      ok: false,
      reason: 'missing-store',
      registeredStores: [],
      registryError: expect.stringMatching(/default_kb "ghost" does not match any registered KB/),
    });
  });

  it('resolves an explicit --store that only the user-local kb.local.yaml registers', async () => {
    const result = await resolveCaptureTarget({ explicitName: 'local-vault', home: HOME_WITH_LOCAL_TIER });

    expect(result).toEqual({ ok: true, store: { name: 'local-vault', path: VAULT_A } });
  });

  it('returns not-registered for a store that kb.local.yaml drops', async () => {
    const result = await resolveCaptureTarget({ explicitName: 'dropped-vault', home: HOME_WITH_LOCAL_TIER });

    expect(result).toEqual({ ok: false, reason: 'not-registered', requestedName: 'dropped-vault' });
  });

  it('resolves @default to the user-local default_kb over the user-global one', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_WITH_LOCAL_TIER });

    expect(result).toEqual({ ok: true, store: { name: 'local-vault', path: VAULT_A } });
  });

  it('resolves @feedback to the user-local feedback_kb over the user-global one', async () => {
    const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_WITH_LOCAL_TIER });

    expect(result).toEqual({ ok: true, store: { name: 'local-vault', path: VAULT_A } });
  });

  describe('with a project registry in the working directory', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('does not resolve a store that only the project registers', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue(PROJECT_REGISTRY);

      const result = await resolveCaptureTarget({ explicitName: 'project-vault', home: HOME_EMPTY });

      expect(result).toEqual({ ok: false, reason: 'not-registered', requestedName: 'project-vault' });
    });

    it('does not resolve @default to the default_kb that only the project declares', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue(PROJECT_REGISTRY);

      const result = await resolveCaptureTarget({ explicitName: '@default', home: HOME_EMPTY });

      expect(result).toEqual({ ok: false, reason: 'no-default' });
    });

    it('does not resolve @feedback to the feedback_kb that only the project declares', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue(PROJECT_REGISTRY);

      const result = await resolveCaptureTarget({ explicitName: '@feedback', home: HOME_EMPTY });

      expect(result).toEqual({ ok: false, reason: 'no-feedback' });
    });

    it('omits the project store and roles from missing-store', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue(PROJECT_REGISTRY);

      const result = await resolveCaptureTarget({ explicitName: null, home: HOME_EMPTY });

      expect(result).toEqual({ ok: false, reason: 'missing-store', registeredStores: [] });
    });
  });
});
