/* =========================================================================
   Deckademy: the parent and teacher view
     #parent   sign in or create a parent or teacher account
     #watch    the students who share with this account, read only:
               - studying now (live, from the Timer)
               - today, last 7 days, streak, topics, quizzes, tests
               - study habit charts (js/habits.js)
               - the latest Timer sittings
               - predicted grades (js/predict.js) and weak spots (js/weakness.js)
               - what is coming up and what is overdue in their calendar
               - an AI report written for the parent or teacher (Gemini)
               A teacher (or anyone with more than one student) also gets a
               class table at the top.
   Accounts and sharing: js/guard.js.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  let pick = null;                    // the student on show
  let reports = {};                   // AI report per student id: { text, at }
  let busyReport = null;
  let liveTimer = null;
  let authTab = 'login';

  const goalOf = (r) => Object.assign({}, T.DEFAULTS, r.deck.settings).goal;
  const ago = (ts) => {
    if (!ts) return 'not yet';
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 2) return 'just now';
    if (m < 60) return `${m} minutes ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24);
    return `${d} day${d === 1 ? '' : 's'} ago`;
  };

  /* ---------- Sign in (#parent) ---------- */
  function fieldHTML(id, label, type, auto, hint) {
    return `
      <div class="field" data-field="${id}">
        <label for="g-${id}">${label}</label>
        ${hint ? `<p class="hint" id="gh-${id}">${hint}</p>` : ''}
        <div class="input-wrap"><input id="g-${id}" name="${id}" type="${type}" autocomplete="${auto}" ${type === 'text' ? 'autocapitalize="off" spellcheck="false"' : ''} aria-describedby="${hint ? `gh-${id} ` : ''}ge-${id}"></div>
        <p class="error" id="ge-${id}" hidden></p>
      </div>`;
  }
  function showErr(form, field, msg) {
    form.querySelectorAll('.error').forEach((e) => { e.hidden = true; e.textContent = ''; });
    form.querySelectorAll('input').forEach((i) => i.removeAttribute('aria-invalid'));
    const box = field && form.querySelector(`#ge-${field}`);
    if (box) {
      box.textContent = msg; box.hidden = false;
      const input = form.querySelector(`#g-${field}`);
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    } else {
      const f = form.querySelector('.form-error');
      f.textContent = msg; f.hidden = !msg;
    }
  }

  K.pages.parent = function () {
    const ui = K.ui;
    ui.app.innerHTML = ui.topbar(null) + `
      <main class="page auth enter">
        <section class="panel auth-panel">
          <h1 tabindex="-1">Parents and teachers</h1>
          <p class="lede">See how a student is doing: their study time, Timer sittings, charts, tests, predicted grades and weak spots. The student shares with you using a code from their Settings. You can look, never change anything.</p>
          <div class="subnav inner" role="tablist" aria-label="Sign in or create an account">
            <button type="button" class="subtab" role="tab" aria-selected="${authTab === 'login'}" data-auth-tab="login">Log in</button>
            <button type="button" class="subtab" role="tab" aria-selected="${authTab === 'register'}" data-auth-tab="register">Create an account</button>
          </div>
          ${authTab === 'login' ? `
            <form id="g-login" novalidate>
              ${fieldHTML('name', 'Username', 'text', 'username')}
              ${fieldHTML('password', 'Password', 'password', 'current-password')}
              <p class="form-error" role="alert" hidden></p>
              <button type="submit" class="btn btn-primary">Log in</button>
            </form>` : `
            <form id="g-register" novalidate>
              <fieldset class="g-roles">
                <legend class="f-label">I am a</legend>
                <label class="g-role"><input type="radio" name="role" value="parent" checked><span>Parent or guardian</span></label>
                <label class="g-role"><input type="radio" name="role" value="teacher"><span>Teacher</span></label>
              </fieldset>
              ${fieldHTML('name', 'Username', 'text', 'username', 'Not your real name. 3 to 16 letters, numbers or underscores.')}
              ${fieldHTML('password', 'Password', 'password', 'new-password', 'At least 6 characters.')}
              <p class="form-error" role="alert" hidden></p>
              <button type="submit" class="btn btn-primary">Create account</button>
            </form>`}
          <p class="switch">A student? <a class="link" href="#login">Log in on the main page</a></p>
          <p class="switch"><a class="link" href="#about">About Deckademy and its AI</a></p>
          <p class="privacy">Parent and teacher accounts are separate from student accounts. Passwords are saved as a scrambled SHA-256 code.</p>
        </section>
      </main>`;
    const main = ui.app.querySelector('main');
    main.querySelectorAll('[data-auth-tab]').forEach((b) => b.addEventListener('click', () => { authTab = b.dataset.authTab; K.pages.parent(); main.ownerDocument.querySelector(`[data-auth-tab="${authTab}"]`).focus(); }));
    const form = main.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.name.value.trim();
      const pw = form.password.value;
      if (!name) return showErr(form, 'name', 'Enter a username.');
      if (!pw) return showErr(form, 'password', 'Enter a password.');
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      const res = authTab === 'login' ? await K.guard.login(name, pw) : await K.guard.register(name, pw, form.role.value);
      btn.disabled = false;
      if (!res.ok) return showErr(form, res.field || (/password|characters/i.test(res.error) ? 'password' : /username|letters/i.test(res.error) ? 'name' : null), res.error);
      pick = null;
      reports = {};
      location.hash = '#watch';
    });
  };

  /* ---------- The view (#watch) ---------- */
  K.pages.watch = function () {
    const ui = K.ui;
    const g = K.guard.me();
    const { head } = K.kit;
    ui.app.innerHTML = ui.topbar(null) + `
      <main class="page enter watch-page">
        ${head(`${g.roleName} view`, g.role === 'teacher' ? 'Your students\' study time, focus sittings, grades and weak spots. Read only.' : 'How your child is doing: study time, focus sittings, grades and weak spots. Read only.', '', '')}
        <section class="panel wt-link" aria-labelledby="wt-link-h" data-part="link">${linkHTML(g)}</section>
        <div data-part="students"><p class="hint" role="status">Loading…</p></div>
      </main>`;
    const main = ui.app.querySelector('main');
    wire(main);
    K.guard.refreshMe().then(() => drawStudents(main, true));
    clearInterval(liveTimer);
    liveTimer = setInterval(() => {                    // "studying now" minutes, without reloading
      if (!document.contains(main)) return clearInterval(liveTimer);
      main.querySelectorAll('[data-live-for]').forEach((el) => {
        const got = K.guard.fresh(el.dataset.liveFor);
        if (got && got.record) el.innerHTML = liveHTML(got.record);
      });
    }, 30000);
  };

  function linkHTML(g) {
    const has = g.students.length > 0;
    return `
      <details class="wt-add"${has ? '' : ' open'}>
        <summary><h2 class="set-h" id="wt-link-h">Add a student</h2></summary>
        <p class="hint">Ask the student for their username and the 6 letter code in their Settings, under Parents and teachers.</p>
        <form class="wt-form" data-link-form novalidate>
          ${fieldHTML('student', 'Student\'s username', 'text', 'off')}
          ${fieldHTML('code', 'Code', 'text', 'off')}
          <p class="form-error" role="alert" hidden></p>
          <button type="submit" class="btn btn-primary">Add student</button>
        </form>
      </details>`;
  }

  async function drawStudents(main, force) {
    const box = main.querySelector('[data-part="students"]');
    if (!box) return;
    const g = K.guard.me();
    if (!g) return;
    if (!g.students.length) {
      box.innerHTML = '<section class="panel"><p class="empty">No students yet. Add one above with their username and code.</p></section>';
      return;
    }
    const list = await Promise.all(g.students.map((id) => K.guard.load(id, force)));
    if (!document.contains(box)) return;
    const ok = list.filter((s) => s.record);
    if (!pick || !list.some((s) => s.id === pick)) pick = (ok[0] || list[0]).id;
    const showTable = g.role === 'teacher' || list.length > 1;
    const st = list.find((s) => s.id === pick);
    const y = window.scrollY;
    box.innerHTML = `
      ${showTable ? `<section class="panel" aria-labelledby="wt-class-h">${classHTML(list)}</section>` : ''}
      <div data-part="student">${studentHTML(st)}</div>`;
    window.scrollTo(0, y);
    K.pages.tips(box);
  }

  function classHTML(list) {
    const { esc } = K.kit;
    return `
      <h2 class="set-h" id="wt-class-h">${K.guard.me().role === 'teacher' ? 'Your class' : 'Your students'}</h2>
      <div class="wt-table-wrap">
        <table class="wt-table">
          <thead><tr><th scope="col">Student</th><th scope="col">Now</th><th scope="col">Today</th><th scope="col">Last 7 days</th><th scope="col">Streak</th><th scope="col">Predicted</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead>
          <tbody>${list.map((s) => {
            if (!s.record) return `<tr><th scope="row">${esc(s.name || s.id)}</th><td colspan="5" class="hint">${s.removed ? 'Stopped sharing' : 'Not available'}</td><td></td></tr>`;
            const r = s.record;
            const live = T.sitting(r);
            const wk = last7(r);
            const preds = K.predict.all({ record: r });
            return `
              <tr class="${s.id === pick ? 'is-on' : ''}">
                <th scope="row">${esc(s.name)}</th>
                <td>${live && !live.paused ? `<span class="wt-dot" aria-hidden="true"></span>${esc(T.subjectName(live.subjectId, r))}` : esc(ago(r.lastSeen))}</td>
                <td>${T.fmtDur(T.daySplit(T.dayKey(), r).total)}</td>
                <td>${T.fmtDur(wk)}</td>
                <td>${T.streak(r).current}</td>
                <td>${preds.length ? esc(preds.map((p) => `${p.subject} ${p.grade}`).join(', ')) : '<span class="hint">No tests</span>'}</td>
                <td><button type="button" class="btn btn-small${s.id === pick ? '' : ' btn-quiet'}" data-pick="${esc(s.id)}" aria-pressed="${s.id === pick}">Open</button></td>
              </tr>`;
          }).join('')}</tbody>
        </table>
      </div>`;
  }

  const last7 = (r) => { let n = 0; for (let i = 0; i < 7; i++) n += T.daySplit(T.shiftDay(T.dayKey(), -i), r).total; return n; };

  function liveHTML(r) {
    const { esc } = K.kit;
    const live = T.sitting(r);
    if (live) {
      return `<span class="wt-now${live.paused ? ' is-paused' : ''}"><span class="wt-dot" aria-hidden="true"></span>${live.paused ? 'Paused' : 'Studying now'}: ${esc(T.subjectName(live.subjectId, r))}, ${esc(T.MODES[live.mode].toLowerCase())}, ${T.fmtDur(Math.round(live.ms / 60000))} so far</span>`;
    }
    return `<span class="wt-now is-off">Not studying now. Last active ${esc(ago(r.lastSeen))}.</span>`;
  }

  function studentHTML(s) {
    const { esc, stat, niceDay } = K.kit;
    if (!s) return '';
    if (!s.record) {
      return `<section class="panel"><h2 class="set-h">${esc(s.name || s.id)}</h2>
        <p>${s.removed ? 'This student stopped sharing with you. Ask them for a new code if that was a mistake.' : 'This student could not be loaded. Check the internet connection.'}</p>
        <button type="button" class="btn btn-small btn-ghost btn-danger" data-unlink="${esc(s.id)}">Remove from my list</button></section>`;
    }
    const r = s.record;
    const p = r.deck.profile;
    const C = K.curriculum;
    const board = p.board && C.board(p.board);
    const level = p.board && p.level && C.level(p.board, p.level);
    const goal = goalOf(r);
    const today = T.daySplit(T.dayKey(), r);
    const streak = T.streak(r);
    const tests = T.testsOf(r);
    const avg = T.testStats(tests, p.board || 'cie');
    const scores = r.deck.scores || {};
    const qKeys = Object.keys(scores).filter((k) => !k.endsWith('#hard'));
    const hKeys = Object.keys(scores).filter((k) => k.endsWith('#hard'));
    const qAvg = qKeys.length ? Math.round(qKeys.reduce((a, k) => a + scores[k].best / scores[k].total, 0) / qKeys.length * 100) : null;
    const hAvg = hKeys.length ? Math.round(hKeys.reduce((a, k) => a + scores[k].best / scores[k].total, 0) / hKeys.length * 100) : null;
    const ticks = Object.keys(r.deck.ticks || {}).length;
    const sessions = T.sessionsOf(r).slice(0, 8);
    const preds = K.predict.all({ record: r });
    const weak = K.weakness.top(6, undefined, r);
    const dayNow = T.dayKey();
    const soon = T.tasksOf(r).filter((t) => t.date && t.date >= dayNow && t.date <= T.shiftDay(dayNow, 7) && T.stateOf(t) === 'upcoming').sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 8);
    const overdue = T.tasksOf(r).filter((t) => ['pending', 'ask'].includes(T.stateOf(t)));
    const rep = reports[s.id];
    return `
      <section class="panel wt-student" aria-labelledby="wt-name">
        <div class="wt-top">
          <div>
            <h2 class="wt-name" id="wt-name">${esc(s.name)}</h2>
            <p class="hint">${esc([board && board.name, level && level.name, p.subjects && p.subjects.length ? `${p.subjects.length} subjects` : ''].filter(Boolean).join(', '))}</p>
          </div>
          <p class="wt-live" data-live-for="${esc(s.id)}" aria-live="polite">${liveHTML(r)}</p>
        </div>
        <div class="stat-row wt-stats">
          ${stat('Today', T.fmtDur(today.total), `Goal ${T.fmtDur(goal)}`)}
          ${stat('Last 7 days', T.fmtDur(last7(r)), `${T.fmtDur(today.deep)} deep focus today`)}
          ${stat('Day streak', String(streak.current), `Best ${streak.best}`)}
          ${stat('Topics done', String(ticks), 'Ticked in My Learning')}
          ${stat('Quizzes', qAvg == null ? 'None yet' : `${qAvg}%`, hAvg == null ? `${qKeys.length} topics quizzed` : `Hard mode ${hAvg}%`)}
          ${stat('Tests', tests.length ? `${avg.average}%` : 'None yet', tests.length ? `${tests.length} tests, grade ${T.gradeFor(avg.average, p.board || 'cie')}` : '')}
        </div>
      </section>

      <section class="panel wt-ai" aria-labelledby="wt-ai-h">
        <div class="ws-top">
          <h2 class="set-h" id="wt-ai-h">AI report</h2>
          <button type="button" class="btn btn-small" data-report="${esc(s.id)}"${busyReport ? ' disabled' : ''}>${busyReport === s.id ? 'Writing…' : rep ? 'Write it again' : 'Write a report'}</button>
        </div>
        ${rep ? `<div class="ws-plan">${K.aiChat ? K.aiChat._richText(rep.text) : esc(rep.text)}<p class="ai-note">${esc(K.ai.NOTE)}</p></div>`
          : '<p class="hint">Gemini reads the numbers on this page (habits, grades, weak spots, deadlines) and writes a short summary with ways you can help.</p>'}
      </section>

      <section class="panel hb-panel" aria-labelledby="w-hb-title">${K.habits.html(r, goal, { id: 'w-hb', title: 'Study habits' })}</section>

      <div class="prog-two wt-two">
        <section class="panel" aria-labelledby="wt-focus-h">
          <h2 class="set-h" id="wt-focus-h">Timer sittings</h2>
          ${sessions.length ? `<ul class="wt-list">${sessions.map((x) => `
            <li><span><strong>${esc(T.subjectName(x.subjectId, r))}</strong> <span class="hint">${esc(T.MODES[x.mode] || '')}</span></span><span>${T.fmtDur(x.minutes)}</span><span class="hint">${esc(niceDay(x.day, false))}</span></li>`).join('')}</ul>` : '<p class="hint">No sittings yet.</p>'}
        </section>
        <section class="panel" aria-labelledby="wt-cal-h">
          <h2 class="set-h" id="wt-cal-h">Coming up</h2>
          ${overdue.length ? `<p class="wt-warn">${overdue.length} task${overdue.length === 1 ? '' : 's'} not done on time.</p>` : ''}
          ${soon.length ? `<ul class="wt-list">${soon.map((t) => `
            <li><span><strong>${esc(t.title)}</strong> <span class="hint">${esc(T.kindOf(t))}</span></span><span class="hint">${esc(niceDay(t.date, false))}, ${esc(T.fmtTime(t.start))}</span></li>`).join('')}</ul>` : '<p class="hint">Nothing in the next 7 days.</p>'}
        </section>
      </div>

      <section class="panel" aria-labelledby="pg-w-h">
        <h2 class="set-h" id="pg-w-h">Predicted grades</h2>
        ${preds.length ? `<div class="pg-grid">${K.pages.ai.cards(preds)}</div><p class="hint">A formula from the student's tests, not AI. The student's AI Helper screen explains it.</p>` : '<p class="hint">No tests saved yet.</p>'}
      </section>

      <div class="prog-two wt-two">
        <section class="panel" aria-labelledby="wt-weak-h">
          <h2 class="set-h" id="wt-weak-h">Weak spots</h2>
          ${weak.length ? `<ol class="wt-weak">${weak.map((w) => `
            <li><strong>${esc(w.type)}</strong><span class="hint">${esc(w.subject)}, ${esc(w.topic)}. ${w.lossRate}% of marks lost${w.cause ? `, mostly ${esc(w.cause)}` : ''}.</span></li>`).join('')}</ol>` : '<p class="hint">None yet. They appear once the student\'s papers are read by the AI.</p>'}
        </section>
        <section class="panel" aria-labelledby="wt-tests-h">
          <h2 class="set-h" id="wt-tests-h">Latest tests</h2>
          ${tests.length ? `<ul class="wt-list">${tests.slice(0, 6).map((t) => `
            <li><span><strong>${esc(T.testTitle(t))}</strong> <span class="hint">${esc(t.subject)}</span></span><span>${t.score}/${t.outOf}, ${T.gradeFor(T.pctOf(t), p.board || 'cie')}</span><span class="hint">${esc(niceDay(T.testDay(t), false))}</span></li>`).join('')}</ul>` : '<p class="hint">No tests yet.</p>'}
        </section>
      </div>

      <p class="wt-remove"><button type="button" class="btn btn-small btn-ghost btn-danger" data-unlink="${esc(s.id)}">Stop viewing ${esc(s.name)}</button></p>`;
  }

  /* The AI report: Gemini reads the same numbers the page shows */
  async function report(id) {
    const s = await K.guard.load(id);
    if (!s.record) return;
    const r = s.record;
    const g = K.guard.me();
    const goal = goalOf(r);
    const hab = K.habits.summary(r, goal);
    const preds = K.predict.all({ record: r });
    const weak = K.weakness.top(6, undefined, r);
    const tests = T.testsOf(r).slice(0, 6);
    const dayNow = T.dayKey();
    const soon = T.tasksOf(r).filter((t) => t.date && t.date >= dayNow && t.date <= T.shiftDay(dayNow, 7) && T.stateOf(t) === 'upcoming');
    const overdue = T.tasksOf(r).filter((t) => ['pending', 'ask'].includes(T.stateOf(t)));
    const facts = [
      `Student: ${s.name}. Daily goal ${T.fmtDur(goal)}. Streak ${T.streak(r).current} days.`,
      `Habits: ${hab.text}`,
      preds.length ? `Predicted grades: ${preds.map((p) => `${p.subject} ${p.grade} (${p.pct}% give or take ${p.band}; ${K.predict.explain(p)})`).join('; ')}.` : 'No tests saved yet.',
      tests.length ? `Latest tests: ${tests.map((t) => `${T.testTitle(t)} (${t.subject}) ${T.pctOf(t)}%`).join('; ')}.` : '',
      weak.length ? `Weakest kinds of question: ${weak.map((w) => `${w.subject} ${w.topic}: ${w.type}, ${w.lossRate}% lost${w.cause ? `, mostly ${w.cause}` : ''}`).join('; ')}.` : 'No weak spots read yet.',
      `Calendar: ${soon.length} item(s) in the next 7 days, ${overdue.length} task(s) not done on time.`
    ].filter(Boolean).join('\n');
    const res = await K.ai.call('chat', {
      tier: 'quick',
      system: `You write short, kind, practical progress notes about one secondary school student for their ${g.role === 'teacher' ? 'teacher' : 'parent'}. Use only the facts given. No medical or mental health advice. Plain text, no tables.`,
      contents: [{ role: 'user', parts: [{ text: `${facts}\n\nWrite: one line on how they are doing overall; what is going well (one or two points); what to watch (one or two points, naming the specific kinds of question if given); and two or three specific, gentle ways I can help this week. Under 180 words.` }] }]
    });
    return res;
  }

  function wire(main) {
    main.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-link-form]');
      if (!form) return;
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      const res = await K.guard.link(form.student.value.trim(), form.code.value);
      btn.disabled = false;
      if (!res.ok) return showErr(form, res.field || null, res.error);
      pick = res.id;
      K.ui.toast(`Added ${res.name}.`);
      main.querySelector('[data-part="link"]').innerHTML = linkHTML(K.guard.me());
      drawStudents(main, true);
    });
    main.addEventListener('click', async (e) => {
      const pb = e.target.closest('[data-pick]');
      if (pb) { pick = pb.dataset.pick; drawStudents(main); const f = main.querySelector('#wt-name'); if (f) { f.tabIndex = -1; f.focus(); } return; }
      const un = e.target.closest('[data-unlink]');
      if (un) return K.kit.confirmTwice(un, 'Press again', async () => {
        await K.guard.unlink(un.dataset.unlink);
        pick = null;
        main.querySelector('[data-part="link"]').innerHTML = linkHTML(K.guard.me());
        drawStudents(main);
        K.ui.toast('Removed.');
      });
      const rb = e.target.closest('[data-report]');
      if (rb && !busyReport) {
        busyReport = rb.dataset.report;
        drawStudents(main);
        const res = await report(busyReport);
        if (res && res.ok) reports[busyReport] = { text: K.ai.textOf(res.content), at: Date.now() };
        else if (res) K.ui.toast(res.error);
        busyReport = null;
        drawStudents(main);
      }
    });
  }

  // A student's record changed (their timer started, a test was saved): redraw
  K.cloud.on((key) => {
    const g = K.guard && K.guard.me();
    if (!g || !key.startsWith('u:') || document.body.dataset.screen !== 'watch') return;
    const id = key.slice(2);
    if (!g.students.includes(id)) return;
    K.guard.fresh(id);
    const main = K.ui.app.querySelector('main.watch-page');
    const typing = document.activeElement && main && main.contains(document.activeElement) && document.activeElement.matches('input, textarea');
    if (main && !typing) drawStudents(main);
  });
})(window.StudyApp);
