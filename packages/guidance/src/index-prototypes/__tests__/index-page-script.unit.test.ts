import { Script } from 'node:vm';

import { type Element, HTMLElement, Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { isRecord } from '../../lib/type-guards.ts';
import { INDEX_PAGE_SCRIPT } from '../index-page-script.ts';
import { type IndexCard, renderIndexPage } from '../render-index.ts';
import type { ManifestEntry, Verdict } from '../types.ts';
import { HTTP_VERDICT_STORE } from '../verdict-store-connectors.ts';

type VerdictData = Record<string, unknown>;

const SLUGS = ['a', 'b', 'c'] as const;

const openWindows: Window[] = [];

afterEach(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe('index page script', () => {
  it('renders verdicts in winner, rank, registration order with rejected last, ignoring stale slugs', async () => {
    const page = await openPage({
      verdicts: {
        a: { rejected: false, rank: 2, winner: false, updatedAt: '2026-10-03T02:00:00Z' },
        b: { rejected: false, rank: null, winner: true, updatedAt: '2026-10-03T02:00:00Z' },
        c: { rejected: true, rank: null, winner: false, updatedAt: '2026-10-03T02:00:00Z' },
        gone: { rejected: false, rank: 1, winner: true, updatedAt: '2026-10-03T03:00:00Z' },
      },
    });

    expect(page.order()).toEqual(['b', 'a', 'c']);
    expect(page.badges('b')).toEqual(['Winner']);
    expect(page.badges('a')).toEqual(['Rank 2']);
    expect(page.badges('c')).toEqual(['Rejected']);
    expect(page.text('#summary')).toBe('3 prototypes · winner: 2.1 Prototype b · 1 ranked · 1 rejected');
  });

  it('treats the later of two winner claims as the winner', async () => {
    const page = await openPage({
      verdicts: {
        a: { winner: true, updatedAt: '2026-10-03T02:00:00Z' },
        c: { winner: true, updatedAt: '2026-10-03T02:00:01Z' },
      },
    });

    expect(page.order()[0]).toBe('c');
    expect(page.badges('a')).toEqual([]);
  });

  it('shows controls and the shortcut hint to a viewer whose write access is unknown', async () => {
    const page = await openPage({ canWrite: null });

    expect(page.controlsHidden()).toEqual([false, false, false]);
    expect(page.element('#shortcuts').hidden).toBe(false);
  });

  it('hides controls from a viewer who cannot write', async () => {
    const page = await openPage({ canWrite: false });

    expect(page.controlsHidden()).toEqual([true, true, true]);
    expect(page.element('#shortcuts').hidden).toBe(true);
    expect(page.text('#status')).toMatch(/not change them/);
  });

  it('renders the page without controls when db is unavailable', async () => {
    const page = await openPage({ db: false });

    expect(page.controlsHidden()).toEqual([true, true, true]);
    expect(page.text('#status')).toMatch(/not available in this view/);
    expect(page.text('#summary')).toBe('3 prototypes');
  });

  it('rejecting a prototype clears its rank and winner flag', async () => {
    const page = await openPage({ verdicts: { a: { rank: 1, winner: true, updatedAt: '2026-10-03T02:00:00Z' } } });

    page.click('a', 'reject');
    await settle();

    expect(page.store.writes).toEqual([
      { slug: 'a', data: expect.objectContaining({ rejected: true, rank: null, winner: false }) },
    ]);
    expect(page.order()).toEqual(['b', 'c', 'a']);
  });

  it('marks a new winner before clearing the previous one', async () => {
    const page = await openPage({ verdicts: { a: { winner: true, updatedAt: '2026-10-03T02:00:00Z' } } });

    page.click('b', 'winner');
    await settle();

    expect(page.store.writes.map(({ slug, data }) => [slug, data['winner']])).toEqual([
      ['b', true],
      ['a', false],
    ]);
    expect(page.badges('b')).toEqual(['Winner']);
  });

  it('writes the rank chosen in the select', async () => {
    const page = await openPage({});

    page.selectRank('c', '2');
    await settle();

    expect(page.store.writes).toEqual([{ slug: 'c', data: expect.objectContaining({ rank: 2, rejected: false }) }]);
  });

  it('disables the controls with a message after a refused write', async () => {
    const page = await openPage({ canWrite: null, refuseWrites: true });

    page.click('a', 'reject');
    await settle();

    expect(page.text('#status')).toMatch(/cannot change verdicts/);
    expect(page.element('[data-slug="a"] [data-action="reject"]').hasAttribute('disabled')).toBe(true);
  });

  it('hides rejected prototypes when the toggle is cleared', async () => {
    const page = await openPage({ verdicts: { c: { rejected: true, updatedAt: '2026-10-03T02:00:00Z' } } });
    const toggle = page.element('#show-rejected');

    toggle.click();

    expect(page.element('[data-slug="c"]').hidden).toBe(true);
  });

  it('moves focus to the next card when a rejection hides the focused card', async () => {
    const page = await openPage({});
    page.element('#show-rejected').click();

    page.focus('a');
    page.press('x');
    await settle();

    expect(page.element('[data-slug="a"]').hidden).toBe(true);
    expect(page.focusedSlug()).toBe('b');
  });

  it('moves focus to the previous card when the hidden card was last', async () => {
    const page = await openPage({});
    page.element('#show-rejected').click();

    page.focus('c');
    page.press('x');
    await settle();

    expect(page.focusedSlug()).toBe('b');
  });

  it('moves between cards with the arrow keys, by one card across and one row down', async () => {
    const page = await openPage({});
    page.layOutRows([['a', 'b'], ['c']]);

    page.focus('a');
    page.press('ArrowRight');
    expect(page.focusedSlug()).toBe('b');
    page.press('ArrowRight');
    expect(page.focusedSlug()).toBe('c');
    page.press('ArrowUp');
    expect(page.focusedSlug()).toBe('a');
    page.press('ArrowLeft');
    expect(page.focusedSlug()).toBe('a');
    page.press('ArrowDown');
    expect(page.focusedSlug()).toBe('c');
  });

  it('leaves arrow keys alone unless a card itself has focus', async () => {
    const page = await openPage({});

    expect(page.press('ArrowDown')).toBe(true);
    expect(page.focusedSlug()).toBeUndefined();
    page.element('[data-slug="a"] [data-action="reject"]').focus();
    expect(page.press('ArrowRight')).toBe(true);
    expect(page.element('[data-slug="a"] [data-action="reject"]')).toBe(page.activeElement());
  });

  it('binds x, w, and digits on a focused card to verdicts', async () => {
    const page = await openPage({});

    page.focus('a');
    page.press('x');
    await settle();
    page.focus('b');
    page.press('3');
    await settle();
    page.press('w');
    await settle();

    expect(page.store.writes.map(({ slug, data }) => [slug, data['rejected'], data['rank'], data['winner']])).toEqual([
      ['a', true, null, false],
      ['b', false, 3, false],
      ['b', false, 3, true],
    ]);
  });

  it('ignores shortcut keys typed into the rank select', async () => {
    const page = await openPage({});

    page.element('[data-slug="a"] select').focus();
    page.press('x');
    await settle();

    expect(page.store.writes).toEqual([]);
  });

  describe('with the static verdict store', () => {
    it('shows the embedded verdicts read-only, without controls or the shortcut hint', async () => {
      const page = await openPage({
        staticVerdicts: {
          b: { rejected: false, rank: null, winner: true, updatedAt: '2026-10-03T02:00:00Z' },
          c: { rejected: true, rank: null, winner: false, updatedAt: '2026-10-03T02:00:00Z' },
        },
      });

      expect(page.order()).toEqual(['b', 'a', 'c']);
      expect(page.badges('b')).toEqual(['Winner']);
      expect(page.badges('c')).toEqual(['Rejected']);
      expect(page.text('#summary')).toBe('3 prototypes · winner: 2.1 Prototype b · 0 ranked · 1 rejected');
      expect(page.controlsHidden()).toEqual([true, true, true]);
      expect(page.element('#shortcuts').hidden).toBe(true);
      expect(page.element('#rejected-toggle').hidden).toBe(false);
      expect(page.text('#status')).toBe(
        'Verdicts are read-only on this page. Give them to the session that published it.',
      );
    });

    it('states that the page is read-only when the set has no verdicts', async () => {
      const page = await openPage({ staticVerdicts: {} });

      expect(page.badges('a')).toEqual([]);
      expect(page.text('#status')).toMatch(/read-only/);
    });

    it('ignores shortcut keys on a focused card', async () => {
      const page = await openPage({ staticVerdicts: {} });

      page.focus('a');
      page.press('x');
      await settle();

      expect(page.badges('a')).toEqual([]);
    });

    it('reports verdicts that cannot be loaded when the data element is missing', async () => {
      const page = await openPage({ staticVerdicts: {}, dropVerdictsData: true });

      expect(page.text('#status')).toMatch(/could not be loaded/);
      expect(page.controlsHidden()).toEqual([true, true, true]);
    });
  });

  describe('with the HTTP verdict store', () => {
    it('loads the served verdicts and shows controls', async () => {
      const page = await openPage({
        http: {},
        verdicts: { b: { rejected: false, rank: null, winner: true, updatedAt: '2026-10-03T02:00:00Z' } },
      });

      expect(page.order()[0]).toBe('b');
      expect(page.controlsHidden()).toEqual([false, false, false]);
      expect(page.element('#shortcuts').hidden).toBe(false);
      expect(page.server.requests).toEqual([{ method: 'GET', url: 'verdicts' }]);
    });

    it('posts one verdict per action as JSON and renders the merged response', async () => {
      const page = await openPage({ http: {} });

      page.click('a', 'reject');
      await settle();

      const post = page.server.requests.at(-1);
      expect(post).toEqual({
        method: 'POST',
        url: 'verdicts',
        contentType: 'application/json',
        body: { a: expect.objectContaining({ rejected: true, rank: null, winner: false }) },
      });
      expect(page.badges('a')).toEqual(['Rejected']);
    });

    it('turns read-only when the server refuses a write', async () => {
      const page = await openPage({ http: { postStatus: 403 } });

      page.click('a', 'reject');
      await settle();

      expect(page.text('#status')).toMatch(/read-only/);
      expect(page.element('[data-slug="a"] [data-action="reject"]').hasAttribute('disabled')).toBe(true);
    });

    it('reports a failed write without changing the verdicts', async () => {
      const page = await openPage({ http: { postStatus: 500 } });

      page.click('a', 'reject');
      await settle();

      expect(page.text('#status')).toMatch(/not saved/);
      expect(page.badges('a')).toEqual([]);
    });

    it('hides controls when the verdicts cannot be loaded', async () => {
      const page = await openPage({ http: { getStatus: 500 } });

      expect(page.controlsHidden()).toEqual([true, true, true]);
      expect(page.text('#status')).toMatch(/could not be loaded/);
    });

    it('re-reads the verdicts when the page becomes visible again', async () => {
      const page = await openPage({ http: {} });
      page.server.verdicts.set('c', { rejected: true, rank: null, winner: false, updatedAt: '2026-10-03T02:00:00Z' });

      page.document.dispatchEvent(new page.window.Event('visibilitychange'));
      await settle();

      expect(page.badges('c')).toEqual(['Rejected']);
    });
  });
});

// region | Helpers

/** Narrows an element to an `HTMLElement`, failing the test on any other element. */
function assertIsHTMLElement(element: Element): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new TypeError(`expected an HTMLElement, got ${element.tagName}`);
  }
  return element;
}

