import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildWorkTypeListPartial, checkWorkTypeListPartial } from '../src/lib/build-work-type-list-partial.ts';

// Write the work-type-list partial from the change-grammar package, or with `--check` refuse a committed copy that
// differs.
const outputPath = path.resolve(import.meta.dirname, '..', 'content', '_partials', 'work-type-list.md');
const content = buildWorkTypeListPartial();

if (process.argv.includes('--check')) {
  const state = await checkWorkTypeListPartial(outputPath, content);
  if (state !== 'current') {
    console.error(
      `Error: ${outputPath} is ${state}. Regenerate it with \`node packages/guidance/scripts/generate-work-type-list.ts\`.`,
    );
    process.exitCode = 1;
  }
} else {
  writeFileSync(outputPath, content, 'utf8');
}
