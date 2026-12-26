import { defineConfig, globalIgnores } from 'eslint/config';

import baseConfig, { readBaseRuleOptions } from '../../eslint.config.ts';

const config = defineConfig([
  ...baseConfig,
  globalIgnores([
    // Completely ignore these files: generated esbuild bundles and deployed harness content.
    'content/scripts/**/*.mjs',
    'content/skills/**/*.mjs',
    'content/skills/**/*-example.ts',
    // The official SARIF 2.1.0 schema, kept byte-identical to its published copy.
    'src/assess-security/__tests__/fixtures/sarif-schema-2.1.0.json',
  ]),
  {
    files: ['**/*.ts'],
    rules: {
      // `sarif` exists only as the type package `@types/sarif`, which the rule cannot resolve.
      'n/no-missing-import': ['warn', { allowModules: ['sarif'] }],
      // Every Node release in `engines.node` provides these without a flag; the rule reports them only because Node
      // labels them experimental there.
      'n/no-unsupported-features/node-builtins': [
        'error',
        { ignores: [...readBaseIgnores('n/no-unsupported-features/node-builtins'), 'path.matchesGlob', 'sqlite'] },
      ],
    },
  },
]);

export default config;

// region | Helpers

/** Returns the `ignores` option that the base config sets for `rule`, which a block restating the rule replaces. */
function readBaseIgnores(rule: string): string[] {
  const [options] = readBaseRuleOptions(rule);
  if (typeof options !== 'object' || options === null || !('ignores' in options)) return [];
  const { ignores } = options;
  return Array.isArray(ignores) ? ignores.filter((entry) => typeof entry === 'string') : [];
}

// endregion | Helpers