/** Builds one card per test slug, each without a screenshot. */
function buildCards(): IndexCard[] {
  return SLUGS.map((slug, index) => ({ entry: buildEntry(slug, index), shot: null }));
}

/** Builds a manifest entry registered `minute` minutes past the hour. */
function buildEntry(slug: string, minute: number): ManifestEntry {
  return {
    slug,
    number: minute + 1,
    version: 1,
    registeredAt: `2026-10-03T01:${String(minute).padStart(2, '0')}:00.000Z`,
    title: `Prototype ${slug}`,
    url: `https://claude.ai/artifact/${slug}`,
    source: null,
    lens: null,
    inputs: [],
    description: null,
    notes: [],
    shot: null,
  };
}

/** Builds an in-memory `verdicts` collection that delivers a snapshot after every write, as the platform does. */
function createStore(initial: Record<string, VerdictData>, refuseWrites: boolean) {
  const docs = new Map(Object.entries(initial));
  const listeners = new Set<(snapshot: unknown) => void>();
  const writes: { slug: string; data: VerdictData }[] = [];
  const emit = (): void => {
    const snapshot = { docs: [...docs].map(([id, data]) => ({ id, exists: true, data: () => data })) };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };
  const db = {
    collection: (name: string) => {
      if (name !== 'verdicts') {
        throw new Error(`unexpected collection ${name}`);
      }
      return {
        onSnapshot: (next: (snapshot: unknown) => void) => {
          listeners.add(next);
          setTimeout(emit, 0);
          return () => listeners.delete(next);
        },
        doc: (slug: string) => ({
          set: async (data: VerdictData) => {
            await Promise.resolve();
            if (refuseWrites) {
              throw Object.assign(new Error('refused'), { code: 'invalid_argument' });
            }
            writes.push({ slug, data });
            docs.set(slug, data);
            emit();
          },
        }),
      };
    },
  };
  return { db, writes };
}

