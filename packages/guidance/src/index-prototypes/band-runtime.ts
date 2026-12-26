import {
  BAND_DOCK_QUERY,
  BAND_FRAME_MODE,
  BAND_MODE_PARAMETER,
  BAND_NARROW_QUERY,
  BAND_READY_TIMEOUT_MS,
  BAND_SHELL_STYLES,
  BAND_TOP_MODE,
  PANEL_DEFAULT_WIDTH_PX,
  PANEL_HOST_STYLE,
  PANEL_MIN_WIDTH_PX,
  PANEL_STEP_PX,
  PANEL_TOGGLE_ICON,
} from './band-styles.ts';

/**
 * The demo band's browser script. It attaches the band's shadow roots when the parser did not, reads the embedded
 * band data, and connects the band's controls to the hooks that the page assigns to `window.demoHooks`. Any scene
 * position is reached by calling `reset` and replaying the steps before it, so a step may be written as a change to
 * the state that the previous step leaves.
 *
 * The script runs in one of three modes, chosen once at load. In the framed mode, selected by the mode parameter, it
 * hides the band and runs each hook call that its parent window posts. In the docked mode, at a window that matches
 * the dock query, it parses the rest of the page as text, replaces the document with a shell that holds the page in a
 * frame in the framed mode and the band in a panel beside it, and posts each hook call to the frame. Otherwise it
 * shows the band at the top of the page. The docked mode falls back to the top mode, by a reload, when the frame does
 * not report that it is ready in time.
 */
