import { describe, expect, it } from 'vitest';

import {
  BAND_END_MARKER,
  BAND_START_MARKER,
  type BandData,
  countLegacyDemoElements,
  extractBand,
  insertBand,
  parseBandData,
  renderBand,
} from '../band.ts';

const FULL_DATA: BandData = {
  id: '2.3',
  title: 'Catalog first',
  origin: 'the api-tokens page',
  steps: [{ caption: 'Open the catalog' }, { caption: 'Pick `Starter`' }],
  jumps: [
    { key: 'list', label: 'Token list' },
    { key: 'empty', label: 'Empty state' },
  ],
  options: [
    {
      key: 'theme',
      label: 'Theme',
      choices: [
        { key: 'light', label: 'Light' },
        { key: 'dark', label: 'Dark' },
      ],
      initial: 'dark',
    },
  ],
  lens: 'Starts from the catalog <b>, not a form',
  dataModel: ['A token has a `scope`'],
  api: ['`POST /tokens`'],
};

describe(parseBandData, () => {
  it('accepts data that uses every field', () => {
    expect(parseBandData(FULL_DATA)).toStrictEqual({ ok: true, data: FULL_DATA });
  });

  it('accepts data with only an id and a title', () => {
    expect(parseBandData({ id: '1.1', title: 'Next item' }).ok).toBe(true);
  });

  it.each([
    ['a missing title', { id: '1.1' }, 'title:'],
    ['an id that is not {number}.{version}', { id: '1', title: 'A' }, 'id: must be {number}.{version}'],
    ['an unknown field', { id: '1.1', title: 'A', note: 'x' }, 'the data:'],
    [
      'a repeated jump key',
      {
        id: '1.1',
        title: 'A',
        jumps: [
          { key: 'a', label: 'A' },
          { key: 'a', label: 'B' },
        ],
      },
      'jumps.1.key: repeats the key "a"',
    ],
    [
      'an initial choice that the group does not list',
      {
        id: '1.1',
        title: 'A',
        options: [
          {
            key: 'g',
            label: 'G',
            choices: [
              { key: 'a', label: 'A' },
              { key: 'b', label: 'B' },
            ],
            initial: 'c',
          },
        ],
      },
      'options.0.initial:',
    ],
  ])('rejects %s, naming the field', (_label, value, expected) => {
    const result = parseBandData(value);

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.message).toContain(expected);
  });
});

