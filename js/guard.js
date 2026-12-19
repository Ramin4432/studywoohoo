/* =========================================================================
   Deckademy: parent and teacher accounts, and sharing with them
   -------------------------------------------------------------------------
   A second kind of user. A parent or teacher signs in to a read-only view
   of the students who chose to share with them (js/pages/watch.js).

   Their accounts are kept apart from the students' accounts,
   so the shared database never lists them on its boards:
     g:<id>        { id, name, role: 'parent' | 'teacher', pwHash, students: [ids], createdAt }
     share:<id>    a student's sharing: { code, made, viewers: [{ id, name, role, at }] }

   How a student shares:
     1. Settings > Parents and teachers > Make a code (6 letters and numbers).
     2. The parent or teacher signs in, types the student's username and the
        code, and is added to the student's viewers.
     3. The student sees who can view and can remove anyone at any time.
        Removing someone stops their view at once; making a new code stops
        the old one from linking anyone else.
   A parent or teacher can only read. They never write to a student's record.
   Passwords are kept as a SHA-256 code, like the students'.
   ========================================================================= */

window.StudyApp = window.StudyApp || {};

(function (K) {
  'use strict';

  const SESSION = 'deckademy.guardian';
  const CACHE = 'deckademy.guardian.rec';
  const ROLES = { parent: 'Parent', teacher: 'Teacher' };
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NO_LINK = 'Could not reach the database. Check the internet connection and try again.';
  const C = () => K.cloud;
  const gk = (id) => `g:${id}`;
  const sk = (id) => `share:${id}`;
  const uk = (id) => `u:${id}`;

  let me = null;
  try {
    const s = JSON.parse(localStorage.getItem(SESSION) || 'null');
    const cached = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (s && s.id && cached && cached.id === s.id) me = cached;
  } catch (e) { /* none */ }

  async function hash(id, password) {
    const text = `deckademy-guardian:${id}:${password}`;
    if (window.crypto && window.crypto.subtle && window.isSecureContext !== false) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* fall through */ }
    }
    return K.store._sha256(text);
  }
  const slug = (s) => K.store.slug(s);
  function remember(rec) {
    me = rec;
    try {
      localStorage.setItem(SESSION, JSON.stringify({ id: rec.id }));
      localStorage.setItem(CACHE, JSON.stringify(rec));
    } catch (e) { /* blocked */ }
  }
  const pub = () => (me ? { id: me.id, name: me.name, role: me.role, roleName: ROLES[me.role], students: me.students.slice() } : null);

  /* ---------- Accounts ---------- */
  async function register(name, password, role) {
    const bad = K.store.validateNickname(name) || K.store.validatePassword(password);
    if (bad) return { ok: false, error: bad };
    if (!ROLES[role]) return { ok: false, error: 'Choose parent or teacher.' };
    const id = slug(name);
    try {
      const roster = (await C().read('roster')) || [];
      if ((await C().read(gk(id))) || (await C().read(uk(id))) || (Array.isArray(roster) && roster.some((p) => p && (p.id === id || slug(p.name || '') === id)))) {
        return { ok: false, field: 'name', error: 'That username is taken. Pick another.' };
      }
      const rec = { id, name: id, role, pwHash: await hash(id, password), students: [], createdAt: Date.now() };
      await C().create(gk(id), rec);
      if (K.store.currentUser()) K.store.logout();
      remember(rec);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: NO_LINK };
    }
  }

  async function login(name, password) {
    const id = slug(name);
    if (!id) return { ok: false, field: 'name', error: 'Enter your username.' };
    let rec;
    try { rec = await C().read(gk(id)); } catch (e) { return { ok: false, error: NO_LINK }; }
    if (!rec) return { ok: false, field: 'name', error: 'No parent or teacher account has that username. Students log in on the main page.' };
    if (rec.pwHash !== await hash(id, password)) return { ok: false, field: 'password', error: 'Wrong password. Try again.' };
    if (K.store.currentUser()) K.store.logout();
    rec.students = Array.isArray(rec.students) ? rec.students : [];
    remember(rec);
    return { ok: true };
  }

  function logout() {
    (me ? me.students : []).forEach((id) => C().unwatch(uk(id)));
    me = null;
    try { localStorage.removeItem(SESSION); localStorage.removeItem(CACHE); } catch (e) { /* blocked */ }
    cache.clear();
  }

  // Fresh copy of the account (another device may have linked a student)
  async function refreshMe() {
    if (!me) return;
    try {
      const rec = await C().read(gk(me.id));
      if (rec) { rec.students = Array.isArray(rec.students) ? rec.students : []; remember(rec); }
    } catch (e) { /* offline: keep the cached one */ }
  }

  /* ---------- Linking to a student ---------- */
  async function findStudent(name) {
    const typed = slug(name);
    if (!typed) return null;
    let rec = await C().read(uk(typed));
    if (rec) return { id: typed, rec };
    const roster = (await C().read('roster')) || [];
    const hit = (Array.isArray(roster) ? roster : []).find((p) => p && p.name && slug(p.name) === typed);
    if (!hit) return null;
    rec = await C().read(uk(hit.id));
    return rec ? { id: hit.id, rec } : null;
  }

  async function link(studentName, code) {
    if (!me) return { ok: false, error: 'Sign in first.' };
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!studentName) return { ok: false, field: 'student', error: 'Enter the student\'s username.' };
    if (clean.length !== 6) return { ok: false, field: 'code', error: 'The code has 6 letters and numbers.' };
    try {
      const st = await findStudent(studentName);
      if (!st) return { ok: false, field: 'student', error: 'No student has that username.' };
      const share = await C().read(sk(st.id));
      if (!share || !share.code || share.code !== clean) return { ok: false, field: 'code', error: 'That code is not right. Ask the student for the code in their Settings.' };
      share.viewers = (Array.isArray(share.viewers) ? share.viewers : []).filter((v) => v && v.id !== me.id).concat([{ id: me.id, name: me.name, role: me.role, at: Date.now() }]);
      await C().create(sk(st.id), share);
      const fresh = (await C().read(gk(me.id))) || me;
      fresh.students = Array.from(new Set((fresh.students || []).concat([st.id])));
      await C().create(gk(me.id), fresh);
      remember(fresh);
      return { ok: true, id: st.id, name: st.rec.name || st.id };
    } catch (e) {
      return { ok: false, error: NO_LINK };
    }
  }

  async function unlink(studentId) {
    if (!me) return;
    try {
      const share = await C().read(sk(studentId));
      if (share && Array.isArray(share.viewers)) {
        share.viewers = share.viewers.filter((v) => v && v.id !== me.id);
        await C().create(sk(studentId), share);
      }
      const fresh = (await C().read(gk(me.id))) || me;
      fresh.students = (fresh.students || []).filter((x) => x !== studentId);
      await C().create(gk(me.id), fresh);
      remember(fresh);
    } catch (e) {
      me.students = me.students.filter((x) => x !== studentId);
      remember(me);
    }
    C().unwatch(uk(studentId));
    cache.delete(studentId);
  }

  /* ---------- Reading the students ----------
     Each linked student: their record (read only) if they still share with
     this account, or { removed: true } if they took it back. */
  const cache = new Map();
  async function load(studentId, force) {
    if (!force && cache.has(studentId)) return cache.get(studentId);
    let out;
    try {
      const [raw, share] = await Promise.all([C().read(uk(studentId)), C().read(sk(studentId))]);
      const allowed = share && Array.isArray(share.viewers) && share.viewers.some((v) => v && v.id === me.id);
      if (!raw) out = { id: studentId, missing: true };
      else if (!allowed) out = { id: studentId, removed: true, name: raw.name || studentId };
      else {
        C().adopt(uk(studentId), raw);
        C().watch(uk(studentId));
        out = { id: studentId, name: raw.name || studentId, record: tidy(raw) };
      }
    } catch (e) {
      const raw = C().get(uk(studentId));
      out = raw ? { id: studentId, name: raw.name || studentId, record: tidy(raw), offline: true } : { id: studentId, offline: true, missing: true };
    }
    cache.set(studentId, out);
    return out;
  }
  function tidy(raw) {
    const r = K.store.normalise(raw);
    delete r.pwHash;
    return r;
  }
  // A live change to a student's record (from the realtime feed)
  function fresh(studentId) {
    const raw = C().get(uk(studentId));
    const was = cache.get(studentId);
    if (raw && was && was.record) cache.set(studentId, Object.assign({}, was, { record: tidy(raw) }));
    return cache.get(studentId);
  }

  /* ---------- The student's side: Settings > Parents and teachers ---------- */
  let share = null;          // this student's share row, once loaded
  let shareFor = null;
  async function loadShare(force) {
    const u = K.store.currentUser();
    if (!u) return null;
    if (!force && share && shareFor === u.id) return share;
    try { share = (await C().read(sk(u.id))) || { code: null, viewers: [] }; } catch (e) { share = { code: null, viewers: [], offline: true }; }
    shareFor = u.id;
    return share;
  }
  function makeCode() {
    const a = new Uint32Array(6);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.from(a, (n) => CODE_CHARS[n % CODE_CHARS.length]).join('');
  }
  function shareHTML() {
    const u = K.store.currentUser();
    if (!u) return '';
    if (!share || shareFor !== u.id) { loadShare().then(paintShare); return '<p class="hint">Loading…</p>'; }
    const viewers = Array.isArray(share.viewers) ? share.viewers : [];
    return `
      <p class="hint">Let a parent or teacher see your study time, Timer sittings, charts, tests, predicted grades and weak spots. They can only look, never change anything.</p>
      ${share.offline ? '<p class="notice">Offline. Connect to the internet to share.</p>' : ''}
      <div class="sh-code">
        ${share.code ? `
          <p>Your code: <strong class="sh-code-v" data-share-code>${esc(share.code)}</strong></p>
          <p class="hint">Give them your username (<strong>${esc(u.id)}</strong>) and this code. They sign in at <a class="link" href="#parent">Parent or teacher</a>.</p>
          <button type="button" class="btn btn-small btn-quiet" data-share-make>Make a new code</button>
          <button type="button" class="btn btn-small btn-ghost" data-share-stop>Turn the code off</button>` : `
          <button type="button" class="btn btn-small" data-share-make${share.offline ? ' disabled' : ''}>Make a code</button>`}
      </div>
      <h3 class="sh-h">Who can see your progress</h3>
      ${viewers.length ? `<ul class="sh-list">${viewers.map((v) => `
        <li><span><strong>${esc(v.name)}</strong> <span class="hint">${esc(ROLES[v.role] || 'Viewer')}</span></span>
          <button type="button" class="btn btn-small btn-ghost btn-danger" data-share-remove="${esc(v.id)}">Remove</button></li>`).join('')}</ul>` : '<p class="hint">Nobody yet.</p>'}`;
  }
  function paintShare() {
    document.querySelectorAll('[data-share-body]').forEach((box) => { box.innerHTML = shareHTML(); });
  }
  async function saveShare(change) {
    const u = K.store.currentUser();
    const now = await loadShare(true);
    if (!now || now.offline) return K.ui.toast('Offline. Try again when connected.');
    change(now);
    try { await C().create(sk(u.id), now); share = now; } catch (e) { K.ui.toast('That did not save. Check the internet connection.'); }
    paintShare();
  }
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-share-make]')) return saveShare((s) => { s.code = makeCode(); s.made = Date.now(); s.viewers = s.viewers || []; });
    const stop = t.closest('[data-share-stop]');
    if (stop) return K.kit.confirmTwice(stop, 'Press again', () => saveShare((s) => { s.code = null; }));
    const rm = t.closest('[data-share-remove]');
    if (rm) return K.kit.confirmTwice(rm, 'Press again', () => saveShare((s) => { s.viewers = (s.viewers || []).filter((v) => v.id !== rm.dataset.shareRemove); }));
    if (t.closest('[data-guard-logout]')) { logout(); location.hash = '#parent'; if (K.ui) K.ui.render(); }
  });

  // For the top bar when a parent or teacher is signed in
  const barHTML = () => (me ? `
    <span class="bar-role-chip">${esc(ROLES[me.role])}: <strong>${esc(me.name)}</strong></span>
    <a class="btn btn-small btn-quiet" href="#about">About</a>
    <button type="button" class="btn btn-small btn-quiet" data-guard-logout>Log out</button>` : '');

  // The parent or teacher's AI requests carry their own account
  const aiWho = () => (me ? { user: me.id, hash: me.pwHash, who: 'guardian' } : null);

  // A student logging in on this device ends the parent or teacher session
  ['login', 'register'].forEach((name) => {
    const f = K.store[name];
    K.store[name] = async function () {
      const res = await f.apply(this, arguments);
      if (res && res.ok && me) logout();
      return res;
    };
  });

  K.guard = { me: pub, register, login, logout, refreshMe, link, unlink, load, fresh, shareHTML, loadShare, barHTML, aiWho, ROLES, _makeCode: makeCode };
})(window.StudyApp);
