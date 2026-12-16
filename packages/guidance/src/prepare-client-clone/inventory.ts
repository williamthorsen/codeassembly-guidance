/**
 * The read-only inventory of a client's clone: the files that steer an agent, the hooks and MCP servers that a
 * session would start, the entry points that the agent classifies, and the credentials and production tools present.
 * It reads files and never runs anything in the clone.
 */
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '../lib/type-guards.ts';
import { PRODUCTION_CLIS } from './production-clis.ts';

/** A hook that a session or a git operation in the clone runs. */
export interface Hook {
  source: string;
  event?: string;
  command?: string;
}

/** An MCP server that the clone's config declares. */
export interface McpServer {
  source: string;
  name: string;
  command?: string;
}

/** A runnable entry point, identified for classification, with the command prefixes by which a session runs it. */
export interface EntryPoint {
  id: string;
  kind: 'executable' | 'make-target' | 'package-script';
  source: string;
  name: string;
  /** The script's or recipe's command text; absent for an executable, whose file the agent reads. */
  command?: string;
  invocations: string[];
}

/** Whether a production CLI is on `PATH`, and which of its config directories exist. */
export interface CliPresence {
  name: string;
  onPath: boolean;
  configDirs: string[];
}

/** Everything that the audit reports, each path relative to the clone. */
export interface Inventory {
  guidance: string[];
  agentSettings: string[];
  hooks: Hook[];
  mcpServers: McpServer[];
  entryPoints: EntryPoint[];
  credentialsFiles: string[];
  productionClis: CliPresence[];
  /** Config files that the inventory could not parse, so their hooks or servers are not listed. */
  unreadable: string[];
}

/** The listing of the clone's files that the inventory works from, and the machine paths that it checks. */
export interface InventoryInput {
  cloneDir: string;
  /** Tracked and untracked files that git does not ignore, relative and `/`-separated. */
  files: readonly string[];
  /** Untracked files that git ignores, relative and `/`-separated; only scanned for credentials. */
  ignoredFiles: readonly string[];
  /** The absolute path of the clone's git hooks directory. */
  gitHooksDir: string;
  home: string;
  pathDirs: readonly string[];
}

/** The interpreters and runners under which a session might start an executable script. */
export const SCRIPT_RUNNERS: readonly string[] = [
  'bash',
  'bun',
  'node',
  'npx tsx',
  'pnpm exec tsx',
  'python',
  'python3',
  'ruby',
  'sh',
  'tsx',
];

/** Directories that the inventory skips at any depth: build output, dependencies, and vendored code. */
export const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  '.git',
  '.venv',
  'build',
  'dist',
  'node_modules',
  'vendor',
]);

/** Builds the inventory of a clone from its file listing. */
export function buildInventory(input: InventoryInput): Inventory {
  const files = input.files.filter((file) => !isSkipped(file));
  const unreadable: string[] = [];
  function readJson(file: string): Record<string, unknown> | undefined {
    const value = parseJsonFile(path.join(input.cloneDir, file));
    if (value === undefined) unreadable.push(file);
    return value;
  }

  return {
    guidance: files.filter((file) => isGuidanceFile(file)),
    agentSettings: files.filter((file) => isAgentSettingsFile(file)),
    hooks: [
      ...(files.includes('.claude/settings.json') ? listClaudeHooks(readJson('.claude/settings.json')) : []),
      ...files.filter((file) => isHookManagerFile(file)).map((file) => ({ source: file })),
      ...listGitHooks(input.gitHooksDir),
    ],
    mcpServers: files.filter((file) => isMcpConfig(file)).flatMap((file) => listMcpServers(file, readJson(file))),
    entryPoints: [
      ...files
        .filter((file) => path.posix.basename(file) === 'package.json')
        .flatMap((file) => {
          const manifest = readJson(file);
          return manifest === undefined ? [] : listPackageScripts(file, manifest);
        }),
      ...files
        .filter((file) => path.posix.basename(file) === 'Makefile')
        .flatMap((file) => listMakeTargets(file, readFileSync(path.join(input.cloneDir, file), 'utf8'))),
      ...files.filter((file) => isExecutableScript(input.cloneDir, file)).map((file) => describeExecutable(file)),
    ],
    credentialsFiles: [...files, ...input.ignoredFiles.filter((file) => !isSkipped(file))]
      .filter((file) => isCredentialsFile(file))
      .toSorted(),
    productionClis: PRODUCTION_CLIS.map((cli) => ({
      name: cli.name,
      onPath: input.pathDirs.some((dir) => isExecutableFile(path.join(dir, cli.name))),
      configDirs: cli.configDirs.filter((dir) => existsSync(path.join(input.home, dir))).map((dir) => `~/${dir}`),
    })),
    unreadable,
  };
}

