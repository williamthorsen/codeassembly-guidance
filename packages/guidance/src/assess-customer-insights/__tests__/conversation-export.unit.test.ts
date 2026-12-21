import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isRecord } from '../../lib/type-guards.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { listExportFiles, readExportFile } from '../conversation-export.ts';
import { buildConversation, writeExport } from '../test-utils/intercom-fixture.ts';

describe(listExportFiles, () => {
  it('lists the JSON and JSON Lines files in every folder but attachments, and ignores other files', () => {
    const dir = makeScratchDir('intercom-export-');
    writeExport(dir, {
      '2026-03/batch.jsonl': [buildConversation()],
      'one.json': buildConversation(),
      'attachments/1001/file.json': {},
      'ids.txt': '1001\n',
    });

    expect(listExportFiles(dir).map((file) => path.relative(dir, file))).toEqual(['2026-03/batch.jsonl', 'one.json']);
  });
});

describe(readExportFile, () => {
  it('reads a one-object file, an array file, and a JSON Lines file', () => {
    const dir = makeScratchDir('intercom-export-');
    writeExport(dir, {
      'one.json': buildConversation({ id: '1' }),
      'array.json': [buildConversation({ id: '2' }), buildConversation({ id: '3' })],
      'lines.jsonl': [buildConversation({ id: '4' }), buildConversation({ id: '5' })],
    });

    const ids = ['one.json', 'array.json', 'lines.jsonl'].map((name) =>
      readExportFile(path.join(dir, name)).map((value) => (isRecord(value) ? value['id'] : undefined)),
    );

    expect(ids).toEqual([['1'], ['2', '3'], ['4', '5']]);
  });

  it('refuses a file that does not parse, naming the file and not its content', () => {
    const dir = makeScratchDir('intercom-export-');
    const file = path.join(dir, 'broken.json');
    writeFileSync(file, '{"body": "secret text"');

    expect(() => readExportFile(file)).toThrow(expect.objectContaining({ code: 'export-unreadable' }));
    expect(() => readExportFile(file)).not.toThrow(/secret/);
  });
});
