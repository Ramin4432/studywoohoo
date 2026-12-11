/* =========================================================================
   Deckademy: Settings (#settings)
   Account, study deck and daily goal, display switches and the data kept
   on this device. Opened from the account menu in the top bar.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const GOALS = [30, 60, 90, 120, 180, 240];

  K.pages.settings = function (user) {
    const ui = K.ui;
    const { esc, head, seg, toggle, confirmTwice } = K.kit;
    const C = K.curriculum;
    const p = user.profile;
    const board = C.board(p.board);
    const level = C.level(p.board, p.level);
    const group = p.group ? C.group(p.group) : null;
    const subjects = ui.selectedSubjects(p);
    const set = T.settings();

    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter set-page">
        ${head('Settings', 'Your account, your deck and how Deckademy looks on this device.')}

        <section class="panel set-section" aria-labelledby="set-account">
          <h2 class="set-h" id="set-account">Account</h2>
          <dl class="set-facts">
            <div><dt>Username</dt><dd>${esc(user.id)}</dd></div>
            ${user.nickname !== user.id ? `<div><dt>Shown as</dt><dd>${esc(user.nickname)}</dd></div>` : ''}
            <div><dt>Account</dt><dd>Shared with AS Progress</dd></div>
            <div><dt>Sync</dt><dd data-sync></dd></div>
          </dl>
          <button type="button" class="btn btn-ghost" data-sync-now>Sync now</button>
          <form class="set-pw" novalidate>
            <p class="set-row-title">Change password</p>
            <p class="hint">This is your AS Progress password too.</p>
            ${ui.field({ id: 'current', label: 'Current password', type: 'password', autocomplete: 'current-password' })}
            ${ui.field({ id: 'next', label: 'New password', hint: 'At least 6 characters.', type: 'password', autocomplete: 'new-password' })}
            <p class="form-error" role="alert" hidden></p>
            <div class="set-actions">
              <button type="submit" class="btn">Save new password</button>
              <button type="button" class="btn btn-ghost" data-action="logout">Log out</button>
            </div>
          </form>
        </section>

        <section class="panel set-section" aria-labelledby="set-study">
          <h2 class="set-h" id="set-study">Study</h2>
          <dl class="set-facts">
            <div><dt>Exam board</dt><dd>${esc(board.name)}</dd></div>
            <div><dt>Level</dt><dd>${esc(level.name)}${group ? `, ${esc(group.name)} group` : ''}</dd></div>
            <div><dt>Subjects</dt><dd>${subjects.map((s) => esc(s.name)).join(', ')}</dd></div>
          </dl>
          <button type="button" class="btn btn-ghost" data-action="edit">Change board or subjects</button>
          <div class="set-goal">
            <p class="set-row-title" id="goal-title">Daily study goal</p>
            <p class="hint">My Progress and Focus Mode measure today against this.</p>
            ${seg('goal', GOALS.map((m) => ({ value: m, label: T.fmtDur(m) })), set.goal, 'Daily study goal')}
          </div>
        </section>

        <section class="panel set-section" aria-labelledby="set-display">
          <h2 class="set-h" id="set-display">Display and messages</h2>
          ${toggle('wallpaper', set.wallpaper, 'Wallpaper video', 'Play the space wallpaper. Turn it off to save battery; a still picture shows instead.')}
          ${toggle('glass', set.glass, 'Glass motion', 'Glass edges stretch towards the pointer and a droplet follows it.')}
          ${toggle('awards', set.awards, 'Award messages', 'A message for every 10 day streak and every top grade.')}
        </section>

        <section class="panel set-section" aria-labelledby="set-data">
          <h2 class="set-h" id="set-data">Your data</h2>
          <p class="set-note">Your account lives in the AS Progress database, with a copy on this device so Deckademy works offline. Sessions, the timer and tests are shared with AS Progress. Your deck, quiz scores, ticked topics, notebook and these settings are saved in the same record, for Deckademy only.</p>
          <div class="set-row">
            <div class="set-row-text">
              <p class="set-row-title">Clear Deckademy records</p>
              <p class="hint">Deletes quiz scores, ticked topics and notebook pages. Sessions and tests stay, since AS Progress uses them; delete those one by one in Focus Mode and My Work.</p>
            </div>
            <button type="button" class="btn btn-small btn-danger" data-clear>Clear records</button>
          </div>
          <p class="hint">To delete the account itself, ask the AS Progress admin.</p>
        </section>
      </main>`;

    const main = ui.app.querySelector('main');

    // Password
    const form = main.querySelector('.set-pw');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const current = form.current.value;
      const next = form.next.value;
      const errors = {};
      if (!current) errors.current = 'Enter your current password.';
      const bad = K.store.validatePassword(next);
      if (bad) errors.next = bad;
      if (!errors.next && next === current) errors.next = 'Pick a password you are not using now.';
      if (Object.keys(errors).length) return ui.showErrors(form, errors);
      const res = await K.store.changePassword(current, next);
      if (!res.ok) return ui.showErrors(form, res.field ? { [res.field]: res.error } : { form: res.error });
      ui.showErrors(form, {});
      form.reset();
      ui.toast('Password changed.');
    });

    // Daily goal
    main.querySelector('[data-seg="goal"]').addEventListener('change', (e) => {
      T.setSetting('goal', Number(e.target.value));
      ui.toast(`Daily goal set to ${T.fmtDur(Number(e.target.value))}.`);
    });

    // Switches
    main.querySelectorAll('[data-setting]').forEach((btn) => btn.addEventListener('click', () => {
      const on = btn.getAttribute('aria-checked') !== 'true';
      btn.setAttribute('aria-checked', String(on));
      T.setSetting(btn.dataset.setting, on);
      if (btn.dataset.setting === 'glass') {
        K.liquidGlass.mountAll(ui.app, '.glass', { motion: on });
      }
      if (btn.dataset.setting === 'wallpaper') {
        const v = document.getElementById('wallpaper');
        if (v && on && !ui.reducedMotion) v.play().catch(() => {});
        if (v && !on) v.pause();
      }
    }));

    // Data
    main.querySelector('[data-clear]').addEventListener('click', (e) => {
      confirmTwice(e.currentTarget, 'Press again to clear', () => {
        K.store.clearStudy();
        ui.render();
        ui.toast('Deckademy records cleared.');
      });
    });
    main.querySelectorAll('[data-sync]').forEach((el) => { el.textContent = K.ui.syncText(); });
    main.querySelector('[data-sync-now]').addEventListener('click', async () => {
      K.cloud.flushAll();
      await K.store.refresh();
      ui.toast(K.cloud.state().online ? 'Up to date with AS Progress.' : 'Could not reach AS Progress. Changes wait on this device.');
    });
  };
})(window.StudyApp);
