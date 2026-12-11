/* =========================================================================
   Deckademy: sync with the AS Progress database (Supabase)
   -------------------------------------------------------------------------
   Deckademy and AS Progress share one Supabase table, app_storage, with one
   row per key. A person's whole record is the row "u:<id>"; the list of
   accounts is the row "roster". Deckademy reads and writes the same rows, so
   sessions, the running timer and tests are the same in both apps.
   Deckademy keeps its own extra data (deck, quiz scores, ticked topics,
   notebook, settings) inside the record, under "deck". AS Progress keeps
   fields it does not know, so nothing is lost either way.

   How a change travels:
     1. It is saved on this device at once (localStorage), so the app works
        offline and never waits for the network.
     2. Shortly after, the row is read from Supabase and merged before it is
        written back. The merge compares three copies: the last copy this
        device saw from the server, this device's copy, and the server's
        copy now. Only what this device changed is applied, so a session
        logged in AS Progress in the meantime is kept.
     3. If the network is down, the change waits and is retried every 15
        seconds and whenever the browser comes back online.
   Changes made elsewhere arrive over Supabase Realtime within a second.
   ========================================================================= */

window.StudyApp = window.StudyApp || {};

(function (K) {
  'use strict';

  // Same project and key as AS Progress (app.js, "SUPABASE CONFIGURATION")
  const SUPABASE_URL = 'https://imfckpsdajbuhqtjmlbr.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_wDL_5oEFnop4UMsTID1bzg_vejF5oOk';
  const TABLE = 'app_storage';
  const CACHE_KEY = 'deckademy.cloud.v1';
  const RETRY_MS = 15000;
  const LISTS = ['sessions', 'tests', 'subjects', 'feed', 'praise'];

  let client = null;
  try {
    if (window.supabase && window.supabase.createClient) {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    }
  } catch (e) {
    client = null;
  }

  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* ---------- The copy on this device ----------
     rows[key] = { value, base, dirty }
       value  this device's copy
       base   the last copy seen from the server (what value was built on)
       dirty  value has changes not yet on the server */
  let rows = {};
  try { rows = JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { rows = {}; }
  function persist() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(rows)); } catch (e) { /* full or blocked: the copy in memory still works */ }
  }

  /* ---------- Who wants to hear about changes ---------- */
  const listeners = new Set();
  const emit = (key, origin) => listeners.forEach((f) => { try { f(key, origin); } catch (e) { console.error(e); } });
  const on = (f) => { listeners.add(f); return () => listeners.delete(f); };

  let online = true;
  let lastError = '';
  const statusSubs = new Set();
  function state() {
    return { configured: Boolean(client), online, pending: Object.values(rows).filter((r) => r.dirty).length, error: lastError };
  }
  function announce() {
    const s = state();
    statusSubs.forEach((f) => { try { f(s); } catch (e) { /* ignore */ } });
  }
  function setOnline(yes, err) {
    online = yes;
    lastError = yes ? '' : String((err && err.message) || err || 'Offline');
    announce();
  }

  /* ---------- Server calls ---------- */
  async function read(key) {
    if (!client) throw new Error('Supabase is not loaded');
    const { data, error } = await client.from(TABLE).select('value').eq('key', key).maybeSingle();
    if (error) throw error;
    if (!data || data.value == null) return null;
    return typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
  }

  const lastWrite = {};
  async function write(key, value) {
    if (!client) throw new Error('Supabase is not loaded');
    lastWrite[key] = JSON.stringify(value);
    const { error } = await client.from(TABLE).upsert({ key, value });
    if (error) throw error;
  }

  /* ---------- Merging ---------- */
  const idOf = (x) => (x && typeof x === 'object' ? x.id || null : null);

  // Lists of things with ids (sessions, tests, subjects): keep the server's
  // list, then apply what this device added, changed or deleted.
  function mergeList(base, mine, server) {
    const bm = new Map(base.map((x) => [idOf(x), x]));
    const mm = new Map(mine.map((x) => [idOf(x), x]));
    const sm = new Map(server.map((x) => [idOf(x), x]));
    const added = mine.filter((x) => idOf(x) && !sm.has(idOf(x)) && !bm.has(idOf(x)));
    const kept = [];
    server.forEach((x) => {
      const id = idOf(x);
      if (!id) { kept.push(x); return; }
      if (bm.has(id) && !mm.has(id)) return;                 // deleted here
      const m = mm.get(id);
      kept.push(m && !same(m, bm.get(id)) ? m : x);          // changed here: ours
    });
    return added.concat(kept);
  }

  // A record: fields this device did not touch come from the server
  function merge(base, mine, server) {
    if (server == null) return mine;
    if (mine == null) return server;
    if (Array.isArray(mine) || Array.isArray(server)) {
      return mergeList(Array.isArray(base) ? base : [], Array.isArray(mine) ? mine : [], Array.isArray(server) ? server : []);
    }
    const b = base && typeof base === 'object' ? base : null;
    const out = Object.assign({}, server);
    new Set(Object.keys(mine).concat(b ? Object.keys(b) : [])).forEach((f) => {
      if (b && same(b[f], mine[f])) return;                  // untouched here
      if (LISTS.includes(f) && Array.isArray(mine[f])) {
        out[f] = mergeList(b && Array.isArray(b[f]) ? b[f] : [], mine[f], Array.isArray(server[f]) ? server[f] : []);
      } else if (f === 'awards') {
        out[f] = Array.from(new Set([].concat(server.awards || [], mine.awards || [])));
      } else if (!(f in mine)) {
        delete out[f];
      } else {
        out[f] = mine[f];
      }
    });
    return out;
  }

  /* ---------- Sending changes ---------- */
  const timers = {};
  const busy = {};
  function schedule(key, wait) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => push(key), wait == null ? 600 : wait);
  }

  async function push(key) {
    const r = rows[key];
    if (!r || !r.dirty || !client) return;
    if (busy[key]) { busy[key].again = true; return; }
    const job = busy[key] = { again: false };
    const mine = r.value;
    try {
      const server = await read(key);
      const merged = merge(r.base, mine, server);
      await write(key, merged);
      setOnline(true);
      const cur = rows[key];
      if (cur.value === mine) {
        cur.value = merged;
        cur.base = clone(merged);
        cur.dirty = false;
        if (!same(merged, mine)) emit(key, 'merge');         // the server had news
      } else {
        cur.value = merge(mine, cur.value, merged);          // edits made while this was sending
        cur.base = clone(merged);
        job.again = true;
      }
      persist();
    } catch (e) {
      setOnline(false, e);
    } finally {
      delete busy[key];
      if (job.again) schedule(key, 50);
      announce();
    }
  }

  function flushAll() {
    Object.keys(rows).forEach((k) => { if (rows[k].dirty) push(k); });
  }
  setInterval(() => { if (state().pending) flushAll(); }, RETRY_MS);
  window.addEventListener('online', flushAll);

  /* ---------- Reading ---------- */
  function get(key) {
    const r = rows[key];
    return r ? clone(r.value) : null;
  }

  // A local change: saved here now, sent soon
  function put(key, value) {
    const r = rows[key] || (rows[key] = { value: null, base: null, dirty: false });
    r.value = clone(value);
    r.dirty = true;
    persist();
    schedule(key);
    announce();
  }

  // Takes a copy fresh from the server as the starting point (after a login)
  function adopt(key, value) {
    const r = rows[key];
    if (r && r.dirty) {
      const v = merge(r.base, r.value, value);
      r.base = clone(value);
      r.value = v;
      schedule(key, 0);
    }
    else rows[key] = { value: clone(value), base: clone(value), dirty: false };
    persist();
  }

  // Fetches a row and folds it in. Resolves to the value now held here.
  async function pull(key) {
    if (!client) return get(key);
    try {
      const server = await read(key);
      setOnline(true);
      const r = rows[key];
      if (r && r.dirty) { schedule(key, 0); return get(key); }
      const changed = !r || !same(r.value, server);
      rows[key] = { value: server, base: clone(server), dirty: false };
      persist();
      if (changed) emit(key, 'pull');
      return clone(server);
    } catch (e) {
      setOnline(false, e);
      return get(key);
    }
  }

  // Writes a brand new row straight away (registering)
  async function create(key, value) {
    await write(key, value);
    rows[key] = { value: clone(value), base: clone(value), dirty: false };
    persist();
    setOnline(true);
  }

  // Read, change and write back the shared roster row in one go
  async function updateRoster(change) {
    const current = (await read('roster')) || [];
    const next = change(Array.isArray(current) ? current : []);
    await write('roster', next);
    return next;
  }

  /* ---------- Live changes from AS Progress and other devices ---------- */
  const watched = new Set();
  let channel = null;
  function watch(key) {
    watched.add(key);
    if (channel || !client || !client.channel) return;
    try {
      channel = client.channel('deckademy-app-storage')
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, (payload) => {
          const row = payload && payload.new;
          if (!row || !row.key || !watched.has(row.key)) return;
          let v = row.value;
          if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return; } }
          if (v == null || lastWrite[row.key] === JSON.stringify(v)) return;   // our own write coming back
          const r = rows[row.key];
          if (r && r.dirty) { schedule(row.key, 0); return; }                  // our change goes up merged with it
          rows[row.key] = { value: v, base: clone(v), dirty: false };
          persist();
          emit(row.key, 'live');
        })
        .subscribe();
    } catch (e) {
      channel = null;
    }
  }
  function unwatch(key) { watched.delete(key); }

  // Public address of a file in the AS Progress "pdfs" bucket (papers attached there)
  function fileUrl(path) {
    return `${SUPABASE_URL}/storage/v1/object/public/pdfs/${String(path).split('/').map(encodeURIComponent).join('/')}`;
  }

  K.cloud = {
    configured: () => Boolean(client),
    get, put, pull, adopt, create, read, updateRoster, push, flushAll,
    watch, unwatch, on, state, onStatus: (f) => { statusSubs.add(f); return () => statusSubs.delete(f); },
    fileUrl, merge
  };
})(window.StudyApp);
