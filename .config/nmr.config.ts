import { defineConfig } from '@williamthorsen/nmr/config';

export default defineConfig({
  rootScripts: {
    'check:strict:post': ['lint:shell', 'check:content'],
  },
});
