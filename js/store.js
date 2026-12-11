/* =========================================================================
   Accounts and saved data
   -------------------------------------------------------------------------
   Deckademy accounts are AS Progress accounts. Each person is one record in
   the shared Supabase table (row "u:<id>"), read and written through
   js/cloud.js, which also keeps a copy on this device so the app opens and
   works offline.

   Passwords are checked the way AS Progress checks them: the SHA-256 code
   of "asprogress:<username>:<password>". The password itself is never saved.

   New accounts made here also appear in AS Progress and wait, as they do
   there, until the AS Progress admin admits them.

   Fields Deckademy adds to the record live under "deck":
     profile, draft   exam board, level, group and subjects (the deck)
     scores           best quiz score per topic
     ticks, days      topics ticked done, and days with a quiz or tick
     notes            notebook pages
     settings         daily goal, wallpaper, glass motion, award messages
   ========================================================================= */

window.StudyApp = window.StudyApp || {};

(function (K) {
  'use strict';

  const SESSION_KEY = 'deckademy.session.v2';
  const ALL_PERMS = { board: true, log: true, tests: true, files: true, social: true };
  const HILITE = ['#FFDD3C', '#FF5C93', '#33D6C4', '#FF9A32', '#B78BFF'];   // AS Progress account colours
  const cloud = () => K.cloud;
  const uk = (id) => `u:${id}`;
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);   // as AS Progress
  const clone = (obj) => (obj == null ? obj : JSON.parse(JSON.stringify(obj)));

  /* ---------- Is localStorage usable? ---------- */
  let persistent = true;
  try {
    window.localStorage.setItem('__deckademy_probe__', '1');
    window.localStorage.removeItem('__deckademy_probe__');
  } catch (e) {
    persistent = false;
  }
  let memorySession = null;
  function readSession() {
    try { return JSON.parse(window.localStorage.getItem(SESSION_KEY)); } catch (e) { return memorySession; }
  }
  function writeSession(value) {
    memorySession = value;
    try {
      if (value) window.localStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else window.localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* memory only */ }
  }

  /* ---------- Days, in Dhaka ----------
     AS Progress counts every day in Bangladesh time (UTC+6, no daylight
     saving), so Deckademy does too and both apps agree on "today". */
  const TZ_MS = 6 * 3600 * 1000;
  function dayKey(when) {
    const ts = when == null ? Date.now() : when instanceof Date ? when.getTime() : Number(when);
    const d = new Date(ts + TZ_MS);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  /* ---------- Password codes ---------- */
  async function hashPw(id, password) {
    const text = `asprogress:${id}:${password}`;
    if (window.crypto && window.crypto.subtle && window.isSecureContext !== false) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* use the fallback below */ }
    }
    return sha256(text);
  }

  // AS Progress's own fallback when SHA-256 was unavailable, so those accounts still work
  function shortHash(id, password) {
    const text = `asprogress:${id}:${password}`;
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
    return 'f' + h.toString(16);
  }

  // Plain JavaScript SHA-256, used when the built-in one is unavailable
  // (for example when the app is opened over plain http on a school network).
  function sha256(text) {
    const bytes = new TextEncoder().encode(text);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    // Round constants: first 32 bits of the fractional parts of the cube
    // roots of the first 64 primes. Start values use square roots of 8 primes.
    const K256 = [];
    const H = [];
    let found = 0;
    for (let n = 2; found < 64; n++) {
      let prime = true;
      for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
      if (!prime) continue;
      if (found < 8) H[found] = (Math.pow(n, 1 / 2) * 4294967296) | 0;
      K256[found] = (Math.pow(n, 1 / 3) * 4294967296) | 0;
      found++;
    }

    const total = Math.ceil((bytes.length + 9) / 64) * 64;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[bytes.length] = 0x80;
    const view = new DataView(buf.buffer);
    const bits = bytes.length * 8;
    view.setUint32(total - 8, Math.floor(bits / 4294967296));
    view.setUint32(total - 4, bits >>> 0);

    const w = new Uint32Array(64);
    for (let i = 0; i < total; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[t] + w[t]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  /* ---------- The signed-in record ---------- */
  function emptyProfile() {
    return { board: null, level: null, group: null, subjects: [], complete: false };
  }

  function newDeck() {
    return { createdAt: new Date().toISOString(), profile: emptyProfile(), draft: null, scores: {}, ticks: {}, days: {}, notes: [], settings: {} };
  }

  // Fills in anything missing so the rest of the app can rely on it
  function withDefaults(rec) {
    rec.sessions = Array.isArray(rec.sessions) ? rec.sessions : [];
    rec.tests = Array.isArray(rec.tests) ? rec.tests : [];
    rec.subjects = Array.isArray(rec.subjects) ? rec.subjects : [];
    rec.awards = Array.isArray(rec.awards) ? rec.awards : [];
    rec.active = rec.active || null;
    const deck = rec.deck && typeof rec.deck === 'object' ? rec.deck : {};
    rec.deck = Object.assign(newDeck(), deck);
    rec.deck.profile = Object.assign(emptyProfile(), deck.profile);
    ['scores', 'ticks', 'days', 'settings'].forEach((k) => { if (!rec.deck[k] || typeof rec.deck[k] !== 'object') rec.deck[k] = {}; });
    if (!Array.isArray(rec.deck.notes)) rec.deck.notes = [];
    return rec;
  }

  const signedInId = () => { const s = readSession(); return s && s.id ? s.id : null; };

  // A copy of the whole AS Progress record, with Deckademy's defaults filled in
  function record() {
    const id = signedInId();
    const rec = id ? cloud().get(uk(id)) : null;
    return rec ? withDefaults(rec) : null;
  }

  // Changes the record and saves it (here at once, on Supabase soon after)
  function updateRecord(change) {
    const id = signedInId();
    const rec = record();
    if (!rec) return undefined;
    const out = change(rec);
    cloud().put(uk(id), rec);
    return out;
  }

  const accessOf = (rec) => ({
    state: (rec.access && rec.access.state) || 'ok',      // no access block: an account from before approval existed
    perms: Object.assign({}, ALL_PERMS, rec.access && rec.access.perms)
  });

  // The signed-in person, in the shape the screens use
  function currentUser() {
    const rec = record();
    if (!rec) return null;
    const acc = accessOf(rec);
    return {
      id: rec.id || signedInId(),
      nickname: rec.name || rec.id || signedInId(),
      color: rec.color || null,
      createdAt: rec.deck.createdAt || null,
      access: acc.state,
      perms: acc.perms,
      profile: rec.deck.profile,
      draft: rec.deck.draft || null
    };
  }

  /* ---------- Checks on the forms ---------- */
  function validateNickname(nickname) {
    const n = String(nickname || '').trim();
    if (!n) return 'Enter a username.';
    if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return 'Use 3 to 16 letters, numbers or underscores. No spaces.';
    return null;
  }

  function validatePassword(password) {
    if (!password) return 'Enter a password.';
    if (password.length < 6) return 'Use at least 6 characters.';
    return null;
  }

  const NO_LINK = 'Could not reach AS Progress. Check the internet connection and try again.';

  /* ---------- Register, log in, log out ---------- */
  async function register(nickname, password) {
    if (!cloud().configured()) return { ok: false, error: NO_LINK };
    const id = slug(nickname);
    try {
      const roster = (await cloud().read('roster')) || [];
      const taken = (p) => p && (p.id === id || (p.name && slug(p.name) === id));
      if ((Array.isArray(roster) && roster.some(taken)) || (await cloud().read(uk(id)))) {
        return { ok: false, field: 'nickname', error: 'That username is already an AS Progress account. Log in instead, or pick another.' };
      }
      const used = new Set((Array.isArray(roster) ? roster : []).map((p) => p && p.color));
      const color = HILITE.find((c) => !used.has(c)) || HILITE[0];
      const rec = {
        id, name: id, color,
        pwHash: await hashPw(id, password),
        subjects: [], tests: [], sessions: [], praise: [], awards: [], feed: [],
        status: null, lastSeen: Date.now(),
        access: { state: 'pending', perms: Object.assign({}, ALL_PERMS) },
        deck: newDeck()
      };
      await cloud().create(uk(id), rec);
      await cloud().updateRoster((list) => list.filter((p) => !p || p.id !== id).concat([{ id, name: id, color }]));
      writeSession({ id });
      cloud().watch(uk(id));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: NO_LINK };
    }
  }

  async function login(nickname, password) {
    const typed = slug(nickname);
    if (!typed) return { ok: false, field: 'nickname', error: 'Enter your username.' };
    let id = typed;
    let rec = null;
    let offline = false;
    try {
      rec = await cloud().read(uk(id));
      if (!rec) {
        const roster = (await cloud().read('roster')) || [];
        const hit = (Array.isArray(roster) ? roster : []).find((p) => p && p.name && slug(p.name) === typed);
        if (hit) { id = hit.id; rec = await cloud().read(uk(id)); }
      }
    } catch (e) {
      offline = true;
      rec = cloud().get(uk(typed));
    }
    if (!rec) {
      return offline
        ? { ok: false, error: 'Could not reach AS Progress, and this account has not been used on this device before. Check the internet connection.' }
        : { ok: false, field: 'nickname', error: 'No AS Progress account has that username. Check the spelling or create an account.' };
    }
    if (rec.pwHash && rec.pwHash !== await hashPw(id, password) && rec.pwHash !== shortHash(id, password)) {
      return { ok: false, field: 'password', error: 'Wrong password. Try again.' };
    }
    if (accessOf(rec).state === 'blocked') {
      return { ok: false, error: 'This account has been shut out of AS Progress. Ask the AS Progress admin.' };
    }
    if (!offline) cloud().adopt(uk(id), rec);
    writeSession({ id });
    cloud().watch(uk(id));
    if (!rec.deck) updateRecord(() => {});      // adds Deckademy's part to an AS Progress record
    return { ok: true };
  }

  function logout() {
    const id = signedInId();
    if (id) cloud().unwatch(uk(id));
    writeSession(null);
  }

  // Fetches the signed-in record again (start up, "Check again" while waiting)
  function refresh() {
    const id = signedInId();
    if (!id) return Promise.resolve(null);
    cloud().watch(uk(id));
    return cloud().pull(uk(id));
  }

  /* ---------- Account changes from Settings ---------- */
  async function changePassword(current, next) {
    const rec = record();
    if (!rec) return { ok: false, error: 'Log in again to change your password.' };
    const id = rec.id || signedInId();
    if (rec.pwHash && rec.pwHash !== await hashPw(id, current) && rec.pwHash !== shortHash(id, current)) {
      return { ok: false, field: 'current', error: 'That is not your current password.' };
    }
    const problem = validatePassword(next);
    if (problem) return { ok: false, field: 'next', error: problem };
    const hash = await hashPw(id, next);
    updateRecord((r) => { r.pwHash = hash; });
    return { ok: true };
  }

  /* ---------- Setup draft ----------
     While the student is choosing board, level and subjects we keep their
     choices in a draft. Their saved deck only changes when they press
     "Save subjects", so cancelling an edit never breaks anything. */
  function getDraft() {
    const rec = record();
    if (!rec) return null;
    return clone(rec.deck.draft || rec.deck.profile);
  }

  function saveDraft(draft) {
    updateRecord((r) => { r.deck.draft = clone(draft); });
  }

  function startEdit() {
    updateRecord((r) => { r.deck.draft = clone(r.deck.profile); });
  }

  function discardDraft() {
    updateRecord((r) => { r.deck.draft = null; });
  }

  function commitDraft() {
    updateRecord((r) => {
      r.deck.profile = Object.assign(clone(r.deck.draft || r.deck.profile), { complete: true });
      r.deck.draft = null;
    });
  }

  /* ---------- Quiz scores ----------
     One entry per topic key: the best and the latest score, out of total. */
  function saveScore(key, score, total) {
    return updateRecord((r) => {
      r.deck.days[dayKey()] = true;   // a finished quiz counts towards the streak
      const old = r.deck.scores[key];
      const entry = {
        best: Math.max(score, old ? old.best : 0),
        last: score,
        total,
        tries: (old ? old.tries : 0) + 1,
        at: new Date().toISOString()
      };
      r.deck.scores[key] = entry;
      return entry;
    });
  }

  function scores() {
    const rec = record();
    return rec ? clone(rec.deck.scores) : {};
  }

  // Clears what only Deckademy keeps. Sessions and tests are shared with
  // AS Progress, so they are deleted one by one where they are listed.
  function clearStudy() {
    updateRecord((r) => {
      r.deck.scores = {};
      r.deck.ticks = {};
      r.deck.days = {};
      r.deck.notes = [];
    });
  }

  // Keep watching the signed-in record from the first moment
  if (signedInId() && K.cloud) K.cloud.watch(uk(signedInId()));

  K.store = {
    persistent: () => persistent,
    validateNickname, validatePassword,
    register, login, logout, refresh, currentUser,
    getDraft, saveDraft, startEdit, discardDraft, commitDraft,
    saveScore, scores, changePassword, clearStudy,
    dayKey, record, updateRecord, slug,
    _sha256: sha256 // exposed only so the fallback can be tested
  };
})(window.StudyApp);
