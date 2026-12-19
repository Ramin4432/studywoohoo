/* =========================================================================
   Deckademy: accessibility options
   -------------------------------------------------------------------------
     Text size       Normal, Large (112.5%), Largest (125%). Every font size
                     in styles.css is in rem, so the whole app scales.
     High contrast   solid dark panels, white text and lines, a yellow focus
                     ring, no wallpaper.
     Calm motion     no animations or moving wallpaper and no glass motion.

   Kept on this device (localStorage "deckademy.a11y", so the log-in screen
   and the parent and teacher view use them too) and, when a student is
   logged in, in their account too (deck.settings.a11y), so they follow
   the student to another device. A tiny script in index.html applies them
   before the first paint, so nothing flashes.

   Opened from the "Aa" button in the top bar (every screen) and from
   Settings > Accessibility.
   ========================================================================= */

window.StudyApp = window.StudyApp || {};

(function (K) {
  'use strict';

  const KEY = 'deckademy.a11y';
  const SIZES = [
    { k: 'normal', t: 'Normal' },
    { k: 'large', t: 'Large' },
    { k: 'larger', t: 'Largest' }
  ];
  const DEFAULTS = { text: 'normal', contrast: false, calm: false };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function tidy(x) {
    const o = Object.assign({}, DEFAULTS, x || {});
    if (!SIZES.some((s) => s.k === o.text)) o.text = 'normal';
    o.contrast = Boolean(o.contrast);
    o.calm = Boolean(o.calm);
    return o;
  }
  function local() {
    try { return tidy(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { return tidy(null); }
  }
  // What applies now: the student's own choice when logged in, else this device's
  function current() {
    const s = K.store && K.store.currentUser && K.store.currentUser();
    const own = s && !s.admin && K.store.record() && K.store.record().deck.settings.a11y;
    return own ? tidy(own) : local();
  }

  function apply(o = current()) {
    const html = document.documentElement;
    html.dataset.text = o.text;
    html.classList.toggle('a11y-contrast', o.contrast);
    html.classList.toggle('a11y-calm', o.calm);
    const wp = document.getElementById('wallpaper');
    if (wp && (o.calm || o.contrast) && !wp.paused) wp.pause();
    paint();
  }

  function set(change) {
    const next = tidy(Object.assign(current(), change));
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* blocked */ }
    const s = K.store && K.store.currentUser && K.store.currentUser();
    if (s && !s.admin && s.profile && s.profile.complete && K.track) K.track.setSetting('a11y', next);
    apply(next);
    // Turning calm or contrast off lets the wallpaper and glass run again
    if (K.ui && K.ui.refresh && s) K.ui.refresh('mine');
    return next;
  }

  // Calm motion also stands for the wallpaper and glass switches
  const quiet = () => { const o = current(); return o.calm || o.contrast; };

  /* ---------- The controls (the popover and Settings share them) ---------- */
  function controlsHTML(prefix) {
    const o = current();
    return `
      <div class="a11y-group" role="radiogroup" aria-labelledby="${prefix}-size">
        <p class="a11y-label" id="${prefix}-size">Text size</p>
        <div class="a11y-sizes">
          ${SIZES.map((s, i) => `<button type="button" class="a11y-size" role="radio" aria-checked="${o.text === s.k}" tabindex="${o.text === s.k ? 0 : -1}" data-a11y-text="${s.k}"><span style="font-size:${[1, 1.15, 1.3][i]}rem">Aa</span>${s.t}</button>`).join('')}
        </div>
      </div>
      ${toggle(prefix, 'contrast', 'High contrast', 'Solid panels, white text and lines, no wallpaper.', o.contrast)}
      ${toggle(prefix, 'calm', 'Calm motion', 'No animations, moving wallpaper or glass effects.', o.calm)}`;
  }
  function toggle(prefix, k, title, hint, on) {
    return `
      <div class="a11y-row">
        <div>
          <p class="a11y-label" id="${prefix}-${k}">${title}</p>
          <p class="hint" id="${prefix}-${k}-h">${hint}</p>
        </div>
        <button type="button" class="toggle" role="switch" aria-checked="${on}" data-a11y-toggle="${k}" aria-labelledby="${prefix}-${k}" aria-describedby="${prefix}-${k}-h"><span class="toggle-knob"></span></button>
      </div>`;
  }
  function onControl(e) {
    const size = e.target.closest('[data-a11y-text]');
    if (size) { set({ text: size.dataset.a11yText }); focusAgain(`[data-a11y-text="${size.dataset.a11yText}"]`, size); return true; }
    const tg = e.target.closest('[data-a11y-toggle]');
    if (tg) { const k = tg.dataset.a11yToggle; set({ [k]: tg.getAttribute('aria-checked') !== 'true' }); focusAgain(`[data-a11y-toggle="${k}"]`, tg); return true; }
    return false;
  }
  function onKeys(e) {
    const size = e.target.closest('[data-a11y-text]');
    if (!size || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const i = SIZES.findIndex((s) => s.k === size.dataset.a11yText);
    const n = SIZES[(i + (e.key === 'ArrowRight' ? 1 : -1) + SIZES.length) % SIZES.length];
    set({ text: n.k });
    focusAgain(`[data-a11y-text="${n.k}"]`, size);
  }
  // Keeps focus on the same control after everything is redrawn
  function focusAgain(sel, was) {
    const scope = was.closest('.a11y-pop') ? pop : was.closest('[data-a11y-box]');
    requestAnimationFrame(() => { const el = (scope && document.contains(scope) ? scope : document).querySelector(sel); if (el) el.focus({ preventScroll: true }); });
  }
  // Redraws the controls wherever they are showing
  function paint() {
    if (pop && !pop.hidden) pop.querySelector('.a11y-body').innerHTML = controlsHTML('pop');
    document.querySelectorAll('[data-a11y-box]').forEach((box) => { box.innerHTML = controlsHTML('set'); });
  }

  /* ---------- The popover from the top bar ---------- */
  let pop = null;
  let opener = null;
  function build() {
    if (pop) return pop;
    pop = document.createElement('div');
    pop.className = 'a11y-pop';
    pop.id = 'a11y-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-labelledby', 'a11y-pop-title');
    pop.hidden = true;
    pop.innerHTML = `
      <div class="a11y-pop-head"><h2 id="a11y-pop-title">Accessibility</h2><button type="button" class="ai-x" data-a11y-close aria-label="Close accessibility options">×</button></div>
      <div class="a11y-body"></div>`;
    document.body.appendChild(pop);
    pop.addEventListener('click', (e) => { if (e.target.closest('[data-a11y-close]')) return close(); onControl(e); });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } else onKeys(e); });
    return pop;
  }
  function open(btn) {
    build();
    opener = btn || document.activeElement;
    pop.hidden = false;
    paint();
    document.querySelectorAll('[data-a11y-open]').forEach((b) => b.setAttribute('aria-expanded', 'true'));
    const first = pop.querySelector('[aria-checked="true"]');
    if (first) first.focus({ preventScroll: true });
  }
  function close() {
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    document.querySelectorAll('[data-a11y-open]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a11y-open]');
    if (b) { e.preventDefault(); return pop && !pop.hidden ? close() : open(b); }
    if (pop && !pop.hidden && !e.composedPath().includes(pop)) close();       // the path, since a click redraws what was clicked
    const box = e.target.closest('[data-a11y-box]');
    if (box) onControl(e);
  });
  document.addEventListener('keydown', (e) => { if (e.target.closest && e.target.closest('[data-a11y-box]')) onKeys(e); });

  // The button for the top bar
  const buttonHTML = () => `<button type="button" class="bar-a11y" data-a11y-open aria-expanded="false" aria-controls="a11y-pop" title="Accessibility: text size, high contrast, calm motion"><span aria-hidden="true">Aa</span><span class="sr-only">Accessibility options</span></button>`;

  K.a11y = { current, set, apply, quiet, controlsHTML, buttonHTML, open, close, SIZES, KEY };
  apply(local());
})(window.StudyApp);
