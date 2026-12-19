/* =========================================================================
   Deckademy: the running timer, everywhere
   -------------------------------------------------------------------------
   While a Timer sitting runs:
     Dock       a small glass timer on every screen except Timer. Drag
                it anywhere (the spot is remembered), shrink it to a bud,
                pause it, flip the mode, open the big screen, or stop and
                save. Tap it to open Timer.
     Pop-out    the timer in its own small window that stays on top of other
                apps (Document Picture-in-Picture in Chrome and Edge; other
                browsers get a normal small window).
     Tab title  shows the clock, so it can be read from another tab.
   Closing the site stops the timer: when the last Deckademy tab closes, the
   moment is noted, and the sitting is saved up to that moment the next time
   the app opens. A refresh is not a close, so the clock carries on.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const POS_KEY = 'deckademy.dock.v1';
  const BASE_TITLE = document.title;
  const HIDE_ON = ['focus', 'login', 'register'];
  const ICON = {
    pop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="13" height="13" rx="2.5"/><path d="M10 4h8a2 2 0 0 1 2 2v8"/></svg>',
    big: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
    min: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>'
  };

  let dock = null;
  let dockKey = '';
  let small = false;
  let ticker = 0;
  let pip = null;
  let dragged = false;

  const TABS_KEY = 'deckademy.tabs.v1';
  const CLOSED_KEY = 'deckademy.closed.v1';
  const TAB_ID = Math.random().toString(36).slice(2, 10);
  const RING_R = 52;                                   // the progress ring's radius (viewBox 120)
  const RING_LEN = 2 * Math.PI * RING_R;
  const ICONS_PO = {
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
    flip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>'
  };

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const name = (id) => T.subjectName(id);
  const other = (mode) => (mode === 'deep' ? 'desk' : 'deep');
  // The subject's colour from My Subjects, for the ring and the dot
  function colourOf(subjectId) {
    const key = T.deckKeyFor(T.subjectName(subjectId));
    return K.subjectLook ? K.subjectLook.look(key).c : '#8FB4DE';
  }
  // Today so far against the daily goal, for the rings
  function todayGoal(t) {
    const d = T.daySplit(T.dayKey(), t);
    const mins = (d.deep || 0) + (d.desk || 0);
    const goal = Math.max(1, T.settings().goal || 60);
    return { mins, goal, frac: Math.min(1, mins / goal), met: mins >= goal };
  }
  const goalText = (g) => (g.met ? `Goal met: ${T.fmtDur(g.mins)} today` : `${T.fmtDur(g.mins)} of ${T.fmtDur(g.goal)} today`);
  const wallClock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // A progress ring: the subject's colour fills it towards the daily goal
  function ringSVG(cls) {
    return `<svg class="${cls}" viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring-track" cx="60" cy="60" r="${RING_R}"/>
      <circle class="ring-fill" data-live-ring cx="60" cy="60" r="${RING_R}" stroke-dasharray="${RING_LEN.toFixed(1)}" stroke-dashoffset="${RING_LEN.toFixed(1)}" transform="rotate(-90 60 60)"/>
    </svg>`;
  }
  function paintRings(root, g) {
    root.querySelectorAll('[data-live-ring]').forEach((el) => {
      el.setAttribute('stroke-dashoffset', (RING_LEN * (1 - g.frac)).toFixed(1));
      el.style.opacity = g.frac > 0.004 ? '1' : '0';          // no dot of a round cap at 0%
    });
    root.querySelectorAll('[data-live-today]').forEach((el) => { el.textContent = goalText(g); });
    root.querySelectorAll('[data-wall-clock]').forEach((el) => { el.textContent = wallClock(); });
  }

  /* ---------- Closing the site stops the timer ----------
     Every open tab notes itself every few seconds. When the last one closes
     with a sitting running, the moment is saved; the next time the app opens,
     the sitting is stopped and saved up to that moment. A refresh (or opening
     again within a few seconds) carries on instead. */
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const writeJSON = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  function beat(leaving) {
    const now = Date.now();
    const tabs = readJSON(TABS_KEY) || {};
    Object.keys(tabs).forEach((k) => { if (now - tabs[k] > 90000) delete tabs[k]; });   // hidden tabs beat about once a minute
    if (leaving) delete tabs[TAB_ID]; else tabs[TAB_ID] = now;
    writeJSON(TABS_KEY, tabs);
    return Object.keys(tabs).length;
  }
  beat();
  setInterval(() => beat(), 5000);
  window.addEventListener('pagehide', () => {
    const left = beat(true);
    const now = current();
    if (left || !now) return;
    writeJSON(CLOSED_KEY, { ts: Date.now(), user: K.store.currentUser().id, since: now.live.since });
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { writeJSON(CLOSED_KEY, null); beat(); } });   // came back from the back button

  let closedChecked = false;
  function finishClosed() {
    if (closedChecked) return;
    const now = current();
    const user = K.store.currentUser();
    if (!user || !user.profile.complete) return;                 // wait until someone is logged in
    closedChecked = true;
    const closed = readJSON(CLOSED_KEY);
    writeJSON(CLOSED_KEY, null);
    if (!closed || !now || closed.user !== user.id || closed.since !== now.live.since) return;
    const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if ((nav && nav.type === 'reload') || Date.now() - closed.ts < 8000) return;     // a refresh, not a close
    const res = T.stop(closed.ts);
    const when = new Date(closed.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setTimeout(() => {
      if (K.ui) K.ui.toast(res && res.saved
        ? `The timer stopped when you closed Deckademy at ${when}. ${K.pages.focusText.savedText(res, name)}`
        : `The timer stopped when you closed Deckademy at ${when}.`);
    }, 600);
  }

  function current() {
    const user = K.store.currentUser();
    if (!user || !user.profile.complete) return null;
    const t = K.store.record();
    const live = T.sitting(t);
    return live && user.access === 'ok' ? { t, live } : null;
  }

  /* ---------- Keep everything in step with the saved sitting ---------- */
  function sync() {
    finishClosed();
    const now = current();
    const screen = document.body.dataset.screen;
    if (now && !HIDE_ON.includes(screen)) showDock(now.live); else hideDock();
    if (!now) closePip();
    if (K.bigscreen) K.bigscreen.sync();
    if (now && !ticker) ticker = setInterval(tick, 1000);
    if (!now && ticker) { clearInterval(ticker); ticker = 0; }
    if (!now) small = false;
    tick();
  }

  function tick() {
    const now = current();
    if (!now) { document.title = BASE_TITLE; return; }
    const { t, live } = now;
    const clock = T.clock(live.ms);
    document.title = live.paused ? `Paused ${clock} | Deckademy` : `${clock} ${T.MODES[live.mode]} | Deckademy`;
    document.querySelectorAll('[data-live-clock]').forEach((el) => { el.textContent = clock; });
    if (K.pages.focusText) {
      const split = K.pages.focusText.splitText(live);
      document.querySelectorAll('[data-live-split]').forEach((el) => { el.textContent = split; });
    }
    const today = T.daySplit(T.dayKey(), t);
    document.querySelectorAll('[data-live-stat] .stat-v').forEach((el) => {
      el.textContent = T.fmtDur(today[el.parentElement.dataset.liveStat]);
    });
    if (dock) dock.querySelectorAll('.dock-clock').forEach((el) => { el.textContent = clock; });
    const g = todayGoal(t);
    paintRings(document, g);
    if (pip && !pip.closed) paintPip(live, clock, g);
  }

  // After the dock, the pop-out or the big screen changes the sitting
  function afterChange(message) {
    const screen = document.body.dataset.screen;
    if (screen === 'focus' || screen === 'progress' || screen === 'home') K.ui.refresh('mine');
    else {
      sync();
      // Home keeps its buttons (redrawing would replay their entrance); only the Timer line changes
      const sub = document.querySelector('a.feat[href="#focus"] .feat-sub');
      if (sub) sub.textContent = current() ? 'A sitting is running' : 'Timed study that counts';
    }
    if (message) K.ui.toast(message);
  }

  function stopAndSave() {
    const res = T.stop();
    closePip();
    if (K.bigscreen) K.bigscreen.close();
    afterChange(K.pages.focusText.savedText(res, name));
  }

  function pauseOrResume() {
    const now = current();
    if (!now) return;
    if (now.live.paused) T.resume(); else T.pause();
    dockKey = '';
    afterChange(now.live.paused ? 'Running again.' : 'Paused. The clock has stopped.');
  }

  function flip() {
    const now = current();
    if (!now) return;
    T.switchMode(other(now.live.mode));
    dockKey = '';
    afterChange(`Switched to ${T.MODES[other(now.live.mode)].toLowerCase()}.`);
  }

  /* ---------- Dock ---------- */
  function readPos() {
    try { return JSON.parse(localStorage.getItem(POS_KEY)); } catch (e) { return null; }
  }
  function writePos(pos) {
    try { localStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch (e) { /* not saved, fine */ }
  }

  const phone = () => window.matchMedia('(max-width: 600px)').matches;   // the dock is a bottom strip there (css/styles.css)
  function place() {
    const pos = readPos();
    if (!dock || !pos || phone()) return;
    const w = dock.offsetWidth;
    const h = dock.offsetHeight;
    dock.style.left = `${Math.max(8, Math.min(pos.x, window.innerWidth - w - 8))}px`;
    dock.style.top = `${Math.max(8, Math.min(pos.y, window.innerHeight - h - 8))}px`;
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }

  function showDock(live) {
    const key = [live.mode, live.subjectId, small, live.paused].join('|');
    if (dock && document.contains(dock) && key === dockKey) return;
    dockKey = key;
    const hadFocus = dock && dock.contains(document.activeElement) ? document.activeElement.dataset.dockRole : null;
    if (!dock || !document.contains(dock)) {
      dock = document.createElement('div');
      dock.className = 'dock';
      dock.setAttribute('role', 'region');
      dock.setAttribute('aria-label', 'Study timer');
      document.body.appendChild(dock);
      dock.addEventListener('click', onDockClick);
      dock.addEventListener('pointerdown', onDown);
    }
    const clock = T.clock(live.ms);
    dock.classList.toggle('is-small', small);
    dock.classList.toggle('is-paused', live.paused);
    dock.dataset.mode = live.mode;
    dock.innerHTML = small ? `
      <button type="button" class="dock-grab dock-bud" data-dock-role="grow">
        <span class="dock-run" aria-hidden="true"></span>
        <span class="dock-clock" aria-hidden="true">${clock}</span>
        <span class="sr-only">Show the study timer</span>
      </button>` : `
      <button type="button" class="dock-grab dock-main" data-dock-role="open">
        <span class="dock-run" aria-hidden="true"></span>
        <span class="dock-txt">
          <span class="dock-clock" aria-hidden="true">${clock}</span>
          <span class="dock-sub">${esc(name(live.subjectId))}, ${live.paused ? 'paused' : esc(T.MODES[live.mode].toLowerCase())}</span>
        </span>
        <span class="sr-only">Open the Timer</span>
      </button>
      <div class="dock-acts">
        <button type="button" class="dock-icon" data-dock-role="pause" aria-label="${live.paused ? 'Resume the timer' : 'Pause the timer'}">${live.paused ? ICON.play : ICON.pause}</button>
        <button type="button" class="dock-btn" data-dock-role="flip">${esc(T.MODES[other(live.mode)])}</button>
        <button type="button" class="dock-btn dock-stop" data-dock-role="stop">Stop and save</button>
        <button type="button" class="dock-icon" data-dock-role="big" aria-label="Big screen">${ICON.big}</button>
        <button type="button" class="dock-icon" data-dock-role="pop" aria-label="Pop out the timer">${ICON.pop}</button>
        <button type="button" class="dock-icon" data-dock-role="min" aria-label="Make the timer smaller">${ICON.min}</button>
      </div>`;
    place();
    if (hadFocus) {
      const back = dock.querySelector(`[data-dock-role="${hadFocus}"]`) || dock.querySelector('[data-dock-role]');
      back.focus({ preventScroll: true });
    }
  }

  function hideDock() {
    if (dock) dock.remove();
    dock = null;
    dockKey = '';
  }

  function onDockClick(e) {
    const btn = e.target.closest('[data-dock-role]');
    if (!btn) return;
    if (dragged) { dragged = false; return; }
    const role = btn.dataset.dockRole;
    if (role === 'open') location.hash = 'focus';
    else if (role === 'grow' || role === 'min') {
      small = role === 'min';
      dockKey = '';
      sync();
      const target = dock && dock.querySelector(small ? '[data-dock-role="grow"]' : '[data-dock-role="min"]');
      if (target) target.focus({ preventScroll: true });
    } else if (role === 'flip') flip();
    else if (role === 'pause') pauseOrResume();
    else if (role === 'stop') stopAndSave();
    else if (role === 'big') K.bigscreen.open(btn);
    else if (role === 'pop') popout();
  }

  // Drag the dock by its clock. A press that moves less than 5px is a tap.
  function onDown(e) {
    const grab = e.target.closest('.dock-grab');
    if (!grab || e.button !== 0 || phone()) return;
    const r = dock.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
    dragged = false;
    const move = (ev) => {
      if (!start.moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      start.moved = true;
      dock.classList.add('is-dragging');
      writePos({ x: ev.clientX - start.dx, y: ev.clientY - start.dy });
      place();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (dock) dock.classList.remove('is-dragging');
      dragged = start.moved;
      if (dragged) setTimeout(() => { dragged = false; }, 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  window.addEventListener('resize', place);

  /* ---------- Pop-out window ---------- */
  function fontURL(file) {
    return new URL(`fonts/${file}`, location.href).href;
  }

  const POP_CSS = () => `
    @font-face { font-family: "Unbounded"; src: url("${fontURL('unbounded-latin-700-normal.woff2')}") format("woff2"); font-weight: 700; font-display: swap; }
    @font-face { font-family: "Figtree"; src: url("${fontURL('figtree-latin-600-normal.woff2')}") format("woff2"); font-weight: 600; font-display: swap; }
    @font-face { font-family: "Figtree"; src: url("${fontURL('figtree-latin-800-normal.woff2')}") format("woff2"); font-weight: 800; font-display: swap; }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; }
    body { --c: #8FB4DE; font-family: Figtree, system-ui, sans-serif; color: #E8EDF4; overflow: hidden;
      background:
        radial-gradient(90% 120% at 0% 0%, color-mix(in srgb, var(--c) 26%, transparent), transparent 60%),
        radial-gradient(70% 90% at 100% 100%, rgba(143, 180, 222, 0.10), transparent 70%),
        linear-gradient(160deg, #141C27, #0A0F15); }
    .po { height: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto 1fr auto;
      gap: 6px 16px; padding: 14px 16px; }
    .po-top { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
    .po-chip { display: inline-flex; align-items: center; gap: 7px; min-width: 0; padding: 4px 11px 4px 8px; border-radius: 999px;
      font-weight: 800; font-size: 13px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.12); }
    .po-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .po-dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 28%, transparent); }
    body:not(.is-paused) .po-dot { animation: po-pulse 2.4s ease-in-out infinite; }
    @keyframes po-pulse { 50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--c) 8%, transparent); } }
    .po-mode { flex: none; font-weight: 800; font-size: 12px; color: #C5D0DE; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(197,208,222,0.25); }
    .is-paused .po-mode { color: #E6CF95; border-color: rgba(230,207,149,0.45); }
    .po-ring { position: relative; width: 112px; height: 112px; align-self: center; }
    .po-ring svg { width: 100%; height: 100%; display: block; }
    .ring-track { fill: none; stroke: rgba(255,255,255,0.09); stroke-width: 8; }
    .ring-fill { fill: none; stroke: var(--c); stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.8s ease; }
    .po-pct { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
    .po-pct b { font-family: Unbounded, "Arial Black", sans-serif; font-size: 20px; }
    .po-pct small { font-weight: 800; font-size: 10px; color: #9AA6B6; }
    .po-main { align-self: center; min-width: 0; }
    .po-clock { margin: 0; font-family: Unbounded, "Arial Black", sans-serif; font-weight: 700; font-size: clamp(30px, 11vw, 64px);
      line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .is-paused .po-clock { opacity: 0.55; }
    .po-today { margin: 6px 0 0; font-weight: 700; font-size: 13px; color: #9AA6B6; }
    .po-acts { grid-column: 1 / -1; display: flex; gap: 8px; }
    button { flex: 1 1 0; min-width: 0; min-height: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 6px 10px; font: 800 13px Figtree, system-ui, sans-serif; color: #E8EDF4; white-space: nowrap;
      background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; cursor: pointer; }
    button:hover { background: rgba(255,255,255,0.14); }
    button:focus-visible { outline: 2px solid #8FB4DE; outline-offset: 2px; }
    button svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
    [data-po="pause"] svg path[d^="M8"] { fill: currentColor; }
    .po-stop { color: #0F1B2D; background: #EEF2F8; border-color: #EEF2F8; }
    .po-stop:hover { background: #fff; }
    .po-stop svg { fill: currentColor; stroke: none; }
    @media (max-width: 330px) { .po-ring { display: none; } .po { grid-template-columns: minmax(0, 1fr); } .po-acts span { display: none; } }
    @media (min-height: 330px) and (min-width: 420px) { .po-ring { width: 150px; height: 150px; } .po-pct b { font-size: 26px; } }
    @media (prefers-reduced-motion: reduce) { .po-dot { animation: none !important; } .ring-fill { transition: none; } }`;

  async function popout() {
    if (pip && !pip.closed) { try { pip.focus(); } catch (e) { /* fine */ } return; }
    let win = null;
    if ('documentPictureInPicture' in window) {
      try { win = await window.documentPictureInPicture.requestWindow({ width: 440, height: 270 }); } catch (e) { win = null; }
    }
    if (!win) {
      win = window.open('', 'deckademy-timer', 'popup=yes,width=460,height=290');
      if (!win) { K.ui.toast('The browser blocked the pop-out window. Allow pop-ups for this page and try again.'); return; }
    }
    pip = win;
    const doc = win.document;
    doc.title = 'Deckademy timer';
    doc.head.innerHTML = '';
    const style = doc.createElement('style');
    style.textContent = POP_CSS();
    doc.head.appendChild(style);
    doc.body.innerHTML = `
      <div class="po">
        <div class="po-top">
          <p class="po-chip" style="margin:0"><i class="po-dot" aria-hidden="true"></i><span data-po="sub"></span></p>
          <p class="po-mode" style="margin:0" data-po="mode"></p>
        </div>
        <div class="po-ring">${ringSVG('')}<p class="po-pct" style="margin:0"><b data-po="pct"></b><small>of goal</small></p></div>
        <div class="po-main">
          <p class="po-clock" data-po="clock" role="timer"></p>
          <p class="po-today" data-live-today></p>
        </div>
        <div class="po-acts">
          <button type="button" data-po="pause"></button>
          <button type="button" data-po="flip"></button>
          <button type="button" class="po-stop" data-po="stop">${ICONS_PO.stop}<span>Stop and save</span></button>
        </div>
      </div>`;
    doc.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-po]');
      if (!b) return;
      if (b.dataset.po === 'flip') flip();
      if (b.dataset.po === 'pause') pauseOrResume();
      if (b.dataset.po === 'stop') stopAndSave();
    });
    win.addEventListener('pagehide', () => { if (pip === win) pip = null; });
    popKey = '';
    tick();
  }

  let popKey = '';
  function paintPip(live, clock, g) {
    const doc = pip.document;
    const q = (k) => doc.querySelector(`[data-po="${k}"]`);
    if (!q('clock')) return;
    q('clock').textContent = clock;
    q('pct').textContent = `${Math.round(g.frac * 100)}%`;
    paintRings(doc, g);
    const key = [live.subjectId, live.mode, live.paused].join('|');
    if (key === popKey) return;                       // buttons only change with the sitting
    popKey = key;
    doc.body.style.setProperty('--c', colourOf(live.subjectId));
    doc.body.classList.toggle('is-paused', live.paused);
    q('sub').textContent = name(live.subjectId);
    q('mode').textContent = live.paused ? 'Paused' : T.MODES[live.mode];
    q('flip').innerHTML = `${ICONS_PO.flip}<span>${esc(T.MODES[other(live.mode)])}</span>`;
    q('pause').innerHTML = live.paused ? `${ICONS_PO.play}<span>Resume</span>` : `${ICONS_PO.pause}<span>Pause</span>`;
    q('pause').setAttribute('aria-label', live.paused ? 'Resume the timer' : 'Pause the timer');
  }

  function closePip() {
    if (pip && !pip.closed) pip.close();
    pip = null;
  }

  window.addEventListener('storage', (e) => { if (e.key && e.key.startsWith('deckademy.cloud.v2:')) sync(); });

  K.timer = { sync, tick, popout, pauseOrResume, flip, stopAndSave };
})(window.StudyApp);
