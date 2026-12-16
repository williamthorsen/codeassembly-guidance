import { describe, expect, it } from 'vitest';

import { buildInvocation, resolveTool, type ToolDependencies } from '../tools.ts';

describe('resolveTool', () => {
  it('prefers a path given by --tool over PATH', () => {
    const result = resolveTool(
      'gitleaks',
      { allowFetch: true, toolPaths: new Map([['gitleaks', '/repo/bin/gitleaks']]) },
      onPath(['gitleaks', 'docker']),
    );

    expect(result).toEqual({ route: { kind: 'local', command: '/repo/bin/gitleaks', source: 'flag' } });
  });

  it('takes the scanner from PATH before fetching it', () => {
    const result = resolveTool('hadolint', { allowFetch: true, toolPaths: new Map() }, onPath(['hadolint', 'docker']));

    expect(result).toEqual({ route: { kind: 'local', command: '/bin/hadolint', source: 'path' } });
  });

  it('records the reason and fetches nothing without --allow-fetch', () => {
    const result = resolveTool('osv-scanner', { allowFetch: false, toolPaths: new Map() }, onPath(['docker', 'uvx']));

    expect(result).toEqual({ reason: 'osv-scanner is not installed, and --allow-fetch is not set' });
  });

  it('fetches the pinned image by digest with --allow-fetch', () => {
    const result = resolveTool('osv-scanner', { allowFetch: true, toolPaths: new Map() }, onPath(['docker']));

    expect(result).toMatchObject({
      route: { kind: 'image', reference: expect.stringMatching(/^ghcr\.io\/google\/osv-scanner@sha256:[0-9a-f]{64}$/) },
    });
  });

  it('runs semgrep through its pinned runner with --allow-fetch', () => {
    const result = resolveTool('semgrep', { allowFetch: true, toolPaths: new Map() }, onPath(['uvx']));

    expect(result).toEqual({
      route: { kind: 'runner', command: 'uvx', prefix: ['semgrep==1.189.0'], release: '1.189.0' },
    });
  });

  it('records the reason when the fetch route itself is unavailable', () => {
    expect(resolveTool('gitleaks', { allowFetch: true, toolPaths: new Map() }, onPath([]))).toEqual({
      reason: 'gitleaks is not installed, and docker is not available to run its pinned image',
    });
    expect(resolveTool('semgrep', { allowFetch: true, toolPaths: new Map() }, onPath(['docker']))).toEqual({
      reason: 'semgrep is not installed, and uvx is not available to run it',
    });
  });
});

describe('buildInvocation', () => {
  it('runs an image without a network, with read-only mounts at their host paths', () => {
    const invocation = buildInvocation(
      { kind: 'image', reference: 'hadolint/hadolint@sha256:abc', release: '2.16.1', prefix: ['hadolint'] },
      ['/tree/Dockerfile'],
      { mounts: [{ path: '/tree' }, { path: '/scratch', writable: true }], env: { KEY: 'value' } },
    );

    expect(invocation).toEqual({
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--network',
        'none',
        '--volume',
        '/tree:/tree:ro',
        '--volume',
        '/scratch:/scratch',
        '--env',
        'KEY=value',
        'hadolint/hadolint@sha256:abc',
        'hadolint',
        '/tree/Dockerfile',
      ],
      env: {},
    });
  });

  it('passes the environment to a local executable', () => {
    expect(
      buildInvocation({ kind: 'local', command: '/bin/semgrep', source: 'path' }, ['--version'], { env: { A: '1' } }),
    ).toEqual({ command: '/bin/semgrep', args: ['--version'], env: { A: '1' } });
  });
});

// region | Helpers

/** Builds tool dependencies whose `PATH` contains exactly `commands`, under `/bin`, and that start nothing. */
function onPath(commands: readonly string[]): ToolDependencies {
  return {
    which: (command) => (commands.includes(command) ? `/bin/${command}` : undefined),
    runTool: () => ({ spawnError: 'no tool may run' }),
  };
}

// endregion | Helpers