describe(renderBand, () => {
  it('renders the same block for the same data', () => {
    expect(renderBand(FULL_DATA)).toBe(renderBand(structuredClone(FULL_DATA)));
  });

  it('puts the id, the title, and the origin on the first line', () => {
    expect(renderBand(FULL_DATA)).toContain('<span class="id">2.3 Catalog first, from the api-tokens page</span>');
  });

  it('renders the scene controls in order, disabled until the runtime connects', () => {
    const block = renderBand(FULL_DATA);
    const order = ['data-action="previous"', 'data-action="next"', 'data-action="reset"', 'data-jump="list"'];

    expect(order.map((marker) => block.indexOf(marker))).toStrictEqual(
      order.map((marker) => block.indexOf(marker)).toSorted((a, b) => a - b),
    );
    expect(block).toContain('<button type="button" data-action="previous" disabled>Previous</button>');
  });

  it('marks the initial choice of each option group as pressed', () => {
    const block = renderBand(FULL_DATA);

    expect(block).toContain('data-choice="dark" aria-pressed="true"');
    expect(block).toContain('data-choice="light" aria-pressed="false"');
  });

  it('escapes text and renders backtick pairs as code', () => {
    const block = renderBand(FULL_DATA);

    expect(block).toContain('Starts from the catalog &lt;b&gt;, not a form');
    expect(block).toContain('<li>A token has a <code>scope</code></li>');
  });

  it('leaves an unmatched backtick literal', () => {
    expect(renderBand({ id: '1.1', title: 'Use ` alone' })).toContain('1.1 Use ` alone</span>');
  });

  it('omits the notes host, the Notes toggle, and the step picker when the data does not have them', () => {
    // The runtime script names every part, so only the markup outside it is read.
    const block = renderBand({ id: '1.1', title: 'Bare' }).replaceAll(/<script[\s\S]*?<\/script>/g, '');

    expect(block).not.toContain('<demo-band-notes');
    expect(block).not.toContain('data-action="notes"');
    expect(block).not.toContain('<select');
    expect(block).not.toContain('class="count"');
    expect(block).toContain('This prototype does not have a scene');
  });

  it('renders a disabled step picker after Reset, listing the start and every step, with the total after it', () => {
    const block = renderBand(FULL_DATA);

    expect(block).toContain(
      [
        '<span class="picker"><label class="label" for="demo-band-step">Step</label>',
        '<select id="demo-band-step" data-part="step" disabled>',
        '<option value="0" selected>Not started</option>',
        '<option value="1">1. Open the catalog</option>',
        '<option value="2">2. Pick Starter</option>',
        '</select><span class="count">of 2</span></span>',
      ].join(''),
    );
    expect(block.indexOf('data-action="reset"')).toBeLessThan(block.indexOf('data-part="step"'));
  });

  it('escapes a caption in the step picker', () => {
    expect(renderBand({ id: '1.1', title: 'A', steps: [{ caption: 'Open <dialog>' }] })).toContain(
      '<option value="1">1. Open &lt;dialog&gt;</option>',
    );
  });

  it('removes backtick pairs from a picker entry and leaves an unmatched backtick literal', () => {
    expect(renderBand({ id: '1.1', title: 'A', steps: [{ caption: 'Pick `Starter` and use ` alone' }] })).toContain(
      '<option value="1">1. Pick Starter and use ` alone</option>',
    );
  });

  it('renders a disabled, closed More toggle after Reset that controls both parts of the panel', () => {
    const block = renderBand(FULL_DATA);

    expect(block).toContain(
      '<button type="button" class="more-toggle" data-action="more" aria-expanded="false" aria-controls="demo-band-more-scene demo-band-more" disabled>More</button>',
    );
    expect(block.indexOf('data-action="reset"')).toBeLessThan(block.indexOf('data-action="more"'));
  });

  it("puts the step picker in the Scene group's part of the panel, after More", () => {
    const block = renderBand(FULL_DATA);

    expect(block).toMatch(
      /<div class="group scene" role="group" aria-label="Scene">.*data-action="more".*<div class="more" id="demo-band-more-scene" data-part="more"><span class="picker">.*<\/select><span class="count">of 2<\/span><\/span><\/div><\/div>/,
    );
  });

  it("puts the jumps, the option groups, and Notes in the row's part of the panel, in that order", () => {
    const block = renderBand(FULL_DATA);
    const panel = /<div class="more" id="demo-band-more" data-part="more">([\s\S]*?)<\/div><p class="status">/.exec(
      block,
    )?.[1];
    const order = ['data-jump="list"', 'data-option="theme"', 'data-action="notes"'];
    const positions = order.map((marker) => panel?.indexOf(marker) ?? -1);

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toStrictEqual(positions.toSorted((a, b) => a - b));
  });

  it('renders Notes as a disclosure control that starts expanded', () => {
    const block = renderBand(FULL_DATA);

    expect(block).toContain(
      '<button type="button" class="end disclosure" data-action="notes" aria-expanded="true" disabled>Notes</button>',
    );
  });

  it("controls only the Scene group's part of the panel when the data has only steps", () => {
    const block = renderBand({ id: '1.1', title: 'Steps', steps: [{ caption: 'Open' }] });

    expect(block).toContain('aria-controls="demo-band-more-scene" disabled>More</button>');
    expect(block).not.toContain('id="demo-band-more"');
  });

  it('omits the More toggle and the panel when the data does not have anything to put in it', () => {
    // The runtime script names every part, so only the markup outside it is read.
    const block = renderBand({ id: '1.1', title: 'Bare' }).replaceAll(/<script[\s\S]*?<\/script>/g, '');

    expect(block).not.toContain('data-action="more"');
    expect(block).not.toContain('class="more"');
  });

  it('renders the caption after every control', () => {
    const block = renderBand(FULL_DATA);

    expect(block.indexOf('data-part="caption"')).toBeGreaterThan(block.indexOf('data-action="notes"'));
  });

  it('escapes `<` in the embedded data so that the data cannot end its script element', () => {
    const block = renderBand({ id: '1.1', title: '</script><b>' });

    expect(block).toContain(String.raw`"title":"\u003c/script>\u003cb>"`);
    expect(block).not.toContain('</script><b>');
  });

  it('puts every visible part inside a data-demo host', () => {
    const outside = renderBand(FULL_DATA)
      .replaceAll(/<(demo-band-\w+) data-demo [^>]*>[\s\S]*?<\/template><\/\1>/g, '')
      .replaceAll(/<script[\s\S]*?<\/script>/g, '')
      .replaceAll(/<!--[\s\S]*?-->/g, '');

    expect(outside.trim()).toBe('');
  });
});

describe(insertBand, () => {
  const block = renderBand({ id: '1.1', title: 'A' });

  it('inserts the block right after the body open tag', () => {
    expect(insertBand('<html><body class="x"><main></main></body></html>', block)).toBe(
      `<html><body class="x">\n${block}<main></main></body></html>`,
    );
  });

  it('replaces an existing block', () => {
    const page = insertBand('<body><main></main></body>', renderBand({ id: '1.1', title: 'Old' }));
    const replaced = page === null ? null : insertBand(page, block);

    expect(replaced).toBe(`<body>\n${block}<main></main></body>`);
  });

  it('reports a page without a body tag', () => {
    expect(insertBand('<main></main>', block)).toBeNull();
  });
});

describe(extractBand, () => {
  it('returns the block and its data', () => {
    const block = renderBand(FULL_DATA);

    expect(extractBand(`<body>${block}</body>`)).toStrictEqual({ block, data: FULL_DATA });
  });

  it('reports a page without a block', () => {
    expect(extractBand('<body></body>')).toBe('missing');
  });

  it('reports a block whose data is not JSON', () => {
    expect(
      extractBand(
        `${BAND_START_MARKER}<script type="application/json" id="demo-band-data">{</script>${BAND_END_MARKER}`,
      ),
    ).toBe('unreadable');
  });
});

describe(countLegacyDemoElements, () => {
  it('does not count the hosts of a band whose embedded data is not JSON', () => {
    const page = `<body>${renderBand(FULL_DATA).replace(/(id="demo-band-data">)[^<]*/, '$1{')}</body>`;

    expect(countLegacyDemoElements(page)).toBe(0);
  });

  it('counts data-demo elements outside the block, ignoring scripts and comments', () => {
    const page = [
      '<body>',
      renderBand(FULL_DATA),
      '<aside data-demo class="old">',
      '<div class="x" data-demo>',
      '<!-- <p data-demo> -->',
      "<script>document.querySelector('<i data-demo>');</script>",
      '<p data-demonstration>',
      '</body>',
    ].join('\n');

    expect(countLegacyDemoElements(page)).toBe(2);
  });
});