/** Returns the element as an `HTMLElement`, or `undefined` when it is absent. */
function findHTMLElement(element: Element | null): HTMLElement | undefined {
  return element === null ? undefined : assertIsHTMLElement(element);
}

/**
 * Builds a fake `fetch` for the serving helper's `verdicts` endpoint: `GET` returns the stored verdicts, and `POST`
 * merges the body into them, each answering with `status` when that is not 200.
 */
function createServer(initial: Record<string, VerdictData>, options: { getStatus?: number; postStatus?: number }) {
  const verdicts = new Map(Object.entries(initial));
  const requests: { method: string; url: string; contentType?: string | undefined; body?: unknown }[] = [];
  const respond = (status: number, value: unknown) => ({
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(value),
  });
  const fetch = async (
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) => {
    await Promise.resolve();
    const method = init.method ?? 'GET';
    if (method === 'GET') {
      requests.push({ method, url });
      return respond(options.getStatus ?? 200, Object.fromEntries(verdicts));
    }
    const body: unknown = JSON.parse(init.body ?? '{}');
    requests.push({ method, url, contentType: init.headers?.['Content-Type'], body });
    const status = options.postStatus ?? 200;
    if (status === 200 && isRecord(body)) {
      const posted = Object.entries(body).filter((pair): pair is [string, VerdictData] => isRecord(pair[1]));
      for (const [slug, data] of posted) {
        verdicts.set(slug, data);
      }
    }
    return respond(status, Object.fromEntries(verdicts));
  };
  return { fetch, requests, verdicts };
}

