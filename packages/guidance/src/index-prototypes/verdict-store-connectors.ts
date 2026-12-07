/** The `db` collection that contains one verdict document per slug. */
export const VERDICTS_COLLECTION = 'verdicts';

/** The `data-verdict-store` value on `<main>` that selects the HTTP verdict store of a page that `serve` renders. */
export const HTTP_VERDICT_STORE = 'http';

/** The `data-verdict-store` value on `<main>` that selects a static page's embedded, read-only verdicts. */
export const STATIC_VERDICT_STORE = 'static';

/** The id of the JSON data element that contains a static page's verdicts. */
export const VERDICTS_DATA_ID = 'index-verdicts';

/**
 * The index page script's verdict-store connectors, interpolated into the script's closure. `connect` reads verdicts
 * from the `verdicts` collection once the `db` capability resolves, from the serving helper's `verdicts` endpoint when
 * `<main>` selects the HTTP store, or from the page's own data element when `<main>` selects the static store.
 */
export const VERDICT_STORE_CONNECTORS = `  const COLLECTION = '${VERDICTS_COLLECTION}';
  const HTTP_STORE = '${HTTP_VERDICT_STORE}';
  const STATIC_STORE = '${STATIC_VERDICT_STORE}';

  async function readJson(response) {
    if (response.status === 403) throw Object.assign(new Error('refused'), { code: 'not_granted' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }

  async function loadHttpVerdicts() {
    const response = await fetch('verdicts', { headers: { Accept: 'application/json' } });
    applyVerdicts(Object.entries(await readJson(response)));
  }

  async function postVerdict(slug, verdict) {
    const response = await fetch('verdicts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [slug]: verdict }),
    });
    applyVerdicts(Object.entries(await readJson(response)));
  }

  // The served page has one viewer at a time, so it re-reads on focus rather than polling.
  async function connectHttp() {
    await loadHttpVerdicts();
    state.store = { write: postVerdict };
    state.writable = true;
    rejectedToggle.hidden = false;
    shortcuts.hidden = false;
    render();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      loadHttpVerdicts().catch(() => setStatus('Verdicts could not be loaded.'));
    });
  }

  async function connect() {
    const store = grid.closest('main').dataset.verdictStore;
    if (store === HTTP_STORE) {
      await connectHttp();
      return;
    }
    // A static page leaves the store unset, so the render hides every verdict control.
    if (store === STATIC_STORE) {
      state.readOnly = true;
      applyVerdicts(Object.entries(JSON.parse(document.getElementById('${VERDICTS_DATA_ID}').textContent)));
      rejectedToggle.hidden = false;
      setStatus('Verdicts are read-only on this page. Give them to the session that published it.');
      return;
    }
    const claude = window.claude;
    if (!claude || typeof claude.use !== 'function') {
      setStatus('Verdicts are available only in the Claude viewer.');
      return;
    }
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    if (!db) {
      setStatus('Verdicts are not available in this view.');
      return;
    }
    state.store = { write: (slug, verdict) => db.collection(COLLECTION).doc(slug).set(verdict) };
    const canWrite = user ? await user.can('data.write') : null;
    state.writable = canWrite !== false;
    rejectedToggle.hidden = false;
    shortcuts.hidden = !state.writable;
    if (!state.writable) setStatus('You can see the verdicts but not change them.');
    db.collection(COLLECTION).onSnapshot(
      (snapshot) => applyVerdicts(snapshot.docs.map((doc) => [doc.id, doc.data()])),
      () => setStatus('Verdicts stopped updating. Reload the page to see the latest.'),
    );
    render();
  }
`;
