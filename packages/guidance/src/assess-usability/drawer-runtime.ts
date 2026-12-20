/**
 * The prototype drawer's runtime: the body of the drawer script, which reads the constants `VIEW`, `MARKUP`,
 * `STYLES`, and `MARKER_STYLES` that the script declares before it. It defines the `usability-drawer` element once,
 * mounts one drawer into the page, and marks each change on the host element whose `data-ur-demo` names its `demo`.
 * It changes the host page only through inline styles, each restored to its previous value when removed.
 */
export const DRAWER_RUNTIME = `const PREVIOUS = new WeakMap();

function setStyle(element, property, value) {
  let saved = PREVIOUS.get(element);
  if (!saved) PREVIOUS.set(element, (saved = new Map()));
  if (!saved.has(property)) saved.set(property, element.style.getPropertyValue(property));
  element.style.setProperty(property, value);
}

function restoreStyle(element, property) {
  const saved = PREVIOUS.get(element);
  if (!saved || !saved.has(property)) return;
  const value = saved.get(property);
  saved.delete(property);
  if (value) element.style.setProperty(property, value);
  else element.style.removeProperty(property);
}

function targetOf(change) {
  return change.demo ? document.querySelector('[data-ur-demo="' + CSS.escape(change.demo) + '"]') : null;
}

function scrollBehavior() {
  return matchMedia('(prefers-reduced-motion: no-preference)').matches ? 'smooth' : 'auto';
}

class UsabilityDrawer extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    this.style.cssText = 'all: initial;';
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLES;
    const holder = document.createElement('div');
    holder.innerHTML = MARKUP;
    root.append(style, ...holder.childNodes);
    this.state = { open: false, view: 'change', effect: 'all' };
    this.highlighted = null;
    this.markerButtons = new Map();
    this.wide = matchMedia('(min-width: 900px)');
    this.wide.addEventListener('change', () => this.applyOffset());
    this.bind();
    this.placeMarkers();
    if (this.wide.matches) this.setOpen(true, false);
  }

  disconnectedCallback() {
    restoreStyle(document.body, 'margin-right');
    this.clearHighlight();
  }

  find(selector) {
    return this.shadowRoot.querySelector(selector);
  }

  findAll(selector) {
    return Array.from(this.shadowRoot.querySelectorAll(selector));
  }

  bind() {
    this.find('#opener').addEventListener('click', () => this.setOpen(true));
    this.find('#close').addEventListener('click', () => this.setOpen(false));
    this.shadowRoot.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.state.open) this.setOpen(false);
    });
    for (const button of this.findAll('[data-view]')) {
      button.addEventListener('click', () => this.setView(button.dataset.view));
    }
    for (const button of this.findAll('button[data-effect]')) {
      button.addEventListener('click', () => this.setEffect(button.dataset.effect));
    }
    for (const button of this.findAll('[data-locate]')) {
      button.addEventListener('click', () => this.select(button.dataset.locate, true, 'change'));
    }
    for (const link of this.findAll('[data-goto]')) {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.select(link.dataset.goto, false, 'change');
      });
    }
  }

  setOpen(open, moveFocus = true) {
    this.state.open = open;
    this.find('#panel').hidden = !open;
    const opener = this.find('#opener');
    opener.hidden = open;
    opener.setAttribute('aria-expanded', String(open));
    this.applyOffset();
    if (moveFocus) (open ? this.find('#close') : opener).focus();
  }

  // Push the page aside while the drawer is open on a wide window; on a narrow one, the drawer covers the page.
  applyOffset() {
    if (this.state.open && this.wide.matches) setStyle(document.body, 'margin-right', '27rem');
    else restoreStyle(document.body, 'margin-right');
  }

  setView(view) {
    this.state.view = view;
    for (const button of this.findAll('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    this.find('#by-change').hidden = view !== 'change';
    this.find('#by-finding').hidden = view !== 'finding';
    this.applyFilter();
  }

  setEffect(effect) {
    this.state.effect = effect;
    for (const button of this.findAll('button[data-effect]')) {
      button.setAttribute('aria-pressed', String(button.dataset.effect === effect));
    }
    this.applyFilter();
  }

  // Hide the findings of other effects, and every card that the filter leaves empty.
  applyFilter() {
    const effect = this.state.effect;
    const shows = (element) => effect === 'all' || element.dataset.effect === effect;
    for (const item of this.findAll('.findings > li')) item.hidden = !shows(item);
    for (const card of this.findAll('#by-change > .card')) {
      const shown = card.querySelectorAll(':scope .findings > li:not([hidden])').length;
      card.hidden = shown === 0;
      const count = card.querySelector(':scope [data-count]');
      if (count) {
        count.textContent =
          'Addresses ' + shown + ' finding' + (shown === 1 ? '' : 's') + (effect === 'all' ? '' : ' with this effect');
      }
    }
    for (const card of this.findAll('#by-finding > .card')) card.hidden = !shows(card);
    const list = this.find(this.state.view === 'change' ? '#by-change' : '#by-finding');
    this.find('#no-findings').hidden = list.querySelector(':scope > .card:not([hidden])') !== null;
  }

  // Open a change's card, mark it, and highlight its element of the host page; bring that element into view on request,
  // closing the drawer on a narrow window, where it would cover the element.
  select(changeId, scrollHost, view) {
    if (!this.state.open) this.setOpen(true, false);
    if (this.state.view !== view) this.setView(view);
    if (this.state.effect !== 'all') this.setEffect('all');
    let card = null;
    for (const entry of this.findAll('#by-change > [data-change]')) {
      const selected = entry.dataset.change === changeId;
      entry.toggleAttribute('data-selected', selected);
      if (selected) card = entry;
    }
    this.clearHighlight();
    const change = VIEW.changes.find((entry) => entry.id === changeId);
    const target = change ? targetOf(change) : null;
    if (target) {
      const accent = getComputedStyle(this.find('#panel')).getPropertyValue('--ur-accent').trim();
      setStyle(target, 'outline', '3px solid ' + (accent || 'currentcolor'));
      setStyle(target, 'outline-offset', '5px');
      this.highlighted = target;
      if (scrollHost) target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      if (scrollHost && !this.wide.matches) {
        this.setOpen(false, false);
        this.markerButtons.get(changeId).focus();
        return;
      }
    }
    if (card) card.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest' });
  }

  clearHighlight() {
    if (!this.highlighted) return;
    restoreStyle(this.highlighted, 'outline');
    restoreStyle(this.highlighted, 'outline-offset');
    this.highlighted = null;
  }

  // Add a numbered marker to each element of the host page that shows a change, and a locate button to its card.
  placeMarkers() {
    let placed = 0;
    for (const change of VIEW.changes) {
      const target = targetOf(change);
      if (!target) continue;
      const positioned = ['absolute', 'fixed', 'relative', 'sticky'].includes(getComputedStyle(target).position);
      if (!positioned) setStyle(target, 'position', 'relative');
      const marker = document.createElement('span');
      marker.setAttribute('data-ur-marker', change.id);
      // An inline declaration outranks every host-page rule without !important that matches the marker's own element.
      marker.style.cssText = 'all: initial; position: absolute; top: -13px; right: 10px; z-index: 5;';
      const shadow = marker.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = MARKER_STYLES;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Change ' + change.number;
      button.setAttribute('aria-label', 'Change ' + change.number + ': ' + change.title + '. Open in the usability findings.');
      button.addEventListener('click', () => this.select(change.id, false, 'change'));
      shadow.append(style, button);
      this.markerButtons.set(change.id, button);
      target.prepend(marker);
      const card = this.find('#change-' + CSS.escape(change.id));
      card.querySelector(':scope [data-locate]').hidden = false;
      const status = card.querySelector(':scope [data-status]');
      if (status) status.hidden = true;
      placed += 1;
    }
    this.find('#marker-note').hidden = placed === 0;
  }
}

if (!customElements.get('usability-drawer')) customElements.define('usability-drawer', UsabilityDrawer);

function mount() {
  if (!document.querySelector('usability-drawer')) document.body.append(document.createElement('usability-drawer'));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
`;
