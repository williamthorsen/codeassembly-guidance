import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { buildInventory, type InventoryInput } from '../inventory.ts';

describe(buildInventory, () => {
  it('lists the guidance, settings, hooks, and MCP servers', () => {
    const input = makeInput({
      'AGENTS.md': '',
      'docs/CLAUDE.md': '',
      '.claude/settings.json': JSON.stringify({
        hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'scripts/guard.sh' }] }] },
      }),
      '.husky/pre-commit': 'pnpm lint',
      '.mcp.json': JSON.stringify({ mcpServers: { db: { command: 'npx', args: ['db-mcp', '--prod'] } } }),
      'README.md': '',
    });

    const inventory = buildInventory(input);

    expect(inventory.guidance).toStrictEqual(['AGENTS.md', 'docs/CLAUDE.md']);
    expect(inventory.agentSettings).toStrictEqual(['.claude/settings.json']);
    expect(inventory.hooks).toStrictEqual([
      { source: '.claude/settings.json', event: 'PreToolUse', command: 'scripts/guard.sh' },
      { source: '.husky/pre-commit' },
    ]);
    expect(inventory.mcpServers).toStrictEqual([{ source: '.mcp.json', name: 'db', command: 'npx db-mcp --prod' }]);
  });

  it('lists package scripts, Makefile targets, and scripts, each with its invocations', () => {
    const input = makeInput({
      'package.json': JSON.stringify({ scripts: { deploy: 'vercel --prod' } }),
      'apps/web/package.json': JSON.stringify({ scripts: { build: 'next build' } }),
      Makefile: '.PHONY: release\nrelease: build\n\t./scripts/release.sh\n%.o: %.c\n\tcc $<\n',
      'scripts/release.sh': '#!/bin/sh\n',
      'node_modules/pkg/package.json': JSON.stringify({ scripts: { postinstall: 'x' } }),
    });

    const ids = buildInventory(input).entryPoints.map((entry) => entry.id);

    expect(ids).toStrictEqual([
      'package:.:deploy',
      'package:apps/web:build',
      'make:.:release',
      'file:scripts/release.sh',
    ]);
    const release = buildInventory(input).entryPoints.find((entry) => entry.id === 'make:.:release');
    expect(release).toMatchObject({ command: './scripts/release.sh', invocations: ['make release'] });
    const script = buildInventory(input).entryPoints.find((entry) => entry.kind === 'executable');
    expect(script?.invocations).toContain('bash *scripts/release.sh');
    expect(script?.invocations).toContain('./scripts/release.sh');
  });

  it('lists credentials files by path, ignored ones included, and leaves out templates', () => {
    const input = makeInput({ '.env.example': 'A=', 'deploy/key.pem': 'secret' });
    input.ignoredFiles = ['.env', '.env.local', 'node_modules/x/.env'];

    expect(buildInventory(input).credentialsFiles).toStrictEqual(['.env', '.env.local', 'deploy/key.pem']);
  });

  it('reports a production CLI on PATH and its config directory', () => {
    const input = makeInput({});
    const binDir = path.join(input.home, 'bin');
    mkdirSync(binDir);
    writeFileSync(path.join(binDir, 'aws'), '');
    chmodSync(path.join(binDir, 'aws'), 0o755);
    mkdirSync(path.join(input.home, '.aws'));
    input.pathDirs = [binDir];

    const aws = buildInventory(input).productionClis.find((cli) => cli.name === 'aws');

    expect(aws).toStrictEqual({ name: 'aws', onPath: true, configDirs: ['~/.aws'] });
  });

  it('lists an executable git hook and skips the samples', () => {
    const input = makeInput({});
    mkdirSync(input.gitHooksDir, { recursive: true });
    writeFileSync(path.join(input.gitHooksDir, 'pre-push'), '#!/bin/sh\n');
    chmodSync(path.join(input.gitHooksDir, 'pre-push'), 0o755);
    writeFileSync(path.join(input.gitHooksDir, 'pre-commit.sample'), '');

    expect(buildInventory(input).hooks).toStrictEqual([{ source: '.git/hooks/pre-push', event: 'pre-push' }]);
  });

  it('reports a config file that does not parse', () => {
    const input = makeInput({ '.mcp.json': '{ not json' });

    expect(buildInventory(input)).toMatchObject({ mcpServers: [], unreadable: ['.mcp.json'] });
  });
});

// region | Helpers

/** Writes `files` into a scratch clone and returns an inventory input that lists them. */
function makeInput(files: Record<string, string>): InventoryInput {
  const root = makeScratchDir('client-clone-inventory-');
  const cloneDir = path.join(root, 'clone');
  const home = path.join(root, 'home');
  mkdirSync(cloneDir);
  mkdirSync(home);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(cloneDir, file)), { recursive: true });
    writeFileSync(path.join(cloneDir, file), content);
  }
  return {
    cloneDir,
    files: Object.keys(files),
    ignoredFiles: [],
    gitHooksDir: path.join(cloneDir, '.git', 'hooks'),
    home,
    pathDirs: [],
  };
}

// endregion | Helpers
