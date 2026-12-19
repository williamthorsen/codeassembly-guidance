import { defineConfig, globalIgnores } from 'eslint/config';

import baseConfig from '../../eslint.config.ts';

const config = defineConfig([
  ...baseConfig,
  // A scenario's files seed the scratch repository of a replay trial; they are data, not this package's code.
  globalIgnores(['scenarios/**']),
]);

export default config;