/**
 * Renders a three-prototype index into a happy-dom window with a fake `claude.use`, or with a fake serving helper
 * when `http` is given, runs the page script, and settles.
 */
async function openPage(options: {
  verdicts?: Record<string, VerdictData>;
  canWrite?: boolean | null;
  db?: boolean;
  refuseWrites?: boolean;
  http?: { getStatus?: number; postStatus?: number };
  staticVerdicts?: Record<string, Verdict>;
  dropVerdictsData?: boolean;
}) {
  const body =
    options.staticVerdicts === undefined
      ? sliceBody(options.http === undefined ? '<main>' : `<main data-verdict-store="${HTTP_VERDICT_STORE}">`)
      : sliceStaticBody(options.staticVerdicts, options.dropVerdictsData ?? false);
  const window = new Window();
  openWindows.push(window);
  window.document.write(`<!doctype html><html><body>${body}</body></html>`);
  const store = createStore(options.verdicts ?? {}, options.refuseWrites ?? false);
  const server = createServer(options.verdicts ?? {}, options.http ?? {});
  if (options.http !== undefined) {
    Object.assign(window, { fetch: server.fetch });
  }
  const user = { can: () => Promise.resolve(options.canWrite === undefined ? true : options.canWrite) };
  Object.assign(window, {
    claude: {
      use: (name: string) => {
        if (name === 'db') return Promise.resolve(options.db === false ? null : store.db);
        if (name === 'user') return Promise.resolve(user);
        return Promise.resolve(null);
      },
    },
  });
  new Script(INDEX_PAGE_SCRIPT).runInContext(window);
  await settle();

  const element = (selector: string) => {
    const found = window.document.querySelector(selector);
    if (found === null) {
      throw new Error(`the page does not contain any element matching ${selector}`);
    }
    return assertIsHTMLElement(found);
  };
  const cards = () => [...window.document.querySelectorAll('.card')].map(assertIsHTMLElement);
  return {
    store,
    server,
    window,
    document: window.document,
    element,
    text: (selector: string) => element(selector).textContent,
    order: () => cards().map((card) => card.dataset['slug']),
    badges: (slug: string) =>
      [...element(`[data-slug="${slug}"] [data-role="badges"]`).children].map((badge) => badge.textContent),
    controlsHidden: () => cards().map((card) => findHTMLElement(card.querySelector('[data-role="controls"]'))?.hidden),
    click: (slug: string, action: string) => element(`[data-slug="${slug}"] [data-action="${action}"]`).click(),
    selectRank: (slug: string, value: string) => {
      const select = element(`[data-slug="${slug}"] select`);
      Object.assign(select, { value });
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    },
    focus: (slug: string) => element(`[data-slug="${slug}"]`).focus(),
    focusedSlug: () => findHTMLElement(window.document.activeElement.closest('.card'))?.dataset['slug'],
    activeElement: () => window.document.activeElement,
    // happy-dom does not lay out, so each card reports the top edge of the row that it is assigned to.
    layOutRows: (rows: string[][]) => {
      for (const [rowIndex, row] of rows.entries()) {
        for (const slug of row) {
          Object.defineProperty(element(`[data-slug="${slug}"]`), 'offsetTop', { value: rowIndex * 400 });
        }
      }
    },
    // Returns false when the page handled the key and suppressed its default action.
    press: (key: string) => {
      return window.document.activeElement.dispatchEvent(
        new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    },
  };
}

/** Returns an artifact page's markup from `<main>` up to the page script, with `<main>` replaced by `main`. */
function sliceBody(main: string): string {
  const html = renderIndexPage({ title: 'Set', summary: null, cards: buildCards() });
  return html.slice(html.indexOf('<main>'), html.indexOf('<script>')).replace('<main>', () => main);
}

/**
 * Returns a static page's markup from `<main>` up to the page script, with its verdict data element, which the
 * renderer validates, or without it.
 */
function sliceStaticBody(verdicts: Record<string, Verdict>, dropData: boolean): string {
  const html = renderIndexPage({
    title: 'Set',
    summary: null,
    cards: buildCards(),
    mode: 'static',
    verdicts: new Map(Object.entries(verdicts)),
  });
  const body = html.slice(html.indexOf('<main '), html.indexOf('<script>'));
  return dropData ? body.replace(/<script type="application\/json"[^]*?<\/script>/, '') : body;
}

/** Lets pending promise callbacks and zero-delay timers run. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// endregion | Helpers
