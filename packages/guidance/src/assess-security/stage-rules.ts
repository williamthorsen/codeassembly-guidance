import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parse, stringify } from 'yaml';

import { isRecord } from '../lib/type-guards.ts';
import { CommandError } from './command-error.ts';
import { readRulesManifest, RULES_MANIFEST, type RulesManifest } from './rules-manifest.ts';
import { SEMGREP_RULES_SOURCE } from './tools.ts';

/** Options of one staging. */
export interface StageRulesOptions {
  rulesDir: string;
  /** A directory in which the staging creates and removes its scratch checkout. */
  tmpdir: string;
  replace: boolean;
  now: Date;
}

/** Runs `git -C root` with `args` and returns its stdout, throwing on a non-zero exit. */
export type GitRunner = (args: readonly string[], root: string) => string;

/**
 * Top-level directories of semgrep-rules that the open-source engine cannot use: those without rules, and `apex`,
 * whose rules need the Pro engine and fail to load.
 */
const SKIPPED_DIRECTORIES = new Set(['.git', '.github', 'apex', 'scripts', 'stats']);

/**
 * Fetches semgrep-rules at the pinned commit and writes each rule that has `metadata.owasp` into `rulesDir`, keeping
 * each file's relative path, then writes the manifest. `rulesDir`, and a ruleset that `--replace` replaces in it,
 * change only once the selection succeeds.
 */
export function stageSemgrepRules(options: StageRulesOptions, git: GitRunner): RulesManifest & { rulesDir: string } {
  const replacing = checkRulesDir(options.rulesDir, options.replace);
  const scratch = mkdtempSync(path.join(options.tmpdir, 'assess-security-rules-'));
  try {
    const checkout = path.join(scratch, 'checkout');
    const out = path.join(scratch, 'out');
    mkdirSync(checkout);
    mkdirSync(out);
    git(['init', '--quiet'], checkout);
    git(['remote', 'add', 'origin', SEMGREP_RULES_SOURCE.url], checkout);
    git(['fetch', '--quiet', '--depth', '1', 'origin', SEMGREP_RULES_SOURCE.commit], checkout);
    git(['checkout', '--quiet', 'FETCH_HEAD'], checkout);

    const rules = selectOwaspRules(checkout, out);
    const manifest: RulesManifest = {
      source: SEMGREP_RULES_SOURCE.url,
      commit: SEMGREP_RULES_SOURCE.commit,
      rules,
      stagedAt: options.now.toISOString(),
    };
    writeFileSync(path.join(out, RULES_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    if (replacing) rmSync(options.rulesDir, { recursive: true, force: true });
    mkdirSync(path.dirname(options.rulesDir), { recursive: true });
    cpSync(out, options.rulesDir, { recursive: true });
    return { rulesDir: options.rulesDir, ...manifest };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// region | Helpers

/**
 * Refuses a non-empty `rulesDir` unless `replace` is set and the directory holds a staged ruleset, and returns whether
 * the staging replaces it.
 */
function checkRulesDir(rulesDir: string, replace: boolean): boolean {
  if (!existsSync(rulesDir) || readdirSync(rulesDir).length === 0) return false;
  if (!replace) {
    throw new CommandError('invalid-args', `${rulesDir} is not empty; pass --replace to restage it`);
  }
  if (readRulesManifest(rulesDir) === undefined) {
    throw new CommandError('invalid-args', `${rulesDir} does not contain a staged ruleset's ${RULES_MANIFEST}`);
  }
  return true;
}

/** Returns true when the YAML file at `relative` is a candidate rule file rather than a fixture. */
function isCandidate(relative: string): boolean {
  const [top] = relative.split(path.sep);
  if (top === undefined || SKIPPED_DIRECTORIES.has(top)) return false;
  const name = path.basename(relative);
  if (name.includes('.test.') || name.includes('.fixed.')) return false;
  return name.endsWith('.yaml') || name.endsWith('.yml');
}

/** Writes each candidate file's OWASP-tagged rules from `checkout` to the same path under `out`, and counts them. */
function selectOwaspRules(checkout: string, out: string): number {
  let count = 0;
  const entries = readdirSync(checkout, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = path.join(entry.parentPath, entry.name);
    const relative = path.relative(checkout, absolute);
    if (!isCandidate(relative)) continue;
    let document: unknown;
    try {
      document = parse(readFileSync(absolute, 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(document) || !Array.isArray(document['rules'])) continue;
    const kept = document['rules'].filter(
      (rule) => isRecord(rule) && isRecord(rule['metadata']) && 'owasp' in rule['metadata'],
    );
    if (kept.length === 0) continue;
    mkdirSync(path.join(out, path.dirname(relative)), { recursive: true });
    writeFileSync(path.join(out, relative), stringify({ rules: kept }));
    count += kept.length;
  }
  return count;
}

// endregion | Helpers
