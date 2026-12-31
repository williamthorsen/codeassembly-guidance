import { describe, expect, it } from 'vitest';

import { convertMarkdownToAdf, flattenTaskLists } from '../convert-body.ts';

describe(convertMarkdownToAdf, () => {
  it('converts a GFM task list to taskList and taskItem nodes', () => {
    const adf = convertMarkdownToAdf('- [ ] open\n- [x] done\n');

    expect(adf.content).toEqual([
      {
        type: 'taskList',
        attrs: { localId: expect.any(String) },
        content: [
          {
            type: 'taskItem',
            attrs: { localId: expect.any(String), state: 'TODO' },
            content: [{ type: 'text', text: 'open' }],
          },
          {
            type: 'taskItem',
            attrs: { localId: expect.any(String), state: 'DONE' },
            content: [{ type: 'text', text: 'done' }],
          },
        ],
      },
    ]);
  });

  it('converts headings and inline code to ADF nodes rather than escaped text', () => {
    const adf = convertMarkdownToAdf('## Problem\n\nRun `twg`.\n');

    expect(adf).toMatchObject({
      type: 'doc',
      version: 1,
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Problem' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Run ' },
            { type: 'text', text: 'twg', marks: [{ type: 'code' }] },
            { type: 'text', text: '.' },
          ],
        },
      ],
    });
  });
});

describe(flattenTaskLists, () => {
  it('removes the task marker after each list marker, keeping the bullet and its indentation', () => {
    const markdown = '- [ ] open\n- [x] done\n  * [X] nested\n+ [ ] plus\n1. [ ] first\n2) [x] second\n';

    expect(flattenTaskLists(markdown)).toBe('- open\n- done\n  * nested\n+ plus\n1. first\n2) second\n');
  });

  it('leaves lines inside backtick and tilde fences alone', () => {
    const markdown = '```md\n- [ ] kept\n```\n  ~~~~\n- [x] kept\n  ~~~~\n- [ ] flattened\n';

    expect(flattenTaskLists(markdown)).toBe('```md\n- [ ] kept\n```\n  ~~~~\n- [x] kept\n  ~~~~\n- flattened\n');
  });

  it('leaves lines inside a fence nested in a list item alone', () => {
    const markdown = '- [ ] item\n  - [x] nested\n      ```\n      - [ ] kept\n      ```\n- [ ] flattened\n';

    expect(flattenTaskLists(markdown)).toBe(
      '- item\n  - nested\n      ```\n      - [ ] kept\n      ```\n- flattened\n',
    );
  });

  it('does not close a fence on a shorter or different fence', () => {
    const markdown = '````\n```\n~~~\n- [ ] kept\n````\n- [ ] flattened\n';

    expect(flattenTaskLists(markdown)).toBe('````\n```\n~~~\n- [ ] kept\n````\n- flattened\n');
  });

  it('leaves brackets that are not a task marker alone', () => {
    expect(flattenTaskLists('- [link](https://example.com)\n[ ] not a list\n')).toBe(
      '- [link](https://example.com)\n[ ] not a list\n',
    );
  });
});
