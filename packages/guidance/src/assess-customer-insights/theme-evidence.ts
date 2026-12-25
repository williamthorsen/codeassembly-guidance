/** Reads a support source's theme file, and resolves the themes that a finding's evidence cites against it. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { type Themes, ThemesSchema } from './coding-schemas.ts';
import type { ThemeEvidence, ThemeReference } from './finding-schemas.ts';
import { getFileSourceDir, listFileSources, readJsonFile } from './run-files.ts';

/** A theme that a finding cites, with its count and the customer conversations that are the count's base. */
export interface CitedTheme {
  source: string;
  id: string;
  name: string;
  kind: Themes['themes'][number]['kind'];
  area: string | null;
  conversations: number;
  percentOfCustomer: number;
  customerConversations: number;
}

/** Describes a cited theme with its count against the customer conversations, never against the sample's size. */
export function describeCitedTheme(theme: CitedTheme): string {
  return `${theme.name} (${theme.source} ${theme.id}): ${theme.conversations} of ${theme.customerConversations} customer conversations (${theme.percentOfCustomer}%)`;
}

/** Returns each file source of the run that has a theme file, in name order. */
export function listThemeSources(runDir: string): string[] {
  return listFileSources(runDir).filter((source) => existsSync(getThemesPath(runDir, source)));
}

/** Reads a source's theme file, refusing a source without one with `missing-themes`. */
export function readThemes(runDir: string, source: string): Themes {
  return readJsonFile(getThemesPath(runDir, source), ThemesSchema, 'missing-themes');
}

/**
 * Resolves a finding's theme evidence against its source's theme file. Refuses a source without a theme file with
 * `missing-themes`, a theme that the file does not contain with `unknown-theme`, and an excerpt that is not one of
 * that theme's excerpts for its conversation with `unknown-excerpt`, so that every quoted excerpt is one that
 * `check-codings` passed. A refusal names the excerpt's conversation, never its text.
 */
export function resolveThemeEvidence(runDir: string, findingId: string, item: ThemeEvidence): CitedTheme {
  const { theme, customerConversations } = findTheme(runDir, findingId, item);
  for (const excerpt of item.excerpts) {
    const checked = theme.excerpts.some(
      (candidate) => candidate.conversation === excerpt.conversation && candidate.text === excerpt.text,
    );
    if (!checked) {
      throw new CommandError(
        'unknown-excerpt',
        `${findingId} quotes an excerpt of ${excerpt.conversation} for ${item.source} ${item.theme} that the theme file does not contain`,
      );
    }
  }
  return citeTheme(item.source, theme, customerConversations);
}

/**
 * Resolves a theme that a finding or its second-source result cites against its source's theme file. Refuses a source
 * without a theme file with `missing-themes`, and a theme that the file does not contain with `unknown-theme`.
 */
export function resolveThemeReference(runDir: string, findingId: string, item: ThemeReference): CitedTheme {
  const { theme, customerConversations } = findTheme(runDir, findingId, item);
  return citeTheme(item.source, theme, customerConversations);
}

// region | Helpers

type Theme = Themes['themes'][number];

/** Returns a theme with the base of its count, in the form that a description of it reads. */
function citeTheme(source: string, theme: Theme, customerConversations: number): CitedTheme {
  return {
    source,
    id: theme.id,
    name: theme.name,
    kind: theme.kind,
    area: theme.area,
    conversations: theme.conversations,
    percentOfCustomer: theme.percentOfCustomer,
    customerConversations,
  };
}

/** Finds a cited theme in its source's theme file, with the customer conversations that are the base of its count. */
function findTheme(
  runDir: string,
  findingId: string,
  item: ThemeReference,
): { theme: Theme; customerConversations: number } {
  const themes = readThemes(runDir, item.source);
  const theme = themes.themes.find((candidate) => candidate.id === item.theme);
  if (theme === undefined) {
    throw new CommandError(
      'unknown-theme',
      `${findingId} cites ${item.source} ${item.theme}, which the theme file does not contain`,
    );
  }
  return { theme, customerConversations: themes.customerConversations };
}

/** Returns the path of a source's theme file. */
function getThemesPath(runDir: string, source: string): string {
  return path.join(getFileSourceDir(runDir, source), 'themes.json');
}

// endregion | Helpers
