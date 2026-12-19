/* =========================================================================
   Deckademy: AI Helper (#ai)
     Assistant         opens the chat drawer (js/ai-chat.js), with quick asks
     Predicted grades  one card per subject from js/predict.js (a formula,
                       shown with its working)
     Weak spots        js/weakness.js: the kinds of question that lose marks,
                       worst first, under their topics, with examples
     Read a paper      send a test's paper to the AI: a marked script, unmarked
                       answers with the mark scheme, or the question paper with
                       the marks lost typed in
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const W = () => K.weakness;
  let subjectFilter = '';
  let openForm = null;          // test id whose read form is open
  let reading = null;           // test id being read now
  let justRead = null;          // the paper read last: its lost questions show unfolded
  let planText = null;          // the last plan, with the subject it was for
  let planBusy = false;
  const TOP_TOPICS = 3;         // topics shown per subject before "Show more"
  const openAll = {};
  // How long the current read has taken, shown beside "Reading…"
  let readStart = 0, readTick = 0;
  const elapsed = () => { const s = Math.max(0, Math.round((Date.now() - readStart) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function startClock() {
    readStart = Date.now();
    clearInterval(readTick);
    readTick = setInterval(() => {
      const el = document.querySelector('[data-rp-elapsed]');
      if (el) el.textContent = elapsed(); else if (!reading) clearInterval(readTick);
    }, 1000);
  }

  /* ---------- Parts ---------- */
  function statusHTML(st) {
    const { esc } = K.kit;
    if (!st) return '<p class="ai-pill">Checking the AI connection…</p>';
    if (!st.ready) return `<p class="notice">The AI is not connected yet. ${esc(st.error || '')} The README's "AI Helper" section has the steps.</p>`;
    const pill = (on, what) => `<span class="ai-pill${on ? ' is-on' : ''}">${on ? '✓' : '×'} ${esc(what)}</span>`;
    return `<p class="ai-pills">${pill(st.gemini, 'Gemini connected: assistant and paper reading')}${st.current === false ? pill(false, `The AI function in Supabase is an older version (${st.version}). Deploy the new one.`) : ''}</p>`;
  }

  // One card per subject (also used by the parent and teacher view)
  function cardsHTML(list) {
    const { esc } = K.kit;
    return list.map((p) => {
      const facts = [`${p.count} test${p.count === 1 ? '' : 's'}`];
      if (p.parts.slope != null) facts.push(`trend ${p.parts.slope > 0 ? '+' : ''}${p.parts.slope} a month`);
      if (p.evidence.coverage) facts.push(`${p.evidence.coverage.done} of ${p.evidence.coverage.total} topics done`);
      return `
        <article class="pg-card" data-subject="${esc(p.subject)}">
          <header class="pg-head">
            <h3>${esc(p.subject)}</h3>
            <span class="pg-grade" aria-label="Predicted grade ${esc(p.grade)}">${esc(p.grade)}</span>
          </header>
          <p class="pg-pct"><strong>${p.pct}%</strong> <span>predicted</span></p>
          <div class="pg-band" aria-hidden="true"><span style="left:${Math.max(0, p.pct - p.band)}%;width:${Math.min(100, p.pct + p.band) - Math.max(0, p.pct - p.band)}%"></span><i style="left:${p.pct}%"></i></div>
          <p class="pg-range">Predicted grade ${esc(p.grade)}${p.next ? `. ${p.next.need} more point${p.next.need === 1 ? '' : 's'} for ${esc(p.next.grade)}.` : '. Top grade.'}</p>
          <p class="pg-work">${esc(K.predict.explain(p))}</p>
          <p class="pg-facts">${esc(facts.join(' · '))}</p>
        </article>`;
    }).join('');
  }

  function predictHTML() {
    const list = K.predict.all();
    const cards = cardsHTML(list);
    return `
      <h2 class="set-h" id="pg-title">Predicted grades</h2>
      ${list.length ? `<div class="pg-grid">${cards}</div>` : '<p class="empty">Predictions come from yearly past papers only. Save one in My Progress (Tests and grades, Past papers) and a prediction appears here.</p>'}
      <details class="pg-how">
        <summary>How this is worked out</summary>
        <ol>
          <li>Only yearly past papers count. Class, coaching and topical tests are left out, because only a real past paper covers the whole syllabus like the exam does.</li>
          <li>Each paper gets a weight that halves for every 45 days since you sat it, so recent papers count most.</li>
          <li>Base: the weighted average of your percentages.</li>
          <li>Trend: how fast your scores are rising or falling, per month (needs 3 papers over 2 weeks; capped at 5 points).</li>
          <li>Prediction = base + trend. The "give or take" is wider when you have few papers or they jump around.</li>
        </ol>
        <p class="hint">Grades use A* 90, A 80, B 70, C 60, D 50, E 40. Real boundaries change from paper to paper. This is a formula, not AI.</p>
      </details>`;
  }

  function weakHTML() {
    const { esc } = K.kit;
    const all = W().spots();
    const names = all.subjects.map((s) => s.subject);
    if (subjectFilter && !names.includes(subjectFilter)) subjectFilter = '';
    const subjects = subjectFilter ? all.subjects.filter((s) => s.subject === subjectFilter) : all.subjects;
    const filter = names.length > 1 ? `
      <div class="subnav inner" role="group" aria-label="Subject">
        <button type="button" class="subtab" aria-pressed="${!subjectFilter}" data-weak-subject="">All</button>
        ${names.map((n) => `<button type="button" class="subtab" aria-pressed="${subjectFilter === n}" data-weak-subject="${esc(n)}">${esc(n)}</button>`).join('')}
      </div>` : '';
    const typeRow = (ty) => `
      <li class="ws-type">
        <div class="ws-type-head">
          <span class="ws-name">${esc(ty.type)}</span>
          <span class="ws-rate">${ty.lossRate}% lost</span>
        </div>
        <div class="ws-bar" aria-hidden="true"><span style="width:${ty.lossRate}%"></span></div>
        <p class="ws-meta">${ty.sub ? `${esc(ty.sub)}. ` : ''}Seen ${ty.count} time${ty.count === 1 ? '' : 's'}${ty.causes[0] ? `. Mostly: ${esc(ty.causes[0].text)}` : ''}.</p>
        ${ty.examples.length ? `<ul class="ws-ex">${ty.examples.map((x) => `<li><span>${esc(x.test)}, Q${esc(x.q)} (${x.got}/${x.max})</span>${x.mistake ? ` ${esc(x.mistake)}` : ''}</li>`).join('')}</ul>` : ''}
      </li>`;
    const body = subjects.length ? subjects.map((s) => `
      <section class="ws-subject">
        <h3>${esc(s.subject)} <span class="ws-count">${s.papers} paper${s.papers === 1 ? '' : 's'} read</span></h3>
        ${s.topics.length ? `<ol class="ws-topics">${s.topics.slice(0, openAll[s.subject] ? 99 : TOP_TOPICS).map((tp) => `
          <li class="ws-topic">
            <p class="ws-topic-head"><strong>${esc(tp.topic)}</strong> <span>${tp.lossRate}% of marks lost${tp.fromScores ? `, ${tp.fromScores} topical score${tp.fromScores === 1 ? '' : 's'}` : ''}</span></p>
            ${tp.types.length ? `<ul class="ws-types">${tp.types.map(typeRow).join('')}</ul>` : '<p class="hint">From topical paper scores only. Read one of these papers to see which kinds of question go wrong.</p>'}
          </li>`).join('')}</ol>${s.topics.length > TOP_TOPICS ? `<button type="button" class="btn btn-small btn-quiet ws-more" data-weak-more="${esc(s.subject)}" aria-expanded="${Boolean(openAll[s.subject])}">${openAll[s.subject] ? 'Show fewer' : `Show ${s.topics.length - TOP_TOPICS} more topics`}</button>` : ''}` : '<p class="empty">No weak spots here. Nothing loses more than a quarter of its marks.</p>'}
      </section>`).join('') : '<p class="empty">No weak spots yet. Read a paper below, or save topical paper scores in My Progress.</p>';
    const plan = planText && (planText.subject === subjectFilter) ? `
      <div class="ws-plan"><h3>Your plan</h3>${K.aiChat ? K.aiChat._richText(planText.text) : esc(planText.text)}<p class="ai-note">${esc(K.ai.NOTE)}</p></div>` : '';
    return `
      <div class="ws-top">
        <h2 class="set-h" id="weak-title">Weak spots</h2>
        ${subjects.some((s) => s.topics.length) ? `<button type="button" class="btn btn-small" data-weak-plan${planBusy ? ' disabled' : ''}>${planBusy ? 'Writing…' : 'Write me a plan'}</button>` : ''}
      </div>
      <p class="hint">Worked out from every question the AI has read off your papers. Recent papers count more.</p>
      ${filter}${plan}${body}`;
  }

  function papersHTML() {
    const { esc, niceDay } = K.kit;
    const tests = T.testsOf().filter((t) => W().READABLE(t) && (t.pdf || W().readOf(t.id)));     // yearly past papers only
    const row = (t) => {
      const rd = W().readOf(t.id);
      const isOpen = openForm === t.id;
      const lost = rd ? rd.items.filter((x) => x.got < x.max) : [];
      return `
        <li class="rp-row${rd ? ' is-read' : ''}" data-test="${esc(t.id)}">
          <div class="rp-main">
            <span class="rp-title">${esc(T.testTitle(t))}</span>
            <span class="rp-meta">${esc(t.subject)} · ${esc(T.KINDS[t.kind].label)} · ${esc(niceDay(T.testDay(t)))} · ${t.score}/${t.outOf}</span>
            <span class="rp-state">${reading === t.id ? `Reading… <span data-rp-elapsed>${elapsed()}</span> (usually under a minute)` : rd ? `Read ${esc(niceDay(T.dayKey(rd.at), false))}. ${esc(rd.ack || `Saved ${lost.length} lost-mark question${lost.length === 1 ? '' : 's'} to your weak spots.`)}` : 'Not read yet'}</span>
          </div>
          <div class="rp-btns">
            ${t.pdf ? `<button type="button" class="btn btn-small${rd ? ' btn-quiet' : ''}" data-rp-open="${esc(t.id)}" aria-expanded="${isOpen}"${reading ? ' disabled' : ''}>${rd ? 'Read again' : 'Read it'}</button>` : ''}
            ${rd ? `<button type="button" class="btn btn-small btn-ghost btn-danger" data-rp-forget="${esc(t.id)}">Forget</button>` : ''}
          </div>
          ${rd && lost.length ? `
            <details class="rp-lost"${justRead === t.id ? ' open' : ''}>
              <summary>${lost.length} question${lost.length === 1 ? '' : 's'} that lost marks</summary>
              <ul>${lost.map((x) => `<li><b>${esc(x.q)}</b><span class="rp-marks">${x.got}/${x.max}</span><span>${esc(x.type)}${x.mistake ? `<small>${esc(x.mistake)}</small>` : ''}</span></li>`).join('')}</ul>
            </details>` : ''}
          ${isOpen && t.pdf ? formHTML(t) : ''}
        </li>`;
    };
    return `
      <h2 class="set-h" id="rp-title">Read a paper</h2>
      <p class="hint">Yearly past papers you saved in My Progress, with the marked script attached. The AI notes which questions lost you marks and saves them as your weak spots, with a one-line summary. Your teacher's marking stays as it is.</p>
      ${tests.length ? `<ul class="rp-list">${tests.map(row).join('')}</ul>` : '<p class="empty">No yearly past papers yet. In My Progress, open Tests and grades, then Past papers: save one with its marked script (PDF or photos) attached.</p>'}`;
  }

  function formHTML(t) {
    const { esc } = K.kit;
    const modes = W().MODES;
    return `
      <form class="rp-form" data-rp-form="${esc(t.id)}" novalidate>
        <fieldset class="rp-modes">
          <legend class="f-label">What is in the file?</legend>
          ${Object.keys(modes).map((k, i) => `
            <label class="rp-mode"><input type="radio" name="mode" value="${k}"${i === 0 ? ' checked' : ''}><span><strong>${esc(modes[k].label)}</strong><span class="hint">${esc(modes[k].hint)}</span></span></label>`).join('')}
        </fieldset>
        <div class="rp-extra" data-extra="answers" hidden>
          <label class="f-label" for="rp-scheme">Mark scheme (PDF or photo)</label>
          <input class="f-input" type="file" id="rp-scheme" name="scheme" accept="application/pdf,image/png,image/jpeg,image/webp">
        </div>
        <div class="rp-extra" data-extra="questions" hidden>
          <label class="f-label" for="rp-lost">Marks lost, one question per line</label>
          <textarea class="f-input" id="rp-lost" name="lost" rows="4" placeholder="2(a) 1/3&#10;5(b)(ii) 0/4&#10;7 2/6"></textarea>
        </div>
        <p class="f-err" data-rp-err hidden></p>
        <div class="rp-go">
          <button type="submit" class="btn btn-primary">Read the paper</button>
          <button type="button" class="btn btn-quiet" data-rp-cancel>Cancel</button>
        </div>
        <p class="hint">${esc(K.ai.NOTE)}</p>
      </form>`;
  }

  /* How the AI parts feed each other (for students and for the judges) */
  function flowHTML() {
    const node = (title, what, ai) => `<div class="fl-node${ai ? ' is-ai' : ''}"><strong>${title}</strong><span>${what}</span><em>${ai ? 'Gemini' : 'Formula'}</em></div>`;
    return `
      <h2 class="set-h" id="flow-title">How the AI parts work together</h2>
      <div class="fl" role="img" aria-label="Your papers go to the Weakness Spotter. Its weak spots feed Hard mode quizzes, the assistant's study plans and the parent and teacher report. Predicted grades come from your tests by a formula and also feed the assistant and the report.">
        <div class="fl-col">
          ${node('Your papers and tests', 'Marked scripts, answers with mark schemes, scores', false).replace('<em>Formula</em>', '<em>You</em>')}
        </div>
        <div class="fl-arrow" aria-hidden="true">→</div>
        <div class="fl-col">
          ${node('Weakness Spotter', 'Reads every question part and names the exact kind of question', true)}
          ${node('Predicted grades', 'Yearly past papers: average and trend', false)}
        </div>
        <div class="fl-arrow" aria-hidden="true">→</div>
        <div class="fl-col">
          ${node('Hard mode quizzes', 'Harder questions aimed at your weak kinds of question', true)}
          ${node('Assistant', 'Plans your week from weak spots and grades, then adds it to the calendar', true)}
          ${node('Parent and teacher report', 'A summary of habits, grades and weak spots', true)}
        </div>
      </div>
      <ul class="fl-limits">
        <li>The AI only sees what is in Deckademy. It can misread handwriting or get an answer wrong, so check its work against the mark scheme.</li>
        <li>Predicted grades are a formula, not AI, so the same results always give the same grade.</li>
        <li>Nothing is changed without showing you: every assistant action has Undo, and deleting asks first.</li>
      </ul>`;
  }

  /* ---------- The page ---------- */
  K.pages.ai = function (user) {
    const ui = K.ui;
    const { head } = K.kit;
    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter ai-page">
        ${head('AI Helper', 'Ask the assistant to do anything in the app, find the kinds of question that cost you marks, and see the grades you are on track for.', '<a class="btn" href="#insights">AI notes</a><a class="btn" href="#plan">Exam planner</a><button type="button" class="btn btn-primary" data-ai-open>Open the assistant</button>')}
        <div data-part="status">${statusHTML(null)}</div>
        <section class="panel ai-asks" aria-label="Quick asks">
          ${['Plan my study for this week', 'What are my weakest question types?', 'Start the timer on my weakest subject', 'Add revision for my weakest topic tomorrow evening'].map((q) => `<button type="button" class="ai-chip" data-ai-open data-ai-prompt="${K.kit.esc(q)}">${K.kit.esc(q)}</button>`).join('')}
        </section>
        <section class="panel" aria-labelledby="flow-title">${flowHTML()}</section>
        <section class="panel" aria-labelledby="pg-title" data-part="predict">${predictHTML()}</section>
        <section class="panel" aria-labelledby="weak-title" data-part="weak">${weakHTML()}</section>
        <section class="panel" aria-labelledby="rp-title" data-part="papers">${papersHTML()}</section>
      </main>`;
    const main = ui.app.querySelector('main');
    K.ai.status().then((st) => { const box = main.querySelector('[data-part="status"]'); if (box) box.innerHTML = statusHTML(st); });
    wire(main);
  };

  K.pages.ai.cards = cardsHTML;

  K.pages.ai.refresh = function () {
    const main = K.ui.app.querySelector('main.ai-page');
    if (!main) return K.ui.render();
    draw(main, ['predict', 'weak']);
    if (!openForm || !main.contains(document.activeElement)) draw(main, ['papers']);
  };

  function draw(main, parts) {
    const make = { predict: predictHTML, weak: weakHTML, papers: papersHTML };
    parts.forEach((p) => { const box = main.querySelector(`[data-part="${p}"]`); if (box) box.innerHTML = make[p](); });
  }

  function wire(main) {
    const ui = K.ui;
    main.addEventListener('click', async (e) => {
      const t = e.target;
      const more = t.closest('[data-weak-more]');
      if (more) { openAll[more.dataset.weakMore] = !openAll[more.dataset.weakMore]; draw(main, ['weak']); const b = main.querySelector(`[data-weak-more="${CSS.escape(more.dataset.weakMore)}"]`); if (b) b.focus(); return; }
      const subj = t.closest('[data-weak-subject]');
      if (subj) { subjectFilter = subj.dataset.weakSubject; draw(main, ['weak']); return; }
      if (t.closest('[data-weak-plan]')) {
        planBusy = true;
        draw(main, ['weak']);
        const res = await W().plan(subjectFilter || undefined);
        planBusy = false;
        if (res.ok) planText = { subject: subjectFilter, text: res.text };
        else ui.toast(res.error);
        draw(main, ['weak']);
        return;
      }
      const op = t.closest('[data-rp-open]');
      if (op) { openForm = openForm === op.dataset.rpOpen ? null : op.dataset.rpOpen; draw(main, ['papers']); const f = main.querySelector('.rp-form input[name="mode"]'); if (f) f.focus(); return; }
      if (t.closest('[data-rp-cancel]')) { openForm = null; draw(main, ['papers']); return; }
      const fg = t.closest('[data-rp-forget]');
      if (fg) K.kit.confirmTwice(fg, 'Press again', () => { W().forget(fg.dataset.rpForget); draw(main, ['weak', 'papers']); ui.toast('Forgotten. The paper itself is kept.'); });
    });
    main.addEventListener('change', (e) => {
      const form = e.target.closest('.rp-form');
      if (!form || e.target.name !== 'mode') return;
      form.querySelectorAll('[data-extra]').forEach((x) => { x.hidden = x.dataset.extra !== e.target.value; });
    });
    main.addEventListener('submit', async (e) => {
      const form = e.target.closest('.rp-form');
      if (!form) return;
      e.preventDefault();
      const id = form.dataset.rpForm;
      const mode = form.querySelector('input[name="mode"]:checked').value;
      const err = form.querySelector('[data-rp-err]');
      const show = (msg) => { err.textContent = msg; err.hidden = !msg; };
      const opts = { mode };
      if (mode === 'answers') {
        const file = form.scheme.files[0];
        if (!file) return show('Choose the mark scheme file.');
        show('');
        form.querySelector('button[type="submit"]').disabled = true;
        const up = await K.ai.upload(file);
        if (!up.ok) { form.querySelector('button[type="submit"]').disabled = false; return show(up.error); }
        opts.scheme = { url: up.url, path: up.path };
      }
      if (mode === 'questions') opts.lost = form.lost.value;
      reading = id;
      openForm = null;
      startClock();
      draw(main, ['papers']);
      const res = await W().read(id, opts);
      reading = null;
      clearInterval(readTick);
      if (!res.ok) {
        if (opts.scheme) K.cloud.removeFile(opts.scheme.path);
        openForm = id;
        draw(main, ['papers']);
        const again = main.querySelector('.rp-form [data-rp-err]');
        if (again) { again.textContent = res.error; again.hidden = false; }
        return;
      }
      justRead = id;
      draw(main, ['weak', 'papers']);
      ui.toast(res.read.ack || 'Read. Your weak spots are updated.');
    });
  }
})(window.StudyApp);