// region | Helpers

/** Matches a credentials file by name; `.env` templates are excluded by `isEnvTemplate`. */
const CREDENTIALS_PATTERN =
  /^(?:\.env(?:\..+)?|.*\.(?:key|keystore|p12|pem|pfx)|.*credentials.*\.json|\.npmrc|\.pypirc|id_(?:rsa|ed25519|ecdsa).*)$/u;

const EXECUTABLE_DIRECTORIES = new Set(['bin', 'scripts', 'tools']);

const SCRIPT_EXTENSIONS = new Set(['.cjs', '.js', '.mjs', '.py', '.rb', '.sh', '.ts']);

/** Describes an executable script by its path, with the prefixes that run it directly or through a runner. */
function describeExecutable(file: string): EntryPoint {
  return {
    id: `file:${file}`,
    kind: 'executable',
    source: file,
    name: path.posix.basename(file),
    invocations: [file, `./${file}`, ...SCRIPT_RUNNERS.map((runner) => `${runner} *${file}`)],
  };
}

/** Returns an MCP server's URL, or its command line, or undefined when it declares neither. */
function describeServerCommand(server: Record<string, unknown>): string | undefined {
  if (typeof server['url'] === 'string') return server['url'];
  if (typeof server['command'] !== 'string') return;
  const args = Array.isArray(server['args']) ? server['args'].filter((arg) => typeof arg === 'string') : [];
  return [server['command'], ...args].join(' ');
}

/** Returns whether a file is another agent harness's project settings. */
function isAgentSettingsFile(file: string): boolean {
  const [first] = file.split('/', 1);
  return (
    ['.claude', '.codex', '.gemini', '.rovodev'].includes(first ?? '') ||
    (first === '.cursor' && !file.startsWith('.cursor/rules/') && file !== '.cursor/mcp.json')
  );
}

/** Returns whether a file's name marks it as holding credentials, leaving out env templates. */
function isCredentialsFile(file: string): boolean {
  const name = path.posix.basename(file);
  return CREDENTIALS_PATTERN.test(name) && !isEnvTemplate(name);
}

/** Returns whether a file name marks an env template, which holds placeholders. */
function isEnvTemplate(name: string): boolean {
  return name.endsWith('.example') || ['.env.sample', '.env.template'].includes(name);
}

