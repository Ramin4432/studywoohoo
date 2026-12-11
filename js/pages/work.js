/* =========================================================================
   Deckademy: My Work (#work)
   Laid out like AS Progress: one tab each for class tests, coaching tests
   and past papers (topical or yearly), plus the notebook.
     Record     a panel for the mark: name, topic or series and year, the
                subject, marks out of the total with a live percentage, the
                date and points for improvement.
     List       tests of that kind grouped by subject (average, best, A*
                count), with subject filters. Each test shows its score, a
                bar, its grade and what to improve. Papers attached in
                AS Progress open from here.
   Tests are the AS Progress records, so both apps show the same marks.
   The notebook is Deckademy's own, saved as you type.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const APLUS = 90;
  let tab = 'class';          // class, coaching, papers or notes
  let paperKind = 'topical';  // topical or yearly, inside Past papers
  const filters = {};         // subject name per kind, '' for all
  const shut = {};            // closed subject groups, per kind
  let editing = null;         // id of the test being edited
  let openNote = null;
  let flushNote = null;       // saves a notebook page that is still waiting to save

  // Registered before app.js, so it runs before the next screen is drawn
  window.addEventListener('hashchange', () => { if (flushNote) flushNote(); });
  window.addEventListener('pagehide', () => { if (flushNote) flushNote(); });

  const TABS = [
    { k: 'class', t: 'Class tests' },
    { k: 'coaching', t: 'Coaching tests' },
    { k: 'papers', t: 'Past papers' },
    { k: 'notes', t: 'Notebook' }
  ];

  K.pages.work = function (user) {
    if (flushNote) flushNote();
    flushNote = null;
    const ui = K.ui;
    const { esc, head } = K.kit;
    const kind = tab === 'papers' ? paperKind : tab;
    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter work-page">
        ${head('My Work', 'Your marks and past papers, the same ones you see in AS Progress, and a notebook.')}
        <nav class="subnav" role="tablist" aria-label="My Work">
          ${TABS.map((x) => `<button type="button" role="tab" class="subtab" id="tab-${x.k}" aria-controls="work-panel" aria-selected="${tab === x.k}" data-tab="${x.k}">${esc(x.t)}</button>`).join('')}
        </nav>
        ${tab === 'papers' ? `
          <nav class="subnav inner" aria-label="Kind of past paper">
            ${['topical', 'yearly'].map((k) => `<button type="button" class="subtab" aria-pressed="${paperKind === k}" data-paper="${k}">${k === 'topical' ? 'Topical' : 'Yearly'}</button>`).join('')}
          </nav>` : ''}
        <div class="work-panel" id="work-panel" role="tabpanel" aria-labelledby="tab-${esc(tab)}"></div>
      </main>`;

    const main = ui.app.querySelector('main');
    const panel = main.querySelector('.work-panel');
    if (tab === 'notes') notebook(user, panel); else tests(user, panel, kind);

    const tabs = Array.from(main.querySelectorAll('[data-tab]'));
    tabs.forEach((b) => b.addEventListener('click', () => {
      if (tab === b.dataset.tab) return;
      tab = b.dataset.tab;
      editing = null;
      ui.render();
      ui.app.querySelector(`[data-tab="${tab}"]`).focus();
    }));
    main.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const i = tabs.findIndex((b) => b.dataset.tab === tab);
      tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].click();
    });
    main.querySelectorAll('[data-paper]').forEach((b) => b.addEventListener('click', () => {
      if (paperKind === b.dataset.paper) return;
      paperKind = b.dataset.paper;
      editing = null;
      ui.render();
      ui.app.querySelector(`[data-paper="${paperKind}"]`).focus();
    }));
  };

  /* ---------- One kind of test ---------- */
  function tests(user, panel, kind) {
    const ui = K.ui;
    const { esc, stat, confirmTwice, niceDay } = K.kit;
    const board = user.profile.board;
    const rec = K.store.record();
    const subjects = T.subjects(rec);
    const canTests = user.perms.tests !== false;
    const label = T.KINDS[kind].tag;
    const list = T.testsOf(rec).filter((x) => x.kind === kind);
    const edit = editing ? list.find((x) => x.id === editing) : null;
    if (!edit) editing = null;
    const filter = filters[kind] || '';
    const totals = T.testStats(list, board);
    const thisYear = new Date().getFullYear();
    const years = Array.from({ length: thisYear - 2009 }, (_, i) => thisYear - i);
    const bands = T.scheme(board).slice(0, -1).map((b) => `${b.g} ${b.min}%`).join(', ');
    const dotFor = (name) => { const k = T.deckKeyFor(name); return `<span class="dot" style="--c:${k ? ui.look(k).c : '#ECE8D6'}" aria-hidden="true"></span>`; };

    // One group per subject, in the order of the account's subjects; anything else after, alphabetically
    const order = subjects.map((s) => s.name);
    const by = new Map();
    list.forEach((x) => {
      const k = x.subject || 'No subject';
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(x);
    });
    const groups = Array.from(by.keys()).sort((a, b) => {
      if (a === 'No subject') return 1;
      if (b === 'No subject') return -1;
      const ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    }).map((name) => ({ name, list: by.get(name), s: T.testStats(by.get(name), board) }));
    const shown = filter ? groups.filter((g) => g.name === filter) : groups;
    const closed = shut[kind] || (shut[kind] = {});

    const subjectSel = edit ? edit.subject : (filter || (subjects[0] && subjects[0].name) || '');
    const defaultYear = edit && edit.year ? Number(edit.year) : thisYear - 1;

    panel.innerHTML = `
      ${list.length ? `
        <div class="stat-row">
          ${stat('Tests recorded', String(totals.count))}
          ${stat('Average', `${totals.average}%`, `Grade ${T.gradeFor(totals.average, board)}`)}
          ${stat('Best', `${totals.best}%`)}
        </div>` : ''}

      ${!canTests ? `
        <p class="notice">Recording tests is switched off for your account in AS Progress. Ask the AS Progress admin to turn it on.</p>` : !subjects.length ? `
        <p class="notice">Your account has no subjects yet. Save your deck in My Subjects and they are added here and in AS Progress.</p>` : `
        <section class="panel rec-panel" aria-labelledby="rec-title">
          <h2 class="rec-label" id="rec-title">${edit ? `Edit this ${esc(label)}` : `Record a ${esc(label)}`}</h2>
          <form class="rec-form" novalidate>
            <div class="log-grid">
              ${kind === 'topical' ? `
                <label class="grow"><span class="sr-only">Topic</span><select class="f-input" name="topic"></select></label>` : kind === 'yearly' ? `
                <div class="marks">
                  <label><span class="sr-only">${board === 'nctb' ? 'Board' : 'Series'}</span><select class="f-input f-mid" name="sitting">${T.seriesFor(board).map((x) => `<option${edit && edit.sitting === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
                  <label><span class="sr-only">Year</span><select class="f-input f-mid" name="year">${years.map((y) => `<option${y === defaultYear ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
                </div>` : `
                <label class="grow"><span class="sr-only">Test name</span><input class="f-input" name="title" maxlength="60" placeholder="${kind === 'class' ? 'Test name, e.g. Chapter 6 quadratics' : 'Test name, e.g. Weekly coaching test 12'}" value="${esc(edit ? edit.title : '')}"></label>`}
              <label><span class="sr-only">Subject</span><select class="f-input f-mid" name="subject">${subjects.map((s) => `<option${s.name === subjectSel ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
            </div>
            <div class="log-grid">
              <div class="marks">
                <span class="hint">Marks</span>
                <label><span class="sr-only">Your mark</span><input class="f-input f-mini" type="number" name="score" min="0" step="any" inputmode="decimal" placeholder="34" value="${edit ? edit.score : ''}"></label>
                <span class="slash">out of</span>
                <label><span class="sr-only">Total marks</span><input class="f-input f-mini" type="number" name="outOf" min="1" step="any" inputmode="decimal" placeholder="50" value="${edit ? edit.outOf : ''}"></label>
                <output class="pct-badge" aria-live="polite" hidden></output>
              </div>
              <label><span class="sr-only">Date of test</span><input class="f-input f-mid" type="date" name="day" max="${T.dayKey()}" value="${edit ? T.testDay(edit) : T.dayKey()}"></label>
            </div>
            <label><span class="sr-only">Points for improvement</span><textarea class="f-input" name="improve" rows="3" maxlength="1000" placeholder="Points for improvement: recurring errors, weak topics, timing.">${esc(edit ? edit.improve || '' : '')}</textarea></label>
            <p class="f-err" role="alert" data-form-err hidden></p>
            <div class="log-foot">
              <button type="submit" class="btn btn-primary">${edit ? 'Save changes' : `Save ${esc(label)}`}</button>
              ${edit ? '<button type="button" class="btn btn-ghost" data-cancel>Cancel</button>' : ''}
            </div>
          </form>
        </section>`}

      <section class="panel list-panel" aria-labelledby="list-title">
        <div class="panel-head">
          <h2 class="rec-label" id="list-title">${esc(T.KINDS[kind].plural)}</h2>
          ${groups.length ? `
            <div class="chips subj-filter" role="group" aria-label="Show subject">
              <button type="button" class="chip-btn" aria-pressed="${!filter}" data-filter="">All <span>${list.length}</span></button>
              ${groups.map((g) => `<button type="button" class="chip-btn" aria-pressed="${filter === g.name}" data-filter="${esc(g.name)}">${esc(g.name)} <span>${g.list.length}</span></button>`).join('')}
            </div>` : ''}
        </div>
        ${list.length ? '' : '<p class="empty">Nothing recorded yet.</p>'}
        ${shown.map((g) => `
          <div class="subj-group${closed[g.name] ? ' shut' : ''}">
            <button type="button" class="subj-head" aria-expanded="${!closed[g.name]}" data-group="${esc(g.name)}">
              <span class="subj-caret" aria-hidden="true"></span>
              ${dotFor(g.name)}
              <span class="subj-name">${esc(g.name)}</span>
              <span class="subj-meta">${ui.plural(g.s.count, 'test', 'tests')}, average <b>${g.s.average}%</b>, best <b>${g.s.best}%</b></span>
              ${g.list.filter((x) => T.pctOf(x) >= APLUS).length ? `<span class="subj-astar">${g.list.filter((x) => T.pctOf(x) >= APLUS).length} A*</span>` : ''}
            </button>
            ${closed[g.name] ? '' : `
              <div class="subj-body">
                ${g.list.map((x) => {
                  const pct = T.pctOf(x);
                  const grade = T.gradeFor(pct, board);
                  const url = T.paperUrl(x);
                  return `
                    <article class="test${editing === x.id ? ' is-editing' : ''}">
                      <div class="test-head">
                        <div>
                          <strong class="test-title">${esc(T.testTitle(x))}</strong>
                          <div class="row-sub">${kind === 'topical' && x.topic && x.topic !== x.title ? `${esc(x.topic)}, ` : ''}${esc(niceDay(T.testDay(x)))}</div>
                        </div>
                        <div class="test-score">
                          <span class="test-frac">${fmtNum(x.score)}/${fmtNum(x.outOf)}</span>
                          <span class="test-pct">${pct}%</span>
                          <span class="grade${pct >= APLUS ? ' is-top' : ''}" title="Grade ${esc(grade)}"><span class="sr-only">Grade </span>${esc(grade)}</span>
                        </div>
                      </div>
                      <span class="score-bar" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></span>
                      ${x.improve ? `<p class="improve"><span class="improve-tag">To improve</span>${esc(x.improve)}</p>` : ''}
                      <div class="test-foot">
                        ${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener">View paper${x.pdf && x.pdf.name ? `: ${esc(x.pdf.name)}` : ''}</a>` : '<span class="hint">No paper attached</span>'}
                        ${canTests ? `
                          <span class="tr-acts">
                            <button type="button" class="btn btn-small btn-ghost" data-edit="${esc(x.id)}" aria-label="Edit ${esc(T.testTitle(x))}">Edit</button>
                            <button type="button" class="btn btn-small btn-ghost btn-danger" data-del="${esc(x.id)}" aria-label="Delete ${esc(T.testTitle(x))}">Delete</button>
                          </span>` : ''}
                      </div>
                    </article>`;
                }).join('')}
              </div>`}
          </div>`).join('')}
        <p class="hint grade-note">Grades use fixed bands as a guide: ${esc(bands)}. Real grade boundaries change from paper to paper.</p>
      </section>`;

    const form = panel.querySelector('.rec-form');
    if (form) wireForm(user, form, kind, subjects, edit);

    panel.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
      filters[kind] = filter === b.dataset.filter ? '' : b.dataset.filter;
      ui.render();
      const again = ui.app.querySelector(`[data-filter="${CSS.escape(filters[kind])}"]`);
      if (again) again.focus({ preventScroll: true });
    }));
    panel.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
      closed[b.dataset.group] = !closed[b.dataset.group];
      ui.render();
      const again = ui.app.querySelector(`[data-group="${CSS.escape(b.dataset.group)}"]`);
      if (again) again.focus({ preventScroll: true });
    }));
    panel.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      editing = b.dataset.edit;
      ui.render();
      const f = ui.app.querySelector('.rec-panel');
      f.scrollIntoView({ behavior: ui.reducedMotion ? 'auto' : 'smooth', block: 'start' });
      f.querySelector('input[name="score"]').focus({ preventScroll: true });
    }));
    panel.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
      confirmTwice(b, 'Press again', () => {
        if (editing === b.dataset.del) editing = null;
        T.removeTest(b.dataset.del);
        ui.render();
        ui.toast('Test deleted.');
      });
    }));
  }

  // Topics for a topical paper: the AS Progress subject's own topics (by unit),
  // or the Deckademy syllabus when the AS Progress subject has none
  function topicChoices(user, subjectName) {
    const s = T.subjects().find((x) => x.name === subjectName);
    if (s && s.topics.length) {
      const units = [];
      s.topics.forEach((t) => {
        let u = units.find((x) => x.name === (t.unit || ''));
        if (!u) units.push(u = { name: t.unit || '', items: [] });
        u.items.push({ value: `id:${t.id}`, label: t.name });
      });
      return units;
    }
    const key = T.deckKeyFor(subjectName);
    const deck = key && K.ui.selectedSubjects(user.profile).find((x) => x.key === key);
    return deck ? deck.topicGroups.map((g) => ({ name: g.name || '', items: g.topics.map((t) => ({ value: `name:${t}`, label: t })) })) : [];
  }

  function wireForm(user, form, kind, subjects, edit) {
    const ui = K.ui;
    const { esc } = K.kit;
    const err = form.querySelector('[data-form-err]');
    const badge = form.querySelector('.pct-badge');

    function fillTopics() {
      if (kind !== 'topical') return;
      const sel = form.topic;
      const keep = sel.value || (edit && edit.subject === form.subject.value ? (edit.topicId ? `id:${edit.topicId}` : `name:${edit.topic}`) : '');
      const units = topicChoices(user, form.subject.value);
      sel.innerHTML = '<option value="">Choose a topic…</option>' + units.map((u) => {
        const opts = u.items.map((i) => `<option value="${esc(i.value)}"${i.value === keep ? ' selected' : ''}>${esc(i.label)}</option>`).join('');
        return u.name ? `<optgroup label="${esc(u.name)}">${opts}</optgroup>` : opts;
      }).join('');
      if (keep && sel.value !== keep && keep.startsWith('name:')) {
        sel.insertAdjacentHTML('beforeend', `<option value="${esc(keep)}" selected>${esc(keep.slice(5))}</option>`);
      }
    }

    function live() {
      const score = Number(form.score.value);
      const total = Number(form.outOf.value);
      const ok = form.score.value !== '' && total > 0 && score >= 0 && score <= total;
      badge.hidden = !ok;
      if (!ok) return;
      const pct = Math.round((score / total) * 100);
      badge.textContent = `${pct}%, ${T.gradeFor(pct, user.profile.board)}`;
      badge.classList.toggle('is-top', pct >= APLUS);
    }

    fillTopics();
    live();
    form.subject.addEventListener('change', () => { if (form.topic) form.topic.value = ''; fillTopics(); });
    form.score.addEventListener('input', live);
    form.outOf.addEventListener('input', live);

    const cancel = form.querySelector('[data-cancel]');
    if (cancel) cancel.addEventListener('click', () => { editing = null; ui.render(); });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const topicVal = form.topic ? form.topic.value : '';
      let topic = '', topicId = '';
      if (topicVal.startsWith('id:')) {
        topicId = topicVal.slice(3);
        const s = T.subjects().find((x) => x.name === form.subject.value);
        const t = s && s.topics.find((x) => x.id === topicId);
        topic = t ? t.name : '';
      } else if (topicVal.startsWith('name:')) topic = topicVal.slice(5);
      const res = T.saveTest({
        id: editing || undefined,
        kind,
        subject: form.subject.value,
        title: form.title ? form.title.value : '',
        topic, topicId,
        sitting: form.sitting ? form.sitting.value : '',
        year: form.year ? form.year.value : '',
        score: form.score.value === '' ? NaN : form.score.value,
        outOf: form.outOf.value === '' ? NaN : form.outOf.value,
        day: form.day.value,
        improve: form.improve.value
      });
      if (!res.ok) {
        const order = ['title', 'topic', 'year', 'subject', 'outOf', 'score', 'day', 'kind'];
        const first = order.find((k) => res.errors[k]);
        err.textContent = res.errors[first];
        err.hidden = false;
        const field = form.querySelector(`[name="${first}"]`);
        form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
        if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
        return;
      }
      const wasEditing = Boolean(editing);
      editing = null;
      filters[kind] = filters[kind] && filters[kind] !== res.test.subject ? '' : filters[kind];
      ui.render();
      const pct = T.pctOf(res.test);
      ui.toast(`${wasEditing ? 'Updated' : 'Saved'}: ${pct}%, grade ${T.gradeFor(pct, user.profile.board)}.`);
    });
  }

  const fmtNum = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

  /* ---------- Notebook ---------- */
  function notebook(user, panel) {
    const ui = K.ui;
    const { esc, subjectOptions, confirmTwice } = K.kit;
    const subjects = ui.selectedSubjects(user.profile);
    const notes = T.notesOf();
    if (!notes.find((n) => n.id === openNote)) openNote = notes[0] ? notes[0].id : null;
    const note = notes.find((n) => n.id === openNote);
    const when = (ts) => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

    panel.innerHTML = `
      <div class="nb">
        <aside class="nb-side" aria-label="Notebook pages">
          <button type="button" class="btn nb-new" data-new>New page</button>
          ${notes.length ? `
            <ul class="nb-list">
              ${notes.map((n) => `
                <li><button type="button" class="nb-item" aria-current="${n.id === openNote}" data-open="${esc(n.id)}">
                  <span class="nb-item-title">${esc(n.title || 'Untitled page')}</span>
                  <span class="nb-item-meta">${n.subject ? `${esc(ui.subjectName(n.subject))}, ` : ''}${esc(when(n.updated))}</span>
                </button></li>`).join('')}
            </ul>` : ''}
        </aside>
        <section class="panel nb-page">
          ${note ? `
            <label class="sr-only" for="nb-title">Page title</label>
            <input class="nb-title" id="nb-title" maxlength="120" placeholder="Untitled page" value="${esc(note.title)}">
            <div class="nb-bar">
              <label class="nb-subject"><span>Subject</span>
                <select class="f-input" name="subject">${subjectOptions(subjects, note.subject)}</select>
              </label>
              <span class="nb-saved" role="status">Saved</span>
              <button type="button" class="btn btn-small btn-ghost btn-danger" data-del-note>Delete page</button>
            </div>
            <label class="sr-only" for="nb-body">Notes</label>
            <textarea class="nb-body" id="nb-body" maxlength="20000" placeholder="Write anything: formulas to learn, mistakes to avoid, questions for your teacher.">${esc(note.body)}</textarea>` : `
            <div class="empty-panel">
              <p class="empty-title">Your notebook is empty</p>
              <p>Pages save as you type and stay on this device. Use them for formulas to learn, mistakes to avoid or questions for your teacher.</p>
            </div>`}
        </section>
      </div>`;

    panel.querySelector('[data-new]').addEventListener('click', () => {
      const n = T.addNote(null);
      openNote = n.id;
      ui.render();
      ui.app.querySelector('#nb-title').focus();
    });
    panel.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
      openNote = b.dataset.open;
      ui.render();
      const again = ui.app.querySelector(`[data-open="${CSS.escape(openNote)}"]`);
      if (again) again.focus({ preventScroll: true });
    }));
    if (!note) return;

    const title = panel.querySelector('#nb-title');
    const body = panel.querySelector('#nb-body');
    const subject = panel.querySelector('.nb-bar select');
    const saved = panel.querySelector('.nb-saved');
    const item = panel.querySelector(`[data-open="${CSS.escape(note.id)}"] .nb-item-title`);
    let timer = 0;
    const saveNow = () => {
      clearTimeout(timer);
      timer = 0;
      T.saveNote(note.id, { title: title.value, body: body.value, subject: subject.value });
      saved.textContent = 'Saved';
    };
    const save = () => {
      clearTimeout(timer);
      saved.textContent = 'Saving';
      timer = setTimeout(saveNow, 350);
    };
    flushNote = () => { if (timer) saveNow(); };
    title.addEventListener('input', () => { if (item) item.textContent = title.value || 'Untitled page'; save(); });
    body.addEventListener('input', save);
    subject.addEventListener('change', save);

    panel.querySelector('[data-del-note]').addEventListener('click', (e) => {
      confirmTwice(e.currentTarget, 'Press again to delete', () => {
        clearTimeout(timer);
        timer = 0;
        T.removeNote(note.id);
        openNote = null;
        ui.render();
        ui.toast('Page deleted.');
      });
    });
  }
})(window.StudyApp);
