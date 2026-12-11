/* =========================================================================
   Deckademy: Focus Mode (#focus)
   Ported from the AS Progress timer:
     The pod     start a sitting on one subject, flip between Deep focus and
                 At the desk while it runs, then stop to save it. Each mode
                 is saved as its own session. The pod is liquid glass.
     Log         type in a session done away from the app.
     Recent      the latest sessions, each can be deleted.
   While a sitting runs, js/timer.js keeps a small timer on every other
   screen and can pop it out into its own window.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const QUICK = [30, 60, 90, 120, 180];
  let lastSubject = '';

  K.pages.focus = function (user) {
    const ui = K.ui;
    const { esc, head, seg, stat, confirmTwice, fieldErrors, niceDay } = K.kit;
    const t = K.store.record();
    const subjects = T.subjects(t);                 // the AS Progress subjects on this account
    const canLog = user.perms.log !== false;
    const options = (selected) => subjects.map((s) => `<option value="${esc(s.id)}"${s.id === selected ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
    const set = T.settings();
    const live = T.sitting(t);
    const today = T.daySplit(T.dayKey(), t);
    const st = T.streak(t);
    const modes = Object.entries(T.MODES).map(([value, label]) => ({ value, label }));
    const name = (id) => T.subjectName(id, t);
    const dot = (id) => { const k = T.deckKeyFor(name(id)); return `<span class="dot" style="--c:${k ? ui.look(k).c : '#ECE8D6'}" aria-hidden="true"></span>`; };

    const pod = !canLog ? `
      <p class="pod-note">Logging sessions is switched off for your account in AS Progress. Ask the AS Progress admin to turn it on.</p>` : !subjects.length ? `
      <p class="pod-note">Your account has no subjects yet. Save your deck in My Subjects and they are added here and in AS Progress.</p>` : live ? `
      <p class="pod-sub">${dot(live.subjectId)}${esc(name(live.subjectId))}</p>
      <p class="pod-clock" data-live-clock aria-hidden="true">${T.clock(live.ms)}</p>
      <p class="pod-split" data-live-split>${esc(splitText(live))}</p>
      <div class="pod-mode">
        <p class="f-label" id="mode-now">Mode</p>
        ${seg('livemode', modes, live.mode, 'Mode for this sitting')}
      </div>
      <div class="pod-actions">
        <button type="button" class="btn btn-primary" data-stop>Stop and save</button>
        <button type="button" class="btn btn-ghost" data-popout>Pop out timer</button>
        <button type="button" class="btn btn-ghost btn-danger" data-discard>Discard</button>
      </div>` : `
      <form class="pod-start" novalidate>
        <div>
          <label class="f-label" for="pod-subject">Subject</label>
          <select class="f-input" id="pod-subject" name="subject">${options(lastSubject)}</select>
        </div>
        <div>
          <p class="f-label">Mode</p>
          ${seg('mode', modes, 'deep', 'Mode to start in')}
          <p class="hint pod-hint">Deep focus is phone away, one task. At the desk is everything else: reading round, sorting notes, tidying up. You can flip while it runs.</p>
        </div>
        <button type="submit" class="btn btn-primary pod-go">Start the timer</button>
      </form>`;

    const sessions = T.sessionsOf(t).slice(0, 15);

    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter focus-page">
        ${head('Focus Mode', 'Time a sitting, flip between deep focus and desk time, and every minute counts towards your streak.')}

        <div class="stat-row">
          ${stat('Deep focus today', T.fmtDur(today.deep), '', 'data-live-stat="deep"')}
          ${stat('At the desk today', T.fmtDur(today.desk), '', 'data-live-stat="desk"')}
          ${stat('Total today', T.fmtDur(today.total), `Goal ${T.fmtDur(set.goal)}`, 'data-live-stat="total"')}
          ${stat('Day streak', String(st.current), `Best ${st.best}`)}
        </div>

        <div class="focus-grid">
          <section class="pod glass${live ? ' is-running' : ''}" aria-labelledby="pod-title" data-mode="${live ? live.mode : ''}">
            <span class="lg-surface" aria-hidden="true"></span>
            <h2 class="pod-title" id="pod-title">${live ? (live.mode === 'deep' ? 'Deep focus' : 'At the desk') : 'Start a sitting'}</h2>
            ${pod}
            <p class="sr-only" role="status" data-pod-status></p>
          </section>

          <section class="panel log-panel" aria-labelledby="log-title"${canLog && subjects.length ? '' : ' hidden'}>
            <h2 class="set-h" id="log-title">Log a session by hand</h2>
            <p class="hint">For study done away from the app. It shows in AS Progress too.</p>
            <form class="log-form" novalidate>
              <div>
                <label class="f-label" for="log-subject">Subject</label>
                <select class="f-input" id="log-subject" name="subject">${options(lastSubject)}</select>
              </div>
              <div>
                <p class="f-label" id="len-label">How long</p>
                ${seg('quick', QUICK.map((m) => ({ value: m, label: T.fmtDur(m) })), 60, 'Quick lengths')}
                <div class="hm">
                  <label><span class="sr-only">Hours</span><input class="f-input" type="number" name="hours" min="0" max="16" inputmode="numeric" value="1"><span aria-hidden="true">h</span></label>
                  <label><span class="sr-only">Minutes</span><input class="f-input" type="number" name="mins" min="0" max="59" step="5" inputmode="numeric" value="0"><span aria-hidden="true">m</span></label>
                </div>
                <p class="f-err" data-err="minutes" hidden></p>
              </div>
              <div>
                <p class="f-label">Mode</p>
                ${seg('logmode', modes, 'deep', 'Mode')}
              </div>
              <div class="log-two">
                <div>
                  <label class="f-label" for="log-day">Day</label>
                  <input class="f-input" type="date" id="log-day" name="day" value="${T.dayKey()}" max="${T.dayKey()}">
                  <p class="f-err" data-err="day" hidden></p>
                </div>
                <div>
                  <label class="f-label" for="log-note">Note <span class="opt">(optional)</span></label>
                  <input class="f-input" id="log-note" name="note" maxlength="200" placeholder="e.g. past paper 2 questions">
                </div>
              </div>
              <button type="submit" class="btn">Save session</button>
            </form>
          </section>
        </div>

        <section class="panel recent" aria-labelledby="recent-title">
          <h2 class="set-h" id="recent-title">Recent sessions</h2>
          ${sessions.length ? `
            <ul class="recent-list">
              ${sessions.map((s) => `
                <li class="recent-row">
                  ${dot(s.subjectId)}
                  <span class="recent-main">
                    <span class="recent-name">${esc(name(s.subjectId))}</span>
                    <span class="recent-meta">${esc(T.MODES[s.mode] || T.MODES.deep)}${s.note ? `. ${esc(s.note)}` : ''}</span>
                  </span>
                  <span class="recent-len">${T.fmtDur(s.minutes)}</span>
                  <span class="recent-day">${esc(s.day === T.dayKey() ? 'Today' : niceDay(s.day))}</span>
                  ${canLog ? `<button type="button" class="btn btn-small btn-ghost btn-danger" data-del="${esc(s.id)}" aria-label="Delete ${esc(T.fmtDur(s.minutes))} of ${esc(name(s.subjectId))} on ${esc(niceDay(s.day))}">Delete</button>` : ''}
                </li>`).join('')}
            </ul>` : '<p class="empty">No sessions yet. Start the timer or log one by hand.</p>'}
        </section>
      </main>`;

    const main = ui.app.querySelector('main');
    const status = main.querySelector('[data-pod-status]');

    // Start
    const startForm = main.querySelector('.pod-start');
    if (startForm) startForm.addEventListener('submit', (e) => {
      e.preventDefault();
      lastSubject = startForm.subject.value;
      T.start(startForm.subject.value, startForm.querySelector('input[name="mode"]:checked').value);
      ui.render();
      const stop = ui.app.querySelector('[data-stop]');
      if (stop) stop.focus({ preventScroll: true });
    });

    // Running
    const modeSeg = main.querySelector('[data-seg="livemode"]');
    if (modeSeg) modeSeg.addEventListener('change', (e) => {
      T.switchMode(e.target.value);
      const pod = main.querySelector('.pod');
      pod.dataset.mode = e.target.value;
      main.querySelector('.pod-title').textContent = T.MODES[e.target.value];
      status.textContent = `Switched to ${T.MODES[e.target.value].toLowerCase()}.`;
    });
    const stopBtn = main.querySelector('[data-stop]');
    if (stopBtn) stopBtn.addEventListener('click', () => {
      const res = T.stop();
      ui.render();
      ui.toast(savedText(res, (id) => T.subjectName(id)));
    });
    const popBtn = main.querySelector('[data-popout]');
    if (popBtn) popBtn.addEventListener('click', () => K.timer.popout());
    const discardBtn = main.querySelector('[data-discard]');
    if (discardBtn) discardBtn.addEventListener('click', () => confirmTwice(discardBtn, 'Press again to discard', () => {
      T.discard();
      ui.render();
      ui.toast('Sitting discarded. Nothing was saved.');
    }));

    // Log by hand: quick lengths fill the hours and minutes
    const log = main.querySelector('.log-form');
    log.querySelector('[data-seg="quick"]').addEventListener('change', (e) => {
      const m = Number(e.target.value);
      log.hours.value = Math.floor(m / 60);
      log.mins.value = m % 60;
    });
    log.addEventListener('input', (e) => {
      if (e.target.name !== 'hours' && e.target.name !== 'mins') return;
      const m = (Number(log.hours.value) || 0) * 60 + (Number(log.mins.value) || 0);
      log.querySelectorAll('input[name="quick"]').forEach((r) => { r.checked = Number(r.value) === m; });
    });
    log.addEventListener('submit', (e) => {
      e.preventDefault();
      const minutes = (Number(log.hours.value) || 0) * 60 + (Number(log.mins.value) || 0);
      const res = T.addSession({
        subjectId: log.subject.value,
        minutes,
        mode: log.querySelector('input[name="logmode"]:checked').value,
        day: log.day.value,
        note: log.note.value
      });
      if (!res.ok) return fieldErrors(log, { [res.field]: res.error });
      lastSubject = log.subject.value;
      ui.render();
      ui.toast(`Saved ${T.fmtDur(res.minutes)} of ${T.subjectName(log.subject.value)}${res.day === T.dayKey() ? '' : ` on ${niceDay(res.day)}`}.`);
    });

    // Delete a session
    main.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', () => {
      confirmTwice(btn, 'Press again', () => {
        T.removeSession(btn.dataset.del);
        ui.render();
        ui.toast('Session deleted.');
      });
    }));
  };

  function splitText(live) {
    const deep = Math.floor(live.deep / 6e4);
    const desk = Math.floor(live.desk / 6e4);
    return `${T.fmtDur(deep)} deep focus, ${T.fmtDur(desk)} at the desk`;
  }

  function savedText(res, name) {
    if (!res) return 'No sitting was running.';
    if (!res.saved) return 'Under a minute, so nothing was saved.';
    const parts = [];
    if (res.deep) parts.push(`${T.fmtDur(res.deep)} of deep focus`);
    if (res.desk) parts.push(`${T.fmtDur(res.desk)} at the desk`);
    return `Saved ${parts.join(' and ')} on ${name(res.subjectId)}.`;
  }

  K.pages.focusText = { splitText, savedText };
})(window.StudyApp);
