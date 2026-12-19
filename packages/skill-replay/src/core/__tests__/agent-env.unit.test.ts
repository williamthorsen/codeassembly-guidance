import { describe, expect, it } from 'vitest';

import { withoutTerminalIntegrations } from '../agent-env.ts';

const SHIM_DIR = '/Users/someone/.cmuxterm/cmux-cli-shims/0F1E2D3C';

describe(withoutTerminalIntegrations, () => {
  it('drops the integration variables and shim directories and keeps everything else in order', () => {
    const env = {
      ANTHROPIC_API_KEY: 'key',
      CMUX_SURFACE_ID: 'surface',
      CMUX_CLAUDE_WRAPPER_SHIM_ROOT: SHIM_DIR,
      HOME: '/Users/someone',
      PATH: [SHIM_DIR, '/opt/homebrew/bin', `${SHIM_DIR}/nested`, '/usr/bin'].join(':'),
    };

    expect(withoutTerminalIntegrations(env)).toEqual({
      ANTHROPIC_API_KEY: 'key',
      HOME: '/Users/someone',
      PATH: '/opt/homebrew/bin:/usr/bin',
    });
  });

  it('keeps a directory whose name only contains the shim segment', () => {
    const env = { PATH: '/opt/my-cmux-cli-shims-backup:/usr/bin' };

    expect(withoutTerminalIntegrations(env)).toEqual(env);
  });

  it('leaves an unset PATH unset', () => {
    expect(withoutTerminalIntegrations({ CMUX_SURFACE_ID: 'surface' })).toEqual({});
  });
});
