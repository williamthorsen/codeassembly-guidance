import {
  type KbDeclaredKeys,
  type KbKind,
  loadKbConfig,
  loadStoreSettings,
  type StoreVisibility,
} from '@williamthorsen/kb/config';
import { type KbRegistryEntry, tryLoadKbRegistry } from '@williamthorsen/kb/discovery';
import { resolveKbDir } from '@williamthorsen/kb/layout';
import { describeError } from '@williamthorsen/toolbelt.errors';

/** What a store declares it is for, as kb-add reports it. */
export interface DeclarationReport {
  /** One sentence stating what belongs in the store; `null` when undeclared. */
  scope: string | null;
  /** Whether the store serves one repository or a subject area; `null` when undeclared. */
  kind: KbKind | null;
  /** The repository that a `project` store serves, as `owner/name`. */
  repo?: string;
  /** Whether the declaration is complete: `scope` and `kind`, plus `repo` for a `project` store. */
  declared: boolean;
}

/** A registered knowledge base with its declaration, for choosing a write destination. */
export interface KnowledgeBaseListing extends DeclarationReport {
  /** The KB's registry name. */
  name: string;
  /** Absolute path to the KB's root directory. */
  path: string;
  /** Whether `kb.yaml` marks the KB `readonly: true`, which refuses a write. */
  readonly: boolean;
  /** Why the store's settings could not be loaded; the declaration is then reported as absent. */
  configError?: string;
}

/**
 * Lists every KB in the merged `kb.yaml` registry, ordered by name, with the declaration that
 * {@link loadStoreDeclaration} reads from each one.
 *
 * A config that cannot be loaded marks its own entry rather than failing the listing, so one broken store does not hide
 * the others. An unreadable registry yields an empty list without a warning, because the KB resolver that runs first
 * already reports it.
 */
export async function listKnowledgeBases(input: { startDir: string; home?: string }): Promise<KnowledgeBaseListing[]> {
  const { config: registry } = await tryLoadKbRegistry({
    projectDir: input.startDir,
    ...(input.home !== undefined && { home: input.home }),
  });
  const listings = await Promise.all(registry.entries.map((entry) => listEntry(entry)));
  return listings.toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Reads what the store at `storePath` declares: `scope` and `visibility` from whichever layout the store has, and
 * `kind` and `repo` from `.kb/config.yaml`, which keeps them in both layouts. Throws a `KbLoaderError` when either file
 * has a structural defect.
 */
export async function loadStoreDeclaration(
  storePath: string,
): Promise<{ keys: KbDeclaredKeys; visibility: StoreVisibility }> {
  const [config, settings] = await Promise.all([
    loadKbConfig({ kbRoot: { path: storePath, kbDir: resolveKbDir(storePath) } }),
    loadStoreSettings(storePath),
  ]);
  const keys: KbDeclaredKeys = {
    ...(settings.scope !== undefined && { scope: settings.scope }),
    ...(config.kind !== undefined && { kind: config.kind }),
    ...(config.repo !== undefined && { repo: config.repo }),
  };
  return { keys, visibility: settings.visibility };
}

/** Reports the declaration contained in a store's declared keys. */
export function reportDeclaration(config: KbDeclaredKeys): DeclarationReport {
  const scope = config.scope ?? null;
  const kind = config.kind ?? null;
  const declared = scope !== null && kind !== null && (kind !== 'project' || config.repo !== undefined);
  return { scope, kind, ...(config.repo !== undefined && { repo: config.repo }), declared };
}

// region | Helpers

/** Reads one registry entry's declaration. */
async function listEntry(entry: KbRegistryEntry): Promise<KnowledgeBaseListing> {
  const identity = { name: entry.name, path: entry.path, readonly: entry.readonly === true };
  try {
    const { keys } = await loadStoreDeclaration(entry.path);
    return { ...identity, ...reportDeclaration(keys) };
  } catch (error) {
    return { ...identity, ...reportDeclaration({}), configError: describeError(error) };
  }
}

// endregion | Helpers
