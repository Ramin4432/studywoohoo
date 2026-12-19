/* =========================================================================
   Deckademy: big screen
   -------------------------------------------------------------------------
   While a sitting runs, "Big screen" fills the screen: the clock inside a
   ring that fills (in the subject's colour) towards the daily goal, the time
   of day, and today's plan from My Calendar with the next item picked out.
   It goes full screen where the browser allows. Pause, flip the mode or stop
   from here; Esc or "Leave big screen" goes back.
   The clock is moved on by js/timer.js like every other clock in the app.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON = {
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true" class="is-fill"><path d="M8 5l11 7-11 7z"/></svg>',
    flip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true" class="is-fill"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>'
  };
  const R = 52, LEN = 2 * Math.PI * R;

  let root = null;
  let opener = null;
  let sig = '';

  function open(from) {
    if (root || !T.sitting()) return;
    opener = from || document.activeElement;
    root = document.createElement('div');
    root.className = 'big';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Big screen timer');
    root.innerHTML = `
      <div class="big-top">
        <p class="big-chip"><i class="big-dot" aria-hidden="true"></i><span data-big="sub"></span></p>
        <p class="big-wall" data-wall-clock aria-hidden="true"></p>
        <button type="button" class="btn btn-ghost btn-small" data-big-act="leave">Leave big screen</button>
      </div>
      <div class="big-body">
        <div class="big-mid">
          <div class="big-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle class="ring-track" cx="60" cy="60" r="${R}"/>
              <circle class="ring-fill" data-live-ring cx="60" cy="60" r="${R}" stroke-dasharray="${LEN.toFixed(1)}" stroke-dashoffset="${LEN.toFixed(1)}" transform="rotate(-90 60 60)"/>
            </svg>
            <div class="big-ring-in">
              <p class="big-mode" data-big="mode"></p>
              <p class="big-clock" data-live-clock role="timer" aria-live="off"></p>
              <p class="big-split" data-live-split></p>
              <p class="big-today" data-live-today></p>
            </div>
          </div>
          <div class="big-acts" data-big="acts"></div>
        </div>
        <section class="big-tasks" aria-labelledby="big-tasks-h">
          <div class="big-tasks-head"><h2 class="big-h" id="big-tasks-h">Today's plan</h2><p class="big-count" data-big="count"></p></div>
          <div data-big="tasks"></div>
        </section>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add('has-big');
    Array.from(document.body.children).forEach((el) => {
      if (el !== root && el.tagName !== 'SCRIPT') { el.dataset.bigInert = el.inert ? 'keep' : 'set'; el.inert = true; }
    });
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    sig = '';
    paint();
    if (K.timer && K.timer.tick) K.timer.tick();       // the ring, the time of day and the clock, at once
    if (root.requestFullscreen) root.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* a window is fine too */ });
    const first = root.querySelector('[data-big-act="pause"], [data-big-act="resume"]');
    if (first) first.focus({ preventScroll: true });
    if (K.timer) K.timer.sync();
  }

  function close() {
    if (!root) return;
    const el = root;
    root = null;
    wasFull = false;
    if (document.fullscreenElement === el && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    el.remove();
    document.body.classList.remove('has-big');
    Array.from(document.body.children).forEach((x) => {
      if (x.dataset.bigInert === 'set') x.inert = false;
      delete x.dataset.bigInert;
    });
    if (K.timer) K.timer.sync();
    const back = opener && document.contains(opener) ? opener : document.querySelector('[data-act="big"]');
    if (back) back.focus({ preventScroll: true });
    opener = null;
  }

  // Draws the parts that change with the sitting or the tasks (not the clock)
  function paint() {
    if (!root) return;
    const live = T.sitting();
    if (!live) { close(); return; }
    const today = T.dayKey();
    const tasks = T.tasksOn(today);
    const next = live.mode === 'deep' ? 'desk' : 'deep';
    const s = JSON.stringify([live.subjectId, live.mode, live.paused, tasks.map((t) => [t.id, t.title, t.start, t.end, t.done, T.stateOf(t)])]);
    if (s === sig) return;
    sig = s;
    root.classList.toggle('is-paused', live.paused);
    const key = T.deckKeyFor(T.subjectName(live.subjectId));
    root.style.setProperty('--c', K.subjectLook ? K.subjectLook.look(key).c : '#8FB4DE');
    root.querySelector('[data-big="sub"]').textContent = T.subjectName(live.subjectId);
    root.querySelector('[data-big="mode"]').textContent = live.paused ? `${T.MODES[live.mode]}, paused` : T.MODES[live.mode];
    const left = tasks.filter((t) => (T.kindOf(t) === 'event' ? T.stateOf(t) !== 'finished' : !t.done));
    root.querySelector('[data-big="count"]').textContent = tasks.length ? (left.length ? `${left.length} to go` : 'All done') : '';
    const nextId = left.length ? left[0].id : null;
    const had = document.activeElement && root.contains(document.activeElement) ? document.activeElement.dataset.bigAct || document.activeElement.dataset.bigTask : null;
    root.querySelector('[data-big="acts"]').innerHTML = `
      ${live.paused
        ? `<button type="button" class="big-btn is-main" data-big-act="resume">${ICON.play}<span>Resume</span></button>`
        : `<button type="button" class="big-btn is-main" data-big-act="pause">${ICON.pause}<span>Pause</span></button>`}
      <button type="button" class="big-btn" data-big-act="flip">${ICON.flip}<span>Switch to ${esc(T.MODES[next].toLowerCase())}</span></button>
      <button type="button" class="big-btn" data-big-act="stop">${ICON.stop}<span>Stop and save</span></button>`;
    root.querySelector('[data-big="tasks"]').innerHTML = tasks.length ? `
      <ul class="big-list">
        ${tasks.map((t) => T.kindOf(t) === 'event' ? `
          <li class="big-task is-event${T.stateOf(t) === 'finished' ? ' is-done' : ''}${t.id === nextId ? ' is-next' : ''}">
            <span class="big-event" aria-hidden="true"></span>
            <span class="big-time">${esc(T.fmtTime(t.start))} to ${esc(T.fmtTime(t.end))}</span>
            <span class="big-title">${esc(t.title)}<span class="sr-only">, event</span>${t.id === nextId ? '<em class="big-next">Up next</em>' : ''}</span>
          </li>` : `
          <li class="big-task${t.done ? ' is-done' : ''}${t.id === nextId ? ' is-next' : ''}">
            <button type="button" class="big-tick" data-big-task="${esc(t.id)}" aria-pressed="${Boolean(t.done)}" aria-label="Done: ${esc(t.title)}">${TICK}</button>
            <span class="big-time">${esc(T.fmtTime(t.start))} to ${esc(T.fmtTime(t.end))}</span>
            <span class="big-title">${esc(t.title)}${t.id === nextId ? '<em class="big-next">Up next</em>' : ''}</span>
          </li>`).join('')}
      </ul>` : '<p class="big-empty">Nothing planned for today. Add events and tasks in My Calendar and they show here.</p>';
    if (had) {
      const again = root.querySelector(`[data-big-act="${had}"], [data-big-task="${had}"]`)
        || root.querySelector('[data-big-act="pause"], [data-big-act="resume"]');
      if (again) again.focus({ preventScroll: true });
    }
  }

  function onClick(e) {
    const act = e.target.closest('[data-big-act]');
    if (act) {
      const a = act.dataset.bigAct;
      if (a === 'leave') return close();
      if (a === 'pause' || a === 'resume') return K.timer.pauseOrResume();
      if (a === 'flip') return K.timer.flip();
      if (a === 'stop') return K.timer.stopAndSave();
    }
    const task = e.target.closest('[data-big-task]');
    if (task) {
      T.toggleTask(task.dataset.bigTask);
      sig = '';
      paint();
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {                         // keep Tab inside
      const list = Array.from(root.querySelectorAll('button'));
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  // In full screen the browser keeps Esc for itself and leaves full screen;
  // leaving full screen leaves the big screen too, so one press is enough
  let wasFull = false;
  document.addEventListener('fullscreenchange', () => {
    if (root && document.fullscreenElement === root) wasFull = true;
    else if (root && wasFull && !document.fullscreenElement) { wasFull = false; close(); }
  });

  K.bigscreen = { open, close, sync: () => { if (root) paint(); }, isOpen: () => Boolean(root) };
})(window.StudyApp);
