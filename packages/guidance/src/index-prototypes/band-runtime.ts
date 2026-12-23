import { BAND_NARROW_QUERY } from './band-styles.ts';

/**
 * The demo band's browser script. It attaches the band's shadow roots when the parser did not, reads the embedded
 * band data, and connects the band's controls to the hooks that the page assigns to `window.demoHooks`. Any scene
 * position is reached by calling `reset` and replaying the steps before it, so a step may be written as a change to
 * the state that the previous step leaves.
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
  const controls = attachRoot(controlsHost);
  if (notesHost !== null) {
    attachRoot(notesHost);
  }
  const data = JSON.parse(dataElement.textContent);
  const steps = data.steps || [];
  const caption = controls.querySelector('[data-part="caption"]');
  const picker = controls.querySelector('[data-part="step"]');
  const previous = controls.querySelector('[data-action="previous"]');
  const next = controls.querySelector('[data-action="next"]');
  const reset = controls.querySelector('[data-action="reset"]');
  const notesToggle = controls.querySelector('[data-action="notes"]');
  const moreToggle = controls.querySelector('[data-action="more"]');
  const moreParts = Array.from(controls.querySelectorAll('[data-part="more"]'));
  const NARROW_QUERY = ${JSON.stringify(BAND_NARROW_QUERY)};
  let position = 0;
  let hooks = {};

  if (notesToggle !== null && notesHost !== null) {
    notesToggle.disabled = false;
    notesToggle.addEventListener('click', () => {
      showNotes(notesToggle.getAttribute('aria-expanded') !== 'true');
    });
    // A narrow viewport opens on the product rather than on the notes.
    if (typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches) {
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
  keepTargetsClearOfRow();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', connect, { once: true });
  } else {
    connect();
  }

  function connect() {
    hooks = window.demoHooks || {};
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
      for (const group of data.options) {
        hooks.option(group.key, group.initial);
      }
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

  function choose(button) {
    const group = button.dataset.option;
    for (const other of controls.querySelectorAll('[data-option="' + group + '"]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    hooks.option(group, button.dataset.choice);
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

  function keepTargetsClearOfRow() {
    const update = () => {
      document.documentElement.style.scrollPaddingTop = controlsHost.offsetHeight + 'px';
    };
    update();
    if (typeof window.ResizeObserver === 'function') {
      new window.ResizeObserver(update).observe(controlsHost);
    }
  }

  function requireHooks(names) {
    const missing = names.filter((name) => typeof hooks[name] !== 'function');
    if (missing.length > 0) {
      console.error('demo band: window.demoHooks does not define ' + missing.join(', '));
      return false;
    }
    return true;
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