/** Returns whether a path is a regular file with its executable bit set. */
function isExecutableFile(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Matches a file under a `bin`, `scripts`, or `tools` directory that has a script extension or the executable bit. */
function isExecutableScript(cloneDir: string, file: string): boolean {
  const segments = file.split('/').slice(0, -1);
  if (segments.every((segment) => !EXECUTABLE_DIRECTORIES.has(segment))) return false;
  return SCRIPT_EXTENSIONS.has(path.posix.extname(file)) || isExecutableFile(path.join(cloneDir, file));
}

/** Returns whether a file is agent guidance that a harness loads. */
function isGuidanceFile(file: string): boolean {
  const name = path.posix.basename(file);
  return (
    ['.cursorrules', '.windsurfrules', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].includes(name) ||
    file === '.github/copilot-instructions.md' ||
    file.startsWith('.cursor/rules/') ||
    file.startsWith('.github/instructions/')
  );
}

/** Returns whether a file declares git hooks through a hook manager. */
function isHookManagerFile(file: string): boolean {
  const isHuskyHook = file.startsWith('.husky/') && !file.startsWith('.husky/_/');
  return isHuskyHook || ['.pre-commit-config.yaml', 'lefthook.yaml', 'lefthook.yml'].includes(file);
}

/** Returns whether a file is a project MCP server configuration. */
function isMcpConfig(file: string): boolean {
  return ['.cursor/mcp.json', '.mcp.json', '.vscode/mcp.json'].includes(file);
}

/** Returns whether a file is inside a dependency, build, or VCS directory. */
function isSkipped(file: string): boolean {
  return file
    .split('/')
    .slice(0, -1)
    .some((segment) => SKIPPED_DIRECTORIES.has(segment));
}

/** Narrows a value to an array of unknown elements. */
function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Lists the command hooks that Claude Code's project settings declare, by event. */
function listClaudeHooks(settings: Record<string, unknown> | undefined): Hook[] {
  const events = settings?.['hooks'];
  if (!isRecord(events)) return [];
  return Object.entries(events).flatMap(([event, matchers]) =>
    readArray(matchers).flatMap((matcher) =>
      readArray(isRecord(matcher) ? matcher['hooks'] : undefined).map((entry) => {
        const command = isRecord(entry) && typeof entry['command'] === 'string' ? entry['command'] : undefined;
        return { source: '.claude/settings.json', event, ...(command !== undefined && { command }) };
      }),
    ),
  );
}

/** Lists the executable hooks of the clone's git hooks directory, leaving out the samples. */
function listGitHooks(gitHooksDir: string): Hook[] {
  if (!existsSync(gitHooksDir)) return [];
  return readdirSync(gitHooksDir)
    .toSorted()
    .filter((name) => !name.endsWith('.sample') && isExecutableFile(path.join(gitHooksDir, name)))
    .map((name) => ({ source: `.git/hooks/${name}`, event: name }));
}

/** Lists a Makefile's explicit targets, each with its recipe. Pattern rules and special targets are skipped. */
function listMakeTargets(file: string, text: string): EntryPoint[] {
  const dir = path.posix.dirname(file);
  const lines = text.split('\n');
  const targets: EntryPoint[] = [];
  for (const [index, line] of lines.entries()) {
    const match = /^([^\s#:=.][^:#=]*?)\s*:(?![:=])/u.exec(line);
    if (match?.[1] === undefined) continue;
    const recipe = readRecipe(lines, index + 1);
    const names = match[1].split(/\s+/u).filter((target) => !/[$%]/u.test(target));
    for (const name of names) {
      targets.push({
        id: `make:${dir}:${name}`,
        kind: 'make-target',
        source: file,
        name,
        command: recipe.join('\n'),
        invocations: [dir === '.' ? `make ${name}` : `make -C ${dir} ${name}`],
      });
    }
  }
  return targets;
}

/** Lists the servers that an MCP configuration declares under `mcpServers` or `servers`. */
function listMcpServers(file: string, config: Record<string, unknown> | undefined): McpServer[] {
  const servers = config?.['mcpServers'] ?? config?.['servers'];
  if (!isRecord(servers)) return [];
  return Object.entries(servers).map(([name, server]) => {
    const command = isRecord(server) ? describeServerCommand(server) : undefined;
    return { source: file, name, ...(command !== undefined && { command }) };
  });
}

/** Lists a manifest's scripts, each with the package-manager prefixes that run it. */
function listPackageScripts(file: string, manifest: Record<string, unknown>): EntryPoint[] {
  const scripts = manifest['scripts'];
  if (!isRecord(scripts)) return [];
  const dir = path.posix.dirname(file);
  return Object.entries(scripts)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([name, command]) => ({
      id: `package:${dir}:${name}`,
      kind: 'package-script',
      source: file,
      name,
      command,
      invocations: [
        `bun run ${name}`,
        `npm run ${name}`,
        `pnpm ${name}`,
        `pnpm run ${name}`,
        `yarn ${name}`,
        `yarn run ${name}`,
      ],
    }));
}

/** Reads a JSON object from a file, or undefined when the file is unreadable or not an object. */
function parseJsonFile(file: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Returns a value when it is an array, and an empty array otherwise. */
function readArray(value: unknown): unknown[] {
  return isUnknownArray(value) ? value : [];
}

/** Returns the tab-indented recipe lines that start at `start`, without their tab. */
function readRecipe(lines: readonly string[], start: number): string[] {
  const recipe: string[] = [];
  for (const line of lines.slice(start)) {
    if (!line.startsWith('\t')) break;
    recipe.push(line.slice(1));
  }
  return recipe;
}

// endregion | Helpers
