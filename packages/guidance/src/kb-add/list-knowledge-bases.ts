import { type KbConfig, type KbKind, loadKbConfig } from '@williamthorsen/kb/config';
import { type KbRegistryEntry, tryLoadKbRegistry } from '@williamthorsen/kb/discovery';
import { resolveKbDir } from '@williamthorsen/kb/layout';
import { describeError } from '@williamthorsen/toolbelt.errors';

/** What a store's `.kb/config.yaml` declares it is for, as kb-add reports it. */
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
  /** Why `.kb/config.yaml` could not be loaded; the declaration is then reported as absent. */
  configError?: string;
}

/**
 * Lists every KB in the merged `kb.yaml` registry, ordered by name, with the declaration read from each one's
 * `.kb/config.yaml`.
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

/** Reports the declaration contained in a loaded store config. */
export function reportDeclaration(config: Pick<KbConfig, 'kind' | 'repo' | 'scope'>): DeclarationReport {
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
    const config = await loadKbConfig({ kbRoot: { path: entry.path, kbDir: resolveKbDir(entry.path) } });
    return { ...identity, ...reportDeclaration(config) };
  } catch (error) {
    return { ...identity, ...reportDeclaration({}), configError: describeError(error) };
  }
}

// endregion | Helpers