export const BAND_RUNTIME_SCRIPT = `(() => {
  'use strict';
  const controlsHost = document.querySelector('demo-band-controls');
  const notesHost = document.querySelector('demo-band-notes');
  const dataElement = document.getElementById('demo-band-data');
  if (controlsHost === null || dataElement === null || controlsHost.hasAttribute('data-demo-band-connected')) {
    return;
  }
  controlsHost.setAttribute('data-demo-band-connected', '');
  const HOOK_NAMES = ['reset', 'step', 'jump', 'option'];
  const MESSAGE_SOURCE = 'demo-band';
  const MODE_PARAMETER = ${JSON.stringify(BAND_MODE_PARAMETER)};
  const FRAME_MODE = ${JSON.stringify(BAND_FRAME_MODE)};
  const TOP_MODE = ${JSON.stringify(BAND_TOP_MODE)};
  const data = JSON.parse(dataElement.textContent);
  const requested = new URLSearchParams(window.location.search).get(MODE_PARAMETER);

  if (requested === FRAME_MODE) {
    runFramed();
    return;
  }
  const docked = requested !== TOP_MODE && matchesQuery(${JSON.stringify(BAND_DOCK_QUERY)});
  const frame = docked ? dock() : null;

  const controls = attachRoot(controlsHost);
  if (notesHost !== null) {
    attachRoot(notesHost);
  }
  const steps = data.steps || [];
  const caption = controls.querySelector('[data-part="caption"]');
  const picker = controls.querySelector('[data-part="step"]');
  const previous = controls.querySelector('[data-action="previous"]');
  const next = controls.querySelector('[data-action="next"]');
  const reset = controls.querySelector('[data-action="reset"]');
  const notesToggle = controls.querySelector('[data-action="notes"]');
  const moreToggle = controls.querySelector('[data-action="more"]');
  const moreParts = Array.from(controls.querySelectorAll('[data-part="more"]'));
  let position = 0;
  let hooks = {};
  let available = [];

  if (notesToggle !== null && notesHost !== null) {
    // An id reference cannot leave the toggle's shadow root, so the reference is set on the element.
    notesToggle.ariaControlsElements = [notesHost];
    notesToggle.disabled = false;
    notesToggle.addEventListener('click', () => {
      showNotes(notesToggle.getAttribute('aria-expanded') !== 'true');
    });
    // A narrow viewport opens on the product rather than on the notes.
    if (matchesQuery(${JSON.stringify(BAND_NARROW_QUERY)})) {
      showNotes(false);
    }
  }
  if (moreToggle !== null) {
    moreToggle.disabled = false;
    moreToggle.addEventListener('click', () => {
      const open = moreToggle.getAttribute('aria-expanded') !== 'true';
      moreToggle.setAttribute('aria-expanded', String(open));
      for (const part of moreParts) {
        part.toggleAttribute('data-open', open);
      }
    });
  }

  if (frame !== null) {
    awaitFrame(frame);
  } else {
    keepTargetsClearOfRow();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', connectToPage, { once: true });
    } else {
      connectToPage();
    }
  }

  function attachRoot(host) {
    if (host.shadowRoot !== null) {
      return host.shadowRoot;
    }
    const template = host.querySelector(':scope > template');
    const root = host.attachShadow({ mode: 'open' });
    if (template !== null) {
      root.appendChild(template.content);
      template.remove();
    }
    return root;
  }

  function awaitFrame(target) {
    let connected = false;
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      url.searchParams.set(MODE_PARAMETER, TOP_MODE);
      window.location.replace(url.href);
    }, ${String(BAND_READY_TIMEOUT_MS)});
    window.addEventListener('message', (event) => {
      if (event.source !== target.contentWindow || !isBandMessage(event.data, 'ready')) {
        return;
      }
      clearTimeout(timer);
      if (connected) {
        // The framed copy reloaded and applied the initial choices again.
        position = 0;
        showPosition();
        showInitialChoices();
        return;
      }
      connected = true;
      const names = Array.isArray(event.data.hooks) ? event.data.hooks : [];
      available = HOOK_NAMES.filter((name) => names.includes(name));
      hooks = Object.fromEntries(
        available.map((name) => [
          name,
          (...args) => {
            target.contentWindow.postMessage({ source: MESSAGE_SOURCE, type: 'call', hook: name, args }, '*');
          },
        ]),
      );
      connect(false);
    });
  }

  function choose(button) {
    const group = button.dataset.option;
    for (const other of controls.querySelectorAll('[data-option="' + group + '"]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    hooks.option(group, button.dataset.choice);
  }

  // Wires every control whose hooks are available; applyChoices sends each option group's initial choice.
  function connect(applyChoices) {
    if (steps.length > 0 && requireHooks(['reset', 'step'])) {
      previous.addEventListener('click', () => go(position - 1, false));
      next.addEventListener('click', () => go(position + 1, true));
      reset.addEventListener('click', () => go(0, false));
      picker.disabled = false;
      picker.addEventListener('change', () => {
        const target = Number(picker.value);
        go(target, target > position);
      });
      showPosition();
    }
    const jumpButtons = Array.from(controls.querySelectorAll('[data-jump]'));
    if (jumpButtons.length > 0 && requireHooks(['jump'])) {
      for (const button of jumpButtons) {
        button.disabled = false;
        button.addEventListener('click', () => {
          hooks.jump(button.dataset.jump);
          position = 0;
          showPosition();
        });
      }
    }
    const choiceButtons = Array.from(controls.querySelectorAll('[data-option]'));
    if (choiceButtons.length > 0 && requireHooks(['option'])) {
      for (const button of choiceButtons) {
        button.disabled = false;
        button.addEventListener('click', () => choose(button));
      }
      if (applyChoices) {
        for (const group of data.options) {
          hooks.option(group.key, group.initial);
        }
      }
    }
  }

  function connectToPage() {
    hooks = window.demoHooks || {};
    available = HOOK_NAMES.filter((name) => typeof hooks[name] === 'function');
    connect(true);
  }

  function dock() {
    // Parse the rest of the page as hidden text, so that its scripts run only in the framed copy and the parse still
    // ends with DOMContentLoaded and load.
    if (document.readyState === 'loading') {
      document.write('<plaintext hidden>');
    }
    // Keep the page's own handlers of those events away from the shell, which lacks the elements that they expect.
    for (const type of ['DOMContentLoaded', 'load']) {
      window.addEventListener(type, (event) => event.stopImmediatePropagation(), { capture: true, once: true });
    }
    const url = new URL(window.location.href);
    url.searchParams.set(MODE_PARAMETER, FRAME_MODE);
    const target = document.createElement('iframe');
    target.title = data.id + ' ' + data.title;
    target.src = url.href;
    const panel = document.createElement('aside');
    panel.id = 'demo-band-panel';
    panel.setAttribute('aria-label', 'Demo band');
    panel.appendChild(controlsHost);
    controlsHost.setAttribute('data-layout', 'panel');
    controlsHost.style.cssText = ${JSON.stringify(PANEL_HOST_STYLE)};
    if (notesHost !== null) {
      panel.appendChild(notesHost);
      notesHost.setAttribute('data-layout', 'panel');
      notesHost.style.cssText = 'display:block;margin:0;padding:0;';
    }
    const shell = document.createElement('demo-band-shell');
    shell.setAttribute('data-demo', '');
    const root = shell.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(BAND_SHELL_STYLES)};
    const splitter = document.createElement('div');
    splitter.className = 'splitter';
    splitter.tabIndex = 0;
    splitter.setAttribute('role', 'separator');
    splitter.setAttribute('aria-orientation', 'vertical');
    splitter.setAttribute('aria-label', 'Panel width');
    splitter.setAttribute('aria-controls', panel.id);
    const edge = document.createElement('div');
    edge.className = 'edge';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'collapse';
    toggle.setAttribute('aria-label', 'Demo band');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-controls', panel.id);
    toggle.innerHTML = ${JSON.stringify(PANEL_TOGGLE_ICON)};
    edge.appendChild(toggle);
    root.append(style, target, splitter, edge, panel);
    wirePanel({ panel, splitter, target, toggle });
    const html = document.createElement('html');
    const head = document.createElement('head');
    const title = document.createElement('title');
    title.textContent = document.title;
    head.appendChild(title);
    const body = document.createElement('body');
    body.appendChild(shell);
    html.append(head, body);
    document.documentElement.remove();
    document.appendChild(html);
    return target;
  }

  // Lets the pointer and the keyboard set the panel's width within its limits, and the toggle hide and show it.
  function wirePanel({ panel, splitter, target, toggle }) {
    const MIN_WIDTH_PX = ${String(PANEL_MIN_WIDTH_PX)};
    const STEP_PX = ${String(PANEL_STEP_PX)};
    let widthPx = ${String(PANEL_DEFAULT_WIDTH_PX)};
    const maxWidthPx = () => Math.max(MIN_WIDTH_PX, Math.floor(window.innerWidth / 2));
    const setWidth = (value) => {
      widthPx = Math.round(Math.min(maxWidthPx(), Math.max(MIN_WIDTH_PX, value)));
      panel.style.width = widthPx + 'px';
      splitter.setAttribute('aria-valuemin', String(MIN_WIDTH_PX));
      splitter.setAttribute('aria-valuemax', String(maxWidthPx()));
      splitter.setAttribute('aria-valuenow', String(widthPx));
    };
    setWidth(widthPx);
    window.addEventListener('resize', () => setWidth(widthPx));
    splitter.addEventListener('keydown', (event) => {
      const change = { ArrowLeft: STEP_PX, ArrowRight: -STEP_PX }[event.key];
      if (change !== undefined) {
        event.preventDefault();
        setWidth(widthPx + change);
      }
    });
    splitter.addEventListener('pointerdown', (event) => {
      splitter.setPointerCapture(event.pointerId);
      // The frame would take the pointer's events while it passes over the prototype.
      target.style.pointerEvents = 'none';
      const edgeWidthPx = splitter.nextElementSibling.offsetWidth;
      const move = (moveEvent) => setWidth(window.innerWidth - moveEvent.clientX - edgeWidthPx);
      const stop = () => {
        target.style.pointerEvents = '';
        splitter.removeEventListener('pointermove', move);
      };
      splitter.addEventListener('pointermove', move);
      splitter.addEventListener('pointerup', stop, { once: true });
      splitter.addEventListener('lostpointercapture', stop, { once: true });
    });
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
      splitter.hidden = !open;
    });
  }

  function go(target, forward) {
    const to = Math.max(0, Math.min(steps.length, target));
    hooks.reset();
    for (let index = 0; index < to; index += 1) {
      hooks.step(index, { instant: !(forward && index === to - 1) });
    }
    position = to;
    showPosition();
  }

  function isBandMessage(value, type) {
    return typeof value === 'object' && value !== null && value.source === MESSAGE_SOURCE && value.type === type;
  }

  function keepTargetsClearOfRow() {
    const update = () => {
      document.documentElement.style.scrollPaddingTop = controlsHost.offsetHeight + 'px';
    };
    update();
    if (typeof window.ResizeObserver === 'function') {
      new window.ResizeObserver(update).observe(controlsHost);
    }
  }

  function matchesQuery(query) {
    return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  }

  function requireHooks(names) {
    const missing = names.filter((name) => !available.includes(name));
    if (missing.length > 0) {
      console.error('demo band: window.demoHooks does not define ' + missing.join(', '));
      return false;
    }
    return true;
  }

  // Hides the band and runs, on the page's hooks, each call that the parent window posts.
  function runFramed() {
    controlsHost.style.display = 'none';
    if (notesHost !== null) {
      notesHost.style.display = 'none';
    }
    const start = () => {
      const pageHooks = window.demoHooks || {};
      const names = HOOK_NAMES.filter((name) => typeof pageHooks[name] === 'function');
      if (names.includes('option')) {
        for (const group of data.options || []) {
          pageHooks.option(group.key, group.initial);
        }
      }
      window.addEventListener('message', (event) => {
        if (event.source !== window.parent || !isBandMessage(event.data, 'call') || !Array.isArray(event.data.args)) {
          return;
        }
        const hook = pageHooks[event.data.hook];
        if (names.includes(event.data.hook) && typeof hook === 'function') {
          hook(...event.data.args);
        }
      });
      if (window.parent !== window) {
        window.parent.postMessage({ source: MESSAGE_SOURCE, type: 'ready', hooks: names }, '*');
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
      start();
    }
  }

  function showCaption(text) {
    const parts = text.split(/\`([^\`]+)\`/);
    caption.replaceChildren(
      ...parts.map((part, index) => {
        if (index % 2 === 0) {
          return document.createTextNode(part);
        }
        const code = document.createElement('code');
        code.textContent = part;
        return code;
      }),
    );
  }

  function showInitialChoices() {
    for (const group of data.options || []) {
      for (const button of controls.querySelectorAll('[data-option="' + group.key + '"]')) {
        button.setAttribute('aria-pressed', String(button.dataset.choice === group.initial));
      }
    }
  }

  function showNotes(open) {
    notesToggle.setAttribute('aria-expanded', String(open));
    notesHost.style.display = open ? 'block' : 'none';
  }

  function showPosition() {
    if (steps.length === 0) {
      return;
    }
    previous.disabled = position === 0;
    next.disabled = position === steps.length;
    reset.disabled = false;
    picker.value = String(position);
    showCaption(position === 0 ? 'Scene not started' : steps[position - 1].caption);
  }
})();`;
