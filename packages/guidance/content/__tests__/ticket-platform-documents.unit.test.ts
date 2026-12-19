import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CONTENT_ROOT } from '../test-utils/content-root.ts';
import { readContentFile } from '../test-utils/read-content-file.ts';

// Ticket source resolution states what holds on every platform, and each platform's fetch, blocker read, and write are
// in a document of its own, so that a skill reads one platform's instructions and a platform is added as a document.

const DATA_DIR = 'skills/_data';

const CORE = `${DATA_DIR}/ticket-source-resolution.md`;

/** The file-name pattern that makes a `_data/` document a platform document. */
const PLATFORM_DOCUMENT = /^ticket-platform-[a-z]+\.md$/;

/** The headings of the interface's parts, in the order in which every platform document states them. */
const PART_HEADINGS: ReadonlyArray<string> = ['## Fetch', '## Open blockers', '## Write'];

/** Text that only a platform's command, tool call, or rule contains. */
const PLATFORM_TEXT: ReadonlyArray<string> = [
  'gh issue',
  'acli',
  'manage-jira-ticket',
  'check-public-references',
  'get_issue',
  'list_comments',
  'issuelinks',
  'integrations.linear',
  'update-jira-ticket',
];

describe('ticket platform documents', () => {
  it('keeps platform commands, tool calls, and rules out of the core document', async () => {
    const content = await readContentFile(CORE);
    const found = PLATFORM_TEXT.filter((text) => content.includes(text));

    const message = `Platform text belongs in the platform's document; the core contains:\n  ${found.join('\n  ')}`;
    expect(found, message).toEqual([]);
  });

  it('links every platform document from the core, and only documents that exist', async () => {
    const section = extractSection(await readContentFile(CORE), '## Platform documents');
    const linked = section
      .matchAll(/\]\((?:[^)#]*\/)?(ticket-platform-[a-z]+\.md)\)/g)
      .map(([, fileName = '']) => fileName)
      .toArray();

    expect(linked.toSorted()).toEqual(await listPlatformDocuments());
  });

  it('states the three parts of the interface in the core', async () => {
    const section = extractSection(await readContentFile(CORE), '## Platform documents');

    for (const heading of PART_HEADINGS) {
      expect(section).toContain(`\`${heading}\``);
    }
  });

  it('states each part once and in order in every platform document', async () => {
    const offenders: string[] = [];
    const fileNames = await listPlatformDocuments();
    for (const fileName of fileNames) {
      const lines = (await readContentFile(`${DATA_DIR}/${fileName}`)).split('\n');
      const found = lines.filter((line) => PART_HEADINGS.includes(line));
      if (found.join('|') !== PART_HEADINGS.join('|')) {
        offenders.push(`${fileName}: ${found.join(', ') || '(none)'}`);
      }
    }

    const message = `Each platform document states ${PART_HEADINGS.join(', ')}; these do not:\n  ${offenders.join('\n  ')}`;
    expect(offenders, message).toEqual([]);
  });
});

// region | Helpers

/** Returns the text from `heading` up to the next heading of the same level, or fails when the heading is absent. */
function extractSection(content: string, heading: string): string {
  const lines = content.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) {
    throw new Error(`The document does not contain the heading "${heading}"`);
  }
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start, length === -1 ? undefined : start + 1 + length).join('\n');
}

/** Lists the file names of the platform documents, sorted. */
async function listPlatformDocuments(): Promise<ReadonlyArray<string>> {
  const entries = await readdir(path.join(CONTENT_ROOT, DATA_DIR));
  return entries.filter((entry) => PLATFORM_DOCUMENT.test(entry)).toSorted();
}

// endregion | Helpers
