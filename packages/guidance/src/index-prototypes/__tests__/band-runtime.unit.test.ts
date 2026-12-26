import { Script } from 'node:vm';

import { HTMLButtonElement, HTMLElement, HTMLIFrameElement, HTMLSelectElement, Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { BAND_EXAMPLE_DATA, type BandData, renderBand } from '../band.ts';
import { BAND_RUNTIME_SCRIPT } from '../band-runtime.ts';

const DATA: BandData = {
  id: '1.1',
  title: 'Next item',
  steps: [{ caption: 'First' }, { caption: 'Second' }, { caption: 'Third' }],
  jumps: [{ key: 'list', label: 'List' }],
  options: [
    {
      key: 'theme',
      label: 'Theme',
      choices: [
        { key: 'light', label: 'Light' },
        { key: 'dark', label: 'Dark' },
      ],
      initial: 'light',
    },
  ],
  lens: 'A lens',
};

const HOST_SELECTORS = {
  controls: 'demo-band-controls',
  notes: 'demo-band-notes',
} as const;

const PAGE_URL = 'https://prototype.test/page.html';

const openWindows: Window[] = [];

afterEach(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe('demo band runtime', () => {
  it('applies the initial choice of each option group on connect', () => {
    const page = openPage();

    expect(page.calls).toStrictEqual(['option theme light']);
  });

  it('replays every step from reset on Next, animating only the last', () => {
    const page = openPage();
    page.click('[data-action="next"]');
    page.click('[data-action="next"]');
    page.calls.length = 0;

    page.click('[data-action="next"]');

    expect(page.calls).toStrictEqual(['reset', 'step 0 instant', 'step 1 instant', 'step 2 animated']);
    expect(page.picker().value).toBe('3');
    expect(page.text('[data-part="caption"]')).toBe('Third');
  });

  it('replays the steps before the previous one without animation on Previous', () => {
    const page = openPage();
    for (let index = 0; index < 3; index += 1) {
      page.click('[data-action="next"]');
    }
    page.calls.length = 0;

    page.click('[data-action="previous"]');

    expect(page.calls).toStrictEqual(['reset', 'step 0 instant', 'step 1 instant']);
    expect(page.text('[data-part="caption"]')).toBe('Second');
    expect(page.picker().value).toBe('2');
  });

  it('replays every step from reset when a later step is chosen, animating only the last', () => {
    const page = openPage();
    page.calls.length = 0;

    page.choose('3');

    expect(page.calls).toStrictEqual(['reset', 'step 0 instant', 'step 1 instant', 'step 2 animated']);
    expect(page.text('[data-part="caption"]')).toBe('Third');
    expect(page.button('[data-action="next"]').disabled).toBe(true);
  });

  it('renders backtick pairs in a caption as code', () => {
    const page = openPage({ data: { ...DATA, steps: [{ caption: 'Pick `Starter` and use ` alone' }] } });

    page.click('[data-action="next"]');

    expect(page.html('[data-part="caption"]')).toBe('Pick <code>Starter</code> and use ` alone');
  });

  it('replays the steps without animation when an earlier step is chosen', () => {
    const page = openPage();
    page.choose('3');
    page.calls.length = 0;

    page.choose('1');

    expect(page.calls).toStrictEqual(['reset', 'step 0 instant']);
    expect(page.text('[data-part="caption"]')).toBe('First');
    expect(page.picker().value).toBe('1');
  });

  it('disables Previous before the first step and Next at the last', () => {
    const page = openPage();

    expect(page.button('[data-action="previous"]').disabled).toBe(true);
    expect(page.button('[data-action="next"]').disabled).toBe(false);
    for (let index = 0; index < 3; index += 1) {
      page.click('[data-action="next"]');
    }
    expect(page.button('[data-action="previous"]').disabled).toBe(false);
    expect(page.button('[data-action="next"]').disabled).toBe(true);
  });

  it('returns to the start on Reset without changing the options', () => {
    const page = openPage();
    page.click('[data-choice="dark"]');
    page.click('[data-action="next"]');
    page.calls.length = 0;

    page.click('[data-action="reset"]');

    expect(page.calls).toStrictEqual(['reset']);
    expect(page.text('[data-part="caption"]')).toBe('Scene not started');
    expect(page.picker().value).toBe('0');
    expect(page.button('[data-choice="dark"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('calls the jump hook and returns the scene to the start without a reset', () => {
    const page = openPage();
    page.click('[data-action="next"]');
    page.calls.length = 0;

    page.click('[data-jump="list"]');

    expect(page.calls).toStrictEqual(['jump list']);
    expect(page.picker().value).toBe('0');
  });

  it('moves the pressed state to the chosen option', () => {
    const page = openPage();
    page.calls.length = 0;

    page.click('[data-choice="dark"]');

    expect(page.calls).toStrictEqual(['option theme dark']);
    expect(page.button('[data-choice="light"]').getAttribute('aria-pressed')).toBe('false');
    expect(page.button('[data-choice="dark"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('collapses and expands the notes with the Notes toggle', () => {
    const page = openPage();

    page.click('[data-action="notes"]');

    expect(page.button('[data-action="notes"]').getAttribute('aria-expanded')).toBe('false');
    expect(page.notesHost().style.display).toBe('none');
    page.click('[data-action="notes"]');
    expect(page.notesHost().style.display).toBe('block');
  });

  it('names the notes host as the region that the Notes toggle controls', () => {
    const page = openPage();

    const controlled = readControlledElements(page.button('[data-action="notes"]'));

    expect(controlled).toHaveLength(1);
    expect(controlled[0]).toBe(page.notesHost());
  });

  it('starts with the notes open at a wide viewport', () => {
    const page = openPage();

    expect(page.button('[data-action="notes"]').getAttribute('aria-expanded')).toBe('true');
    expect(page.notesHost().style.display).toBe('block');
  });

  it('starts with the notes closed at a narrow viewport', () => {
    const page = openPage({ width: 390 });

    expect(page.button('[data-action="notes"]').getAttribute('aria-expanded')).toBe('false');
    expect(page.notesHost().style.display).toBe('none');
  });

  it('enables More and opens and closes both parts of its panel', () => {
    const page = openPage({ hooks: [] });
    const more = page.button('[data-action="more"]');

    expect(more.disabled).toBe(false);
    page.click('[data-action="more"]');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(page.panelParts().map((part) => part.hasAttribute('data-open'))).toStrictEqual([true, true]);
    page.click('[data-action="more"]');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(page.panelParts().map((part) => part.hasAttribute('data-open'))).toStrictEqual([false, false]);
  });

  it('leaves the controls of a missing hook disabled and names the hook', () => {
    const page = openPage({ hooks: ['reset', 'step'] });

    expect(page.button('[data-jump="list"]').disabled).toBe(true);
    expect(page.button('[data-choice="dark"]').disabled).toBe(true);
    expect(page.button('[data-action="next"]').disabled).toBe(false);
    expect(page.picker().disabled).toBe(false);
    expect(page.errors).toStrictEqual([
      'demo band: window.demoHooks does not define jump',
      'demo band: window.demoHooks does not define option',
    ]);
  });

  it('leaves the step picker disabled when the scene hooks are missing', () => {
    const page = openPage({ hooks: ['jump', 'option'] });

    expect(page.picker().disabled).toBe(true);
    expect(page.errors).toStrictEqual(['demo band: window.demoHooks does not define reset, step']);
  });

  it('needs no hooks when the data has only notes', () => {
    const page = openPage({ data: { id: '1.1', title: 'Notes only', lens: 'A lens' }, hooks: [] });

    expect(page.errors).toStrictEqual([]);
    expect(page.button('[data-action="notes"]').disabled).toBe(false);
  });

  it('connects every control of the example data with the full set of hooks', () => {
    const page = openPage({ data: BAND_EXAMPLE_DATA });
    const disabled = page
      .buttons()
      .filter((element) => element.disabled)
      .map((element) => element.textContent);

    expect(page.errors).toStrictEqual([]);
    expect(disabled).toStrictEqual(['Previous']);
    expect(page.picker().disabled).toBe(false);
  });

  it('attaches the shadow roots when the parser did not', () => {
    const page = openPage({ declarative: false });

    expect(page.button('[data-action="next"]').textContent).toBe('Next');
    expect(page.notesHost().shadowRoot?.querySelector('h2')?.textContent).toBe('Lens');
  });

  it('connects once when the script runs twice', () => {
    const page = openPage();
    page.run();
    page.calls.length = 0;

    page.click('[data-action="next"]');

    expect(page.calls).toStrictEqual(['reset', 'step 0 animated']);
  });
});

describe('demo band runtime: framed mode', () => {
  it('hides the band, applies the initial choices, and reports its hooks to the parent', () => {
    const parent = createFakeWindow();
    const page = openPage({ search: '?demo-band=frame', parent, hooks: ['reset', 'step', 'option'] });

    expect(page.controlsHost().style.display).toBe('none');
    expect(page.notesHost().style.display).toBe('none');
    expect(page.calls).toStrictEqual(['option theme light']);
    expect(parent.messages).toStrictEqual([{ source: 'demo-band', type: 'ready', hooks: ['reset', 'step', 'option'] }]);
  });

  it('runs each call that the parent posts on the named hook', () => {
    const parent = createFakeWindow();
    const page = openPage({ search: '?demo-band=frame', parent });
    page.calls.length = 0;

    page.post({ source: 'demo-band', type: 'call', hook: 'step', args: [1, { instant: true }] }, parent);
    page.post({ source: 'demo-band', type: 'call', hook: 'jump', args: ['list'] }, parent);

    expect(page.calls).toStrictEqual(['step 1 instant', 'jump list']);
  });

  it('ignores a call from another window, of another source, or for a hook that the page does not define', () => {
    const parent = createFakeWindow();
    const page = openPage({ search: '?demo-band=frame', parent, hooks: ['reset', 'step'] });

    page.post({ source: 'demo-band', type: 'call', hook: 'reset', args: [] }, createFakeWindow());
    page.post({ source: 'other', type: 'call', hook: 'reset', args: [] }, parent);
    page.post({ source: 'demo-band', type: 'call', hook: 'jump', args: ['list'] }, parent);

    expect(page.calls).toStrictEqual([]);
  });

  it('shows the bare prototype when the page is opened with the marker outside a frame', () => {
    const page = openPage({ search: '?demo-band=frame' });

    expect(page.controlsHost().style.display).toBe('none');
    expect(page.calls).toStrictEqual(['option theme light']);
    expect(page.errors).toStrictEqual([]);
  });
});

describe('demo band runtime: docked mode', () => {
  it('parses the rest of the page as hidden text and shows it in a frame with the marker, beside the band', () => {
    const page = openPage({ width: 1280 });

    expect(page.writes()).toStrictEqual(['<plaintext hidden>']);
    expect(page.frame().getAttribute('src')).toBe(`${PAGE_URL}?demo-band=frame`);
    expect(page.frame().title).toBe('1.1 Next item');
    expect(page.controlsHost().getAttribute('data-layout')).toBe('panel');
    expect(page.notesHost().getAttribute('data-layout')).toBe('panel');
    expect(page.window.document.querySelector('main')).toBeNull();
    expect(page.title()).toBe('Page title');
  });

  it('names the moved notes host as the region that the Notes toggle controls', () => {
    const page = openDocked();

    const controlled = readControlledElements(page.button('[data-action="notes"]'));

    expect(controlled).toHaveLength(1);
    expect(controlled[0]).toBe(page.notesHost());
  });

  it('widens and narrows the panel by 16px steps with the arrow keys, within its limits', () => {
    const page = openPage({ width: 1280 });
    const splitter = page.shellPart('[role="separator"]');

    expect(splitter.getAttribute('aria-valuenow')).toBe('384');
    expect(splitter.getAttribute('aria-valuemin')).toBe('288');
    expect(splitter.getAttribute('aria-valuemax')).toBe('640');
    page.press(splitter, 'ArrowLeft');
    expect(splitter.getAttribute('aria-valuenow')).toBe('400');
    expect(page.shellPart('aside').style.width).toBe('400px');
    for (let index = 0; index < 20; index += 1) {
      page.press(splitter, 'ArrowLeft');
    }
    expect(splitter.getAttribute('aria-valuenow')).toBe('640');
    for (let index = 0; index < 40; index += 1) {
      page.press(splitter, 'ArrowRight');
    }
    expect(splitter.getAttribute('aria-valuenow')).toBe('288');
  });

  it('hides and shows the panel with the Demo band toggle, which keeps its label', () => {
    const page = openPage({ width: 1280 });
    const toggle = page.shellPart('button.collapse');

    toggle.click();

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Demo band');
    expect(page.shellPart('aside').hidden).toBe(true);
    expect(page.shellPart('[role="separator"]').hidden).toBe(true);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(page.shellPart('aside').hidden).toBe(false);
  });

  it('keeps the top band on a touch screen, and when the URL asks for it', () => {
    expect(openPage({ width: 1280, touch: true }).writes()).toStrictEqual([]);
    expect(openPage({ width: 1280, search: '?demo-band=top' }).writes()).toStrictEqual([]);
  });

  it("keeps the page's DOMContentLoaded and load handlers from running against the shell", () => {
    expect(openPage({ width: 1280 }).pageEvents()).toStrictEqual([]);
    expect(openPage({ width: 900 }).pageEvents()).toStrictEqual(['DOMContentLoaded', 'load']);
  });

  it('leaves the controls disabled until the frame reports that it is ready', () => {
    const page = openPage({ width: 1280 });

    expect(page.button('[data-action="next"]').disabled).toBe(true);
    expect(page.calls).toStrictEqual([]);
  });

  it('posts each hook call to the frame without sending the initial choices', () => {
    const page = openDocked();
    expect(page.frameWindow.messages).toStrictEqual([]);

    page.click('[data-action="next"]');
    page.click('[data-choice="dark"]');

    expect(page.frameWindow.messages).toStrictEqual([
      { source: 'demo-band', type: 'call', hook: 'reset', args: [] },
      { source: 'demo-band', type: 'call', hook: 'step', args: [0, { instant: false }] },
      { source: 'demo-band', type: 'call', hook: 'option', args: ['theme', 'dark'] },
    ]);
    expect(page.calls).toStrictEqual([]);
  });

  it('names a hook that the framed page does not define', () => {
    const page = openDocked({ hooks: ['reset', 'step'] });

    expect(page.button('[data-jump="list"]').disabled).toBe(true);
    expect(page.errors).toStrictEqual([
      'demo band: window.demoHooks does not define jump',
      'demo band: window.demoHooks does not define option',
    ]);
  });

  it('returns to the start and the initial choices when the frame reports ready again', () => {
    const page = openDocked();
    page.click('[data-action="next"]');
    page.click('[data-choice="dark"]');
    page.frameWindow.messages.length = 0;

    page.ready();

    expect(page.picker().value).toBe('0');
    expect(page.button('[data-choice="light"]').getAttribute('aria-pressed')).toBe('true');
    expect(page.frameWindow.messages).toStrictEqual([]);
    page.click('[data-action="next"]');
    expect(page.frameWindow.messages).toHaveLength(2);
  });

  it('reloads with the top band when the frame does not report ready in time', () => {
    const page = openPage({ width: 1280 });

    page.fireTimers();

    expect(page.href()).toBe(`${PAGE_URL}?demo-band=top`);
  });

  it('does not reload once the frame has reported ready', () => {
    const page = openDocked();

    page.fireTimers();

    expect(page.href()).toBe(PAGE_URL);
  });

  it('ignores a ready message from a window other than its frame', () => {
    const page = openPage({ width: 1280 });

    page.post({ source: 'demo-band', type: 'ready', hooks: ['reset', 'step'] }, createFakeWindow());

    expect(page.button('[data-action="next"]').disabled).toBe(true);
  });
});

// region | Helpers

/**
 * Opens the band in a happy-dom window with hooks that record each call, then runs the runtime script. `hooks` names
 * the hooks that the page defines, and `declarative: false` removes `shadowrootmode` so that the script attaches the
 * shadow roots itself. `width` sets the viewport's width in CSS pixels, 900 by default, which the top band treats as
 * wide and which is too narrow to dock; `touch` gives the window a touch screen. `search` is the page URL's query,
 * and `parent` stands in for the window that frames the page.
 */
function openPage(
  options: {
    data?: BandData;
    hooks?: string[];
    declarative?: boolean;
    width?: number;
    touch?: boolean;
    search?: string;
    parent?: FakeWindow;
  } = {},
) {
  const block = renderBand(options.data ?? DATA);
  const markup = block.replace(/<script>[\s\S]*<\/script>/, '');
  const window = new Window({
    url: `${PAGE_URL}${options.search ?? ''}`,
    width: options.width ?? 900,
    settings: {
      navigation: { disableMainFrameNavigation: true },
      navigator: { maxTouchPoints: options.touch === true ? 5 : 0 },
    },
  });
  openWindows.push(window);
  window.document.write(
    `<!doctype html><html><head><title>Page title</title></head><body>${options.declarative === false ? markup.replaceAll(' shadowrootmode="open"', '') : markup}<main></main></body></html>`,
  );
  const calls: string[] = [];
  const recorders: Record<string, (...args: unknown[]) => void> = {
    reset: () => {
      calls.push('reset');
    },
    step: (index, settings) => {
      calls.push(`step ${String(index)} ${isInstant(settings) ? 'instant' : 'animated'}`);
    },
    jump: (key) => {
      calls.push(`jump ${String(key)}`);
    },
    option: (group, choice) => {
      calls.push(`option ${String(group)} ${String(choice)}`);
    },
  };
  const defined = options.hooks ?? Object.keys(recorders);
  const errors: string[] = [];
  const timers: Array<() => void> = [];
  const writes: string[] = [];
  const pageEvents: string[] = [];
  let readyState = 'loading';
  // The runtime runs while the page is still parsing, as a script in the page's markup does.
  Object.defineProperties(window.document, {
    readyState: { get: () => readyState },
    write: {
      value: (markup: string) => {
        writes.push(markup);
      },
    },
  });
  // Stand in for the handlers of a script in the page's head, registered before the band's script runs.
  window.document.addEventListener('DOMContentLoaded', () => {
    pageEvents.push('DOMContentLoaded');
  });
  window.addEventListener('load', () => {
    pageEvents.push('load');
  });
  Object.assign(window, {
    demoHooks: Object.fromEntries(defined.map((name) => [name, recorders[name]])),
    // The timers run only when a test fires them.
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeout: (id: number) => {
      timers[id - 1] = () => undefined;
    },
  });
  if (options.parent !== undefined) {
    Object.defineProperty(window, 'parent', { value: options.parent, configurable: true });
  }
  Object.assign(window.console, {
    error: (message: unknown) => {
      // happy-dom reports its own refusal to load the shell's frame; only the band's errors are under test.
      if (!String(message).includes('Iframe page loading is disabled')) {
        errors.push(String(message));
      }
    },
  });
  const run = (): void => {
    new Script(BAND_RUNTIME_SCRIPT).runInContext(window);
  };
  run();
  readyState = 'complete';
  window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
  window.dispatchEvent(new window.Event('load'));

  const host = (part: 'controls' | 'notes'): HTMLElement => {
    const found =
      window.document.querySelector(HOST_SELECTORS[part]) ??
      window.document.querySelector('demo-band-shell')?.shadowRoot?.querySelector(HOST_SELECTORS[part]);
    if (!(found instanceof HTMLElement)) {
      throw new TypeError(`the page does not contain the ${part} host`);
    }
    return found;
  };
  const picker = (): HTMLSelectElement => {
    const found = host('controls').shadowRoot?.querySelector('[data-part="step"]');
    if (!(found instanceof HTMLSelectElement)) {
      throw new TypeError('the controls do not contain the step picker');
    }
    return found;
  };
  const button = (selector: string): HTMLButtonElement => {
    const found = host('controls').shadowRoot?.querySelector(selector);
    if (!(found instanceof HTMLButtonElement)) {
      throw new TypeError(`the controls do not contain a button matching ${selector}`);
    }
    return found;
  };
  const frame = (): HTMLIFrameElement => {
    const found = window.document.querySelector('demo-band-shell')?.shadowRoot?.querySelector('iframe');
    if (!(found instanceof HTMLIFrameElement)) {
      throw new TypeError('the page does not contain the shell frame');
    }
    return found;
  };
  return {
    calls,
    errors,
    run,
    button,
    buttons: () =>
      [...(host('controls').shadowRoot?.querySelectorAll('button') ?? [])].filter(
        (element) => element instanceof HTMLButtonElement,
      ),
    choose: (value: string) => {
      picker().value = value;
      picker().dispatchEvent(new window.Event('change'));
    },
    click: (selector: string) => {
      button(selector).click();
    },
    controlsHost: () => host('controls'),
    fireTimers: () => {
      for (const callback of timers.splice(0)) {
        callback();
      }
    },
    frame,
    href: () => window.location.href,
    press: (element: HTMLElement, key: string) => {
      element.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    },
    shellPart: (selector: string): HTMLElement => {
      const found = window.document.querySelector('demo-band-shell')?.shadowRoot?.querySelector(selector);
      if (!(found instanceof HTMLElement)) {
        throw new TypeError(`the shell does not contain ${selector}`);
      }
      return found;
    },
    notesHost: () => host('notes'),
    panelParts: () =>
      [...(host('controls').shadowRoot?.querySelectorAll('[data-part="more"]') ?? [])].filter(
        (element) => element instanceof HTMLElement,
      ),
    picker,
    post: (data: unknown, source: unknown) => {
      const event = new window.MessageEvent('message', { data });
      // The runtime compares the source by identity alone, so a stand-in for another window serves.
      Object.defineProperty(event, 'source', { value: source });
      window.dispatchEvent(event);
    },
    writes: () => writes,
    pageEvents: () => pageEvents,
    title: () => window.document.title,
    html: (selector: string) => host('controls').shadowRoot?.querySelector(selector)?.getHTML(),
    text: (selector: string) => host('controls').shadowRoot?.querySelector(selector)?.textContent,
    window,
  };
}

/** Docks the band, gives its frame a window that records each message, and reports the frame ready with `hooks`. */
function openDocked(options: { data?: BandData; hooks?: string[] } = {}) {
  const page = openPage({ width: 1280, ...(options.data !== undefined && { data: options.data }) });
  const frameWindow = createFakeWindow();
  Object.defineProperty(page.frame(), 'contentWindow', { value: frameWindow, configurable: true });
  const ready = (): void => {
    page.post(
      { source: 'demo-band', type: 'ready', hooks: options.hooks ?? ['reset', 'step', 'jump', 'option'] },
      frameWindow,
    );
  };
  ready();
  return { ...page, frameWindow, ready };
}

/** A stand-in for another window that records the messages posted to it. */
interface FakeWindow {
  messages: unknown[];
  postMessage: (message: unknown) => void;
}

/** Creates a window stand-in that records a structured clone of each message posted to it, as `postMessage` does. */
function createFakeWindow(): FakeWindow {
  const messages: unknown[] = [];
  return {
    messages,
    postMessage: (message) => {
      messages.push(structuredClone(message));
    },
  };
}

/** Returns the elements that a control names through `ariaControlsElements`, which happy-dom stores as set. */
function readControlledElements(element: HTMLElement): unknown[] {
  const value: unknown = Reflect.get(element, 'ariaControlsElements');
  return Array.isArray(value) ? [...value] : [];
}

/** Returns true when a step's settings ask for the step without animation. */
function isInstant(settings: unknown): boolean {
  return typeof settings === 'object' && settings !== null && 'instant' in settings && settings.instant === true;
}

// endregion | Helpers
