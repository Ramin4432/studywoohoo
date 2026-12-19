/* =========================================================================
   Deckademy: the mistakes bucket (a tab of My Progress)
   -------------------------------------------------------------------------
   Every question that lost marks, on any kind of paper, labelled with the
   paper it came from.

   From the AI: only yearly past papers, from what "Read a paper" found
   (js/weakness.js). Derived live from the read, never copied. The student
   can edit one (its label becomes "AI, edited") or remove it; both are kept
   in deck.mistakes under the AI's key, and the AI notes and weak spots
   follow them.
   From the student: any kind of paper (class, coaching, topical, yearly).
   The AI has no part in these.

   deck.mistakes[id]
     the student's own:  { id, by: 'you', testId, subject, from, q, topic, got, max, note, at }
     an AI one changed:  { id: 'ai:<testId>:<q>', by: 'ai', edited: true, q, topic, got, max, note, at }
     an AI one removed:  { id: 'ai:<testId>:<q>', by: 'ai', hide: true, at }
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const W = () => K.weakness;
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const nid = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  let editingId = null;
  let addOpen = null;              // which bucket's add form is open

  // Which paper a test is, in full: "Physics, Oct/Nov 2024, Paper 2, Variant 3"
  const fromOf = (t) => (t ? `${t.subject}, ${t.kind === 'yearly' ? K.papers.ref(t) : `${T.testTitle(t)} (${T.KINDS[t.kind].label.toLowerCase()})`}` : '');

  // Every mistake: [{ id, by: 'ai'|'edited'|'you', testId, test, subject, from, q, topic, got, max, note, at }]
  function all(r = K.store.record()) {
    if (!r) return [];
    const tests = T.testsOf(r);
    const byId = {};
    tests.forEach((t) => { byId[t.id] = t; });
    const out = [];
    const reads = W().readsOf(r);
    Object.keys(reads).forEach((id) => {
      const t = byId[id];
      const rd = reads[id];
      rd.items.filter((it) => it.edited || it.got < it.max).forEach((it) => out.push({
        id: it.key, by: it.edited ? 'edited' : 'ai', testId: id, test: t, subject: t.subject, from: fromOf(t),
        q: it.q, topic: it.topic, got: it.got, max: it.max, note: it.note || '', type: it.type || '', at: rd.at
      }));
    });
    Object.values(r.deck.mistakes || {}).forEach((m) => {
      if (!m || m.by !== 'you') return;
      const t = byId[m.testId] || null;
      out.push(Object.assign({}, m, { by: 'you', test: t, subject: t ? t.subject : m.subject, from: t ? fromOf(t) : `${m.from || m.subject || 'A deleted paper'} (paper deleted)` }));
    });
    return out;
  }
  // How many AI mistakes the student removed, by test id
  function hiddenCount(r = K.store.record()) {
    const out = {};
    Object.values((r && r.deck.mistakes) || {}).forEach((m) => {
      if (m && m.by === 'ai' && m.hide) { const id = m.id.split(':')[1]; out[id] = (out[id] || 0) + 1; }
    });
    return out;
  }

  // data: { testId, q, topic, got, max, note }. Returns { ok, errors }
  function save(id, data) {
    const errors = {};
    const q = clean(data.q, 16);
    if (!q) errors.q = 'Type the question, for example 3(b).';
    const max = data.max === '' || data.max == null ? null : Number(data.max);
    const got = data.got === '' || data.got == null ? null : Number(data.got);
    if (max != null && !(max > 0 && max <= 100)) errors.max = 'The marks available should be between 1 and 100.';
    if (got != null && !(got >= 0)) errors.got = 'The marks you got should be 0 or more.';
    if (got != null && max != null && got > max) errors.got = 'You got more marks than the question had.';
    const isAi = id && id.startsWith('ai:');
    const t = data.testId ? T.testsOf().find((x) => x.id === data.testId) : null;
    if (!isAi && !id && !t) errors.testId = 'Pick the paper this mistake is from.';
    if (Object.keys(errors).length) return { ok: false, errors };
    K.store.updateRecord((r) => {
      const map = r.deck.mistakes || (r.deck.mistakes = {});
      const base = { q, topic: clean(data.topic, 80), note: clean(data.note, 300), at: Date.now() };
      if (got != null) base.got = got;
      if (max != null) base.max = max;
      if (isAi) map[id] = Object.assign({ id, by: 'ai', edited: true }, base);
      else {
        const old = id ? map[id] : null;
        const test = t || (old && T.testsOf(r).find((x) => x.id === old.testId));
        const key = old ? old.id : nid();
        map[key] = Object.assign({ id: key, by: 'you', testId: test ? test.id : old.testId, subject: test ? test.subject : old.subject, from: test ? fromOf(test) : old.from }, base);
      }
    });
    return { ok: true };
  }
  function remove(id) {
    K.store.updateRecord((r) => {
      const map = r.deck.mistakes || (r.deck.mistakes = {});
      if (id.startsWith('ai:')) map[id] = { id, by: 'ai', hide: true, at: Date.now() };
      else delete map[id];
    });
  }
  // Brings back the AI's mistakes removed from a paper (edits are kept)
  function restore(testId) {
    K.store.updateRecord((r) => {
      const map = r.deck.mistakes || {};
      Object.keys(map).forEach((k) => { if (k.startsWith(`ai:${testId}:`) && map[k] && map[k].hide) delete map[k]; });
    });
  }

  K.mistakes = { all, save, remove, restore, hiddenCount, fromOf };

  // Sets the questions that went wrong on a paper from a typed list ("2(c)(iii), 4, 5(b)").
  // An AI one left out is removed (kept as removed, so a re-read does not bring it back);
  // a new number is added as the student's own; their own left out is deleted.
  function setQuestions(testId, typed) {
    const want = [];
    String(typed || '').split(/[,;\n]+/).map((q) => clean(q, 16)).filter(Boolean).forEach((q) => {
      if (!want.some((w) => same(w, q))) want.push(q);
    });
    const t = T.testsOf().find((x) => x.id === testId);
    if (!t) return { ok: false, error: 'Pick the paper first.' };
    const now = all().filter((m) => m.testId === testId);
    K.store.updateRecord((r) => {
      const map = r.deck.mistakes || (r.deck.mistakes = {});
      now.forEach((m) => {
        if (want.some((q) => same(q, m.q))) return;
        if (m.by === 'you') delete map[m.id];
        else map[m.id] = { id: m.id, by: 'ai', hide: true, at: Date.now() };
      });
      want.forEach((q) => {
        if (now.some((m) => same(q, m.q))) return;
        const id = nid();
        map[id] = { id, by: 'you', testId: t.id, subject: t.subject, from: fromOf(t), q, at: Date.now() };
      });
    });
    return { ok: true, count: want.length };
  }
  const same = (a, b) => String(a).toLowerCase().replace(/\s+/g, '') === String(b).toLowerCase().replace(/\s+/g, '');
  K.mistakes.setQuestions = setQuestions;

  /* ---------- The tab: a plain table per subject ----------
     Paper | Variant | Mistakes. Yearly papers show their paper number and
     variant; other papers show their name. Edit takes the numbers as typed. */
  // Draws the mistakes tables into el.
  //   kinds     which paper kinds to show
  //   every     list every paper of those kinds, even ones with no mistakes yet
  //   heading   the panel's heading level text
  function bucket(user, el, redraw, opts) {
    const { esc } = K.kit;
    const ui = K.ui;
    const kinds = opts.kinds;
    const tests = T.testsOf().filter((t) => kinds.includes(t.kind));
    const canEdit = user.perms.tests !== false;
    const variants = K.papers.hasVariants();
    const uid = opts.id;

    const byTest = {};
    all().forEach((m) => { if (m.test) (byTest[m.test.id] = byTest[m.test.id] || []).push(m.q); });
    Object.values(byTest).forEach((l) => l.sort((a, b) => qOrder(a) - qOrder(b) || String(a).localeCompare(String(b))));
    const rows = tests.filter((t) => opts.every || byTest[t.id] || editingId === t.id);
    const subjects = Array.from(new Set(rows.map((t) => t.subject))).sort();
    const paperCell = (t) => (t.kind === 'yearly' ? K.papers.number(t) || K.papers.ref(t) : `${T.testTitle(t)} (${T.KINDS[t.kind].label.toLowerCase()})`);
    const newest = (a, b) => (a.kind === 'yearly' && b.kind === 'yearly' ? K.papers.seriesRank(b) - K.papers.seriesRank(a) : 0) || (b.date || 0) - (a.date || 0);
    const paperOptions = ['yearly', 'topical', 'class', 'coaching'].filter((k) => kinds.includes(k)).map((k) => {
      const of = tests.filter((t) => t.kind === k);
      const opt = (t) => `<option value="${esc(t.id)}">${esc(fromOf(t))}</option>`;
      return of.length ? (kinds.length > 1 ? `<optgroup label="${esc(T.KINDS[k].plural)}">${of.map(opt).join('')}</optgroup>` : of.map(opt).join('')) : '';
    }).join('');

    el.innerHTML = `
      <h2 class="rec-label" id="${uid}-h">Mistakes</h2>
      <p class="hint">${esc(opts.hint)}</p>
      ${canEdit && tests.length ? `
        <details class="mk-add"${addOpen === uid ? ' open' : ''}>
          <summary class="btn btn-small">Add mistakes</summary>
          <form class="mk-form" data-add novalidate>
            <div class="mk-fields">
              <label><span class="f-label">Paper</span><select class="f-input" name="testId"><option value="">Paper</option>${paperOptions}</select></label>
              <label class="mk-grow"><span class="f-label">Mistakes</span><input class="f-input" name="qs" maxlength="300" placeholder="2(c)(iii), 4, 5(b)"></label>
            </div>
            <p class="f-err" role="alert" hidden></p>
            <div class="log-foot"><button type="submit" class="btn btn-primary">Add</button></div>
          </form>
        </details>` : ''}
      ${!rows.length ? '<p class="empty">No mistakes yet.</p>' : subjects.map((subj) => `
        <div class="mt-scroll" tabindex="0" role="region" aria-label="${esc(subj)} mistakes">
          <table class="mt-table mk-table">
            <caption>${esc(subj)}</caption>
            <thead><tr><th scope="col">Paper</th>${variants ? '<th scope="col">Variant</th>' : ''}<th scope="col">Mistakes</th></tr></thead>
            <tbody>${rows.filter((t) => t.subject === subj).sort(newest).map((t) => `
              <tr>
                <td>${esc(paperCell(t))}</td>
                ${variants ? `<td>${t.kind === 'yearly' && t.variant ? esc(String(t.variant)) : ''}</td>` : ''}
                <td>${editingId === t.id ? `
                  <form class="mk-inline" data-edit-form="${esc(t.id)}" novalidate>
                    <label class="sr-only" for="${uid}-e">Mistakes on ${esc(fromOf(t))}</label>
                    <input id="${uid}-e" class="f-input" name="qs" maxlength="300" placeholder="2(c)(iii), 4" value="${esc((byTest[t.id] || []).join(', '))}">
                    <button type="submit" class="btn btn-primary btn-small">Save</button>
                    <button type="button" class="btn btn-ghost btn-small" data-cancel>Cancel</button>
                  </form>` : `
                  <div class="mk-cell"><span>${esc((byTest[t.id] || []).join(', '))}</span>${canEdit ? `<button type="button" class="btn btn-ghost btn-small" data-edit="${esc(t.id)}" aria-label="Edit mistakes on ${esc(fromOf(t))}">Edit</button>` : ''}</div>`}
                </td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>`).join('')}`;

    const det = el.querySelector('.mk-add');
    if (det) det.addEventListener('toggle', () => { addOpen = det.open ? uid : (addOpen === uid ? null : addOpen); });
    const add = el.querySelector('[data-add]');
    if (add) add.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = add.querySelector('.f-err');
      const id = add.testId.value;
      if (!id) { p.textContent = 'Pick the paper first.'; p.hidden = false; add.testId.focus(); return; }
      if (!add.qs.value.trim()) { p.textContent = 'Type the question numbers, for example 2(c)(iii), 4.'; p.hidden = false; add.qs.focus(); return; }
      const had = (byTest[id] || []).join(', ');
      setQuestions(id, had ? `${had}, ${add.qs.value}` : add.qs.value);
      redraw();
      ui.toast('Mistakes added.');
    });
    const ed = el.querySelector('[data-edit-form]');
    if (ed) {
      ed.addEventListener('submit', (e) => {
        e.preventDefault();
        setQuestions(ed.dataset.editForm, ed.qs.value);
        editingId = null;
        redraw();
        ui.toast('Saved.');
      });
      ed.querySelector('[data-cancel]').addEventListener('click', () => { editingId = null; redraw(); });
      ed.qs.focus({ preventScroll: true });
    }
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { editingId = b.dataset.edit; redraw(); }));
  }
  K.mistakes.bucket = bucket;

  // The Mistakes tab: every kind of paper, the ones with mistakes
  K.pages.mistakes = function (user, panel, redraw) {
    panel.innerHTML = '<section class="panel mk" aria-labelledby="mk-tab-h"></section>';
    bucket(user, panel.firstElementChild, redraw, {
      id: 'mk-tab', kinds: ['yearly', 'topical', 'class', 'coaching'], every: false,
      hint: 'Question numbers that lost marks. The AI fills these in for yearly past papers it reads; add or change any paper\u2019s yourself.'
    });
  };

  // "3(b)(ii)" sorts after "3(a)" and before "10"
  const qOrder = (q) => { const m = String(q).match(/\d+/); return m ? Number(m[0]) : 999; };
})(window.StudyApp);
