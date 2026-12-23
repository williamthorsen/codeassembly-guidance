import { defineConfig, globalIgnores } from 'eslint/config';

import baseConfig from '../../eslint.config.ts';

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
    },
  },
]);

export default config;
