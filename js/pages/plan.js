/* =========================================================================
   Deckademy: last-minute exam planner (#plan)
   -------------------------------------------------------------------------
   For an exam that is close:
     1. Your exam     subject, exam day, hours a day, the time to start.
     2. Papers        the student does past papers (3 or more recommended, any
                      number accepted, at least one) and
                      the AI reads each one (Weakness Spotter). The page shows
                      which are done, which need reading and which are missing.
     3. The plan      one Gemini request (the strongest free model) with the
                      picked papers question by question and the student's
                      overall data: weak spots from every paper read, topical
                      scores, the predicted grade, topics not ticked yet and
                      the last 14 days of study. It answers with:
                        start here    exactly what to review first, worst first,
                                      each tied to the questions that lost marks
                        day by day    blocks that fit the hours given
                        on the day    a few exam-day points
                      "What you are good at" is worked out here from the picked
                      papers (topics scored 80% or more), not by the AI.
   The plan is saved per subject (deck.settings.examPlans) and can be put
   into My Calendar as tasks.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const RECOMMENDED = 3;                // past papers recommended before a plan (not a limit)
  const MIN = 1;                        // the fewest read papers a plan can be made from
  const MAX_DAYS = 21;                  // a plan covers at most three weeks
  const STRONG = 0.8;                   // 80% or more of a topic's marks: a strength
  const DAY = 864e5;
  const KIND_TEXT = { review: 'Review', practice: 'Practice', paper: 'Timed paper', rest: 'Rest' };

  const esc = (v) => K.kit.esc(v);
  let draft = null;                     // { subject, examDay, hours, start, picked: [testIds] }
  let busy = { reading: null, making: false };
  let err = '';

  /* ---------- Data ---------- */
  const plans = () => T.settings().examPlans || {};
  const wholePapers = (subject) => T.testsOf().filter((t) => t.subject === subject && t.kind === 'yearly');   // yearly past papers only
  const readOf = (id) => (K.weakness ? K.weakness.readOf(id) : null);
  const daysBetween = (a, b) => Math.round((T.dayDate(b) - T.dayDate(a)) / DAY);

  function defaultSubject() {
    const list = T.subjects().map((s) => s.name);
    const score = (name) => wholePapers(name).filter((t) => readOf(t.id)).length * 10 + wholePapers(name).length;
    return list.slice().sort((a, b) => score(b) - score(a))[0] || '';
  }
  function freshDraft(subject) {
    const saved = plans()[subject];
    const papers = wholePapers(subject);
    const read = papers.filter((t) => readOf(t.id)).map((t) => t.id);
    const picked = saved && saved.papers ? saved.papers.filter((id) => papers.some((t) => t.id === id)) : read;
    return {
      subject,
      examDay: saved && saved.examDay >= T.dayKey() ? saved.examDay : T.shiftDay(T.dayKey(), 7),
      hours: saved ? saved.hours : 3,
      start: saved ? saved.start : '16:00',
      picked: picked.slice()
    };
  }

  // Topics in the picked papers: marks got and available, strongest first
  function paperTopics(ids) {
    const by = {};
    ids.forEach((id) => {
      const rd = readOf(id);
      if (!rd) return;
      rd.items.forEach((it) => {
        const x = by[it.topic] || (by[it.topic] = { topic: it.topic, got: 0, max: 0 });
        x.got += it.got;
        x.max += it.max;
      });
    });
    return Object.values(by).map((x) => Object.assign(x, { pct: Math.round((x.got / x.max) * 100) })).sort((a, b) => b.pct - a.pct);
  }
  const strengthsOf = (ids) => paperTopics(ids).filter((x) => x.max >= 3 && x.got / x.max >= STRONG).slice(0, 6);

  function studyLast14() {
    let mins = 0;
    for (let i = 0; i < 14; i++) {
      const d = T.daySplit(T.shiftDay(T.dayKey(), -i));
      mins += (d.deep || 0) + (d.desk || 0);
    }
    return mins;
  }

  // Ticked topics are done; the rest of the deck subject's topics are not yet
  function notDoneTopics(subject) {
    const user = K.store.currentUser();
    const deck = user && K.ui.selectedSubjects(user.profile).find((d) => d.key === T.deckKeyFor(subject));
    if (!deck) return [];
    const ticks = T.ticksOf();
    const out = [];
    deck.topicGroups.forEach((g) => g.topics.forEach((name) => {
      if (!ticks[K.notes.keyOf(user.profile.board, user.profile.level, deck.key, g.name, name)]) out.push(name);
    }));
    return out;
  }

  /* ---------- Asking Gemini ---------- */
  const PLAN_SCHEMA = {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'One sentence: the plan in short, speaking to the student' },
      review_first: {
        type: 'array',
        description: 'Exactly what to review first, the costliest first, 3 to 6 items',
        items: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
            type: { type: 'string', description: 'The kind of question, specific enough to practise' },
            why: { type: 'string', description: 'The evidence: which paper questions lost marks and how' },
            how: { type: 'string', description: 'One concrete way to fix it' },
            minutes: { type: 'number' }
          },
          required: ['topic', 'type', 'why', 'how', 'minutes']
        }
      },
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'YYYY-MM-DD, one of the days given' },
            focus: { type: 'string', description: 'The day in a few words' },
            blocks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  minutes: { type: 'number' },
                  what: { type: 'string', description: 'What to do, specific' },
                  kind: { type: 'string', enum: ['review', 'practice', 'paper', 'rest'] }
                },
                required: ['minutes', 'what', 'kind']
              }
            }
          },
          required: ['date', 'blocks']
        }
      },
      exam_day: { type: 'array', items: { type: 'string' }, description: '2 to 4 short points for the night before and the exam itself' }
    },
    required: ['headline', 'review_first', 'days']
  };

  function dayList(examDay) {
    const out = [];
    const n = Math.min(MAX_DAYS, Math.max(0, daysBetween(T.dayKey(), examDay)));
    for (let i = 0; i <= n; i++) out.push(T.shiftDay(T.dayKey(), i));
    if (out[out.length - 1] !== examDay) out.push(examDay);
    return out;
  }
  const weekday = (key) => T.dayDate(key).toLocaleDateString('en-GB', { weekday: 'short' });

  function prompt(d) {
    const papers = d.picked.map((id) => T.testsOf().find((t) => t.id === id)).filter((t) => t && readOf(t.id));   // only the ones the AI read
    const days = dayList(d.examDay);
    const pred = K.predict ? K.predict.predict(d.subject) : null;
    const weak = K.weakness ? K.weakness.top(10, d.subject) : [];
    const strong = strengthsOf(d.picked.filter((id) => readOf(id)));
    const notDone = notDoneTopics(d.subject);
    const topical = T.testsOf().filter((t) => t.subject === d.subject && t.kind === 'topical').slice(0, 10);
    const lines = [
      `Course: ${courseLine(d.subject)}.`,
      `Exam: ${d.examDay} (${weekday(d.examDay)}), ${daysBetween(T.dayKey(), d.examDay)} day(s) from today (${T.dayKey()}). Study time: about ${d.hours} hour(s) a day.`,
      `Plan these days, in order: ${days.map((k) => `${k} (${weekday(k)}${k === d.examDay ? ', exam day' : ''})`).join(', ')}.`,
      '',
      `The ${papers.length} past paper${papers.length === 1 ? '' : 's'} picked, read by the AI (only the questions that lost marks; q | topic > kind of question | marks | what went wrong | cause):`
    ];
    papers.forEach((t) => {
      const rd = readOf(t.id);
      lines.push(`* ${K.weakness.paperName(t)} (${T.KINDS[t.kind].label}, ${T.pctOf(t)}%):`);
      rd.items.forEach((it) => lines.push(`  ${it.q} | ${it.topic} > ${it.type} | ${it.got}/${it.max}${it.mistake ? ` | ${it.mistake}` : ''}${it.cause && it.cause !== 'none' ? ` | ${it.cause}` : ''}`));
    });
    lines.push('', 'Overall data:');
    if (weak.length) lines.push(`Weak spots over every paper read so far, worst first: ${weak.map((w) => `${w.topic} > ${w.type} (${w.lossRate}% lost)`).join('; ')}.`);
    if (strong.length) lines.push(`Strong in these papers: ${strong.map((x) => `${x.topic} ${x.pct}%`).join(', ')}.`);
    if (topical.length) lines.push(`Topical paper scores: ${topical.map((t) => `${t.topic || T.testTitle(t)} ${T.pctOf(t)}%`).join(', ')}.`);
    if (pred && pred.enough) lines.push(`Predicted grade now: ${pred.grade} (${pred.pct}%), from ${pred.count} test(s).`);
    if (notDone.length) lines.push(`Syllabus topics not ticked as done yet: ${notDone.slice(0, 30).join(', ')}.`);
    lines.push(`Study logged in the last 14 days: ${T.fmtDur(studyLast14())}.`);
    lines.push('',
      'Write a last-minute revision plan.',
      'review_first: start with exactly what this student needs to review: the kinds of question that cost the most marks in these papers (and the weak spots above), worst first. Name the paper and question numbers in why. Do not list topics they are already strong in.',
      `days: one entry per day listed, each day at most ${d.hours * 60} minutes in total. Early days fix the costliest kinds of question; mix in short practice of the strong topics so they stay sharp; if there are 4 or more days, include one timed past paper under exam conditions; the day before the exam is light (review notes, early night); the exam day has only a short warm-up.`,
      'Use only the topics and kinds of question given. Never invent past paper references or question numbers. Keep each block specific and short.');
    return lines.join('\n');
  }
  function courseLine(subject) {
    const user = K.store.currentUser();
    const p = user ? user.profile : {};
    const C = K.curriculum;
    const board = p.board && C.board(p.board);
    const level = p.board && p.level && C.level(p.board, p.level);
    return `${subject}, ${board ? board.name : 'exam board unknown'}${level ? `, ${level.name}` : ''}`;
  }

  // Checks the AI's plan: days on the list, minutes that fit, nothing empty
  function tidy(raw, d) {
    const days = dayList(d.examDay);
    const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    const mins = (v) => Math.max(5, Math.min(180, Math.round(Number(v) || 0)));
    const first = (Array.isArray(raw.review_first) ? raw.review_first : []).slice(0, 6).map((x) => ({
      topic: clean(x.topic, 80), type: clean(x.type, 120), why: clean(x.why, 300), how: clean(x.how, 300), minutes: mins(x.minutes)
    })).filter((x) => x.topic && x.how);
    const got = Array.isArray(raw.days) ? raw.days : [];
    const cap = d.hours * 60 + 15;
    const out = days.map((date, i) => {
      const src = got.find((x) => x && x.date === date) || got[i] || null;
      let total = 0;
      const blocks = (src && Array.isArray(src.blocks) ? src.blocks : []).map((b) => ({
        minutes: mins(b.minutes), what: clean(b.what, 160), kind: KIND_TEXT[b.kind] ? b.kind : 'review'
      })).filter((b) => b.what).filter((b) => { total += b.minutes; return total <= cap || b.kind === 'rest'; });
      return { date, focus: clean(src && src.focus, 80), blocks, exam: date === d.examDay };
    });
    if (!first.length || !out.some((x) => x.blocks.length)) return null;
    return {
      headline: clean(raw.headline, 240),
      first,
      days: out,
      examDay: (Array.isArray(raw.exam_day) ? raw.exam_day : []).map((x) => clean(x, 200)).filter(Boolean).slice(0, 4)
    };
  }

  async function makePlan() {
    const d = draft;
    busy.making = true;
    err = '';
    draw();
    const res = await K.ai.call('chat', {
      tier: 'top',
      system: 'You are a calm, practical exam coach for one secondary school student a few days before an exam. Plain words, specific actions, no filler. Answer in the JSON asked for.',
      contents: [{ role: 'user', parts: [{ text: prompt(d) }] }],
      json: PLAN_SCHEMA
    });
    busy.making = false;
    if (!res.ok) { err = res.error || 'The AI did not answer. Try again.'; draw(); return; }
    const plan = tidy(K.ai.jsonFrom(K.ai.textOf(res.content)) || {}, d);
    if (!plan) { err = 'The plan did not come out right. Try again.'; draw(); return; }
    const all = Object.assign({}, plans());
    all[d.subject] = { examDay: d.examDay, hours: d.hours, start: d.start, papers: d.picked.filter((id) => readOf(id)), plan, made: Date.now(), model: res.model || '', lite: Boolean(res.lite), added: false };
    T.setSetting('examPlans', all);
    draw();
    const h = K.ui.app.querySelector('#pl-plan-h');
    if (h) { h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'start' }); }
  }

  // Each block (rests left out) becomes a task in My Calendar, one after another from the start time
  function addToCalendar() {
    const saved = plans()[draft.subject];
    if (!saved) return;
    const subj = T.subjects().find((s) => s.name === draft.subject);
    let n = 0;
    saved.plan.days.forEach((day) => {
      if (day.date < T.dayKey()) return;
      let at = Number(saved.start.slice(0, 2)) * 60 + Number(saved.start.slice(3));
      day.blocks.forEach((b) => {
        if (b.kind === 'rest') { at += b.minutes; return; }
        const end = at + b.minutes;
        if (end > 23 * 60 + 59) return;
        const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const res = T.saveTask({ kind: 'task', title: `${draft.subject}: ${b.what}`.slice(0, 80), start: hhmm(at), end: hhmm(end), date: day.date, subject: subj ? subj.id : '' });
        if (res.ok) n++;
        at = end;
      });
    });
    const all = Object.assign({}, plans());
    all[draft.subject] = Object.assign({}, saved, { added: true });
    T.setSetting('examPlans', all);
    draw();
    K.ui.toast(n ? `Added ${n} task${n === 1 ? '' : 's'} to My Calendar.` : 'Nothing to add: the plan\'s days have passed.');
  }

  /* ---------- Drawing ---------- */
  function setupHTML() {
    const subs = T.subjects();
    const today = T.dayKey();
    return `
      <section class="panel pl-setup" aria-labelledby="pl-setup-h">
        <h2 class="set-h" id="pl-setup-h"><span class="pl-step" aria-hidden="true">1</span>Your exam</h2>
        <form class="pl-form" data-pl-form novalidate>
          <div class="pl-fields">
            <label class="pl-f"><span class="f-label">Subject</span>
              <select class="f-input" name="subject">${subs.map((s) => `<option${s.name === draft.subject ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
            <label class="pl-f"><span class="f-label">Exam day</span>
              <input class="f-input" type="date" name="examDay" min="${today}" max="${T.shiftDay(today, 120)}" value="${esc(draft.examDay)}"></label>
            <label class="pl-f"><span class="f-label">Hours a day</span>
              <select class="f-input" name="hours">${[1, 2, 3, 4, 5, 6, 8].map((h) => `<option value="${h}"${h === draft.hours ? ' selected' : ''}>${h} hour${h === 1 ? '' : 's'}</option>`).join('')}</select></label>
            <label class="pl-f"><span class="f-label">Start each day at</span>
              <input class="f-input" type="time" name="start" value="${esc(draft.start)}" step="900"></label>
          </div>
          <p class="hint">${(() => { const n = daysBetween(today, draft.examDay); return n <= 0 ? 'The exam is today: the plan is a short warm-up.' : `${n} day${n === 1 ? '' : 's'} to go.`; })()}</p>
        </form>
      </section>`;
  }

  function paperRow(t) {
    const rd = readOf(t.id);
    const on = draft.picked.includes(t.id);
    const reading = busy.reading === t.id;
    const hasPaper = Boolean(T.paperUrl(t));
    const state = rd ? `<span class="pl-chip is-ok">Read by AI, ${rd.items.length} parts</span>`
      : hasPaper ? '<span class="pl-chip">Not read yet</span>' : '<span class="pl-chip is-warn">No paper attached</span>';
    const act = rd ? '' : reading ? '<span class="pl-wait" role="status">Reading… up to a minute</span>'
      : hasPaper ? `<button type="button" class="btn btn-small" data-pl-read="${esc(t.id)}">Read it now</button>`
        : `<button type="button" class="btn btn-small btn-ghost" data-pl-attach="${esc(t.id)}">Attach the paper</button>`;
    return `
      <li class="pl-paper${on ? ' is-on' : ''}">
        <label class="pl-pick">
          <input type="checkbox" data-pl-pick="${esc(t.id)}"${on ? ' checked' : ''}>
          <span><strong>${esc(T.testTitle(t))}</strong><small>${esc(T.KINDS[t.kind].label)}, ${esc(K.kit.niceDay(T.dayKey(t.date), false))}, ${T.pctOf(t)}%</small></span>
        </label>
        ${state}${act}
      </li>`;
  }

  function papersHTML() {
    const list = wholePapers(draft.subject);
    const picked = draft.picked.map((id) => list.find((t) => t.id === id)).filter(Boolean);
    const ready = picked.filter((t) => readOf(t.id)).length;
    const missing = Math.max(0, RECOMMENDED - list.length);
    const dots = Math.max(RECOMMENDED, picked.length);
    return `
      <section class="panel pl-papers" aria-labelledby="pl-papers-h">
        <div class="pl-head">
          <h2 class="set-h" id="pl-papers-h"><span class="pl-step" aria-hidden="true">2</span>Do past papers</h2>
          <div class="pl-meter" role="img" aria-label="${ready} picked paper${ready === 1 ? '' : 's'} read">
            ${Array.from({ length: dots }, (_, i) => `<i class="${i < ready ? 'is-on' : ''}"></i>`).join('')}<span>${ready} read</span>
          </div>
        </div>
        <p class="hint">Yearly past papers only. Sit each one timed, have it marked, save it in My Progress (Past papers) with the PDF or photos, and let the AI read it. Pick as many as you like to plan from: 3 or more is recommended, more papers give a better plan.</p>
        ${list.length ? `<ul class="pl-list">${list.map(paperRow).join('')}</ul>` : ''}
        ${missing ? `<div class="pl-todo">
            <p><strong>${missing === RECOMMENDED ? 'No yearly past papers saved for this subject yet.' : `${missing} more paper${missing === 1 ? '' : 's'} recommended.`}</strong> Do ${missing === 1 ? 'one' : missing === 2 ? 'two' : 'three'} under exam conditions, then save ${missing === 1 ? 'it' : 'them'} with the paper attached.</p>
            <a class="btn btn-small" href="#progress" data-pl-tests>Save a past paper</a>
          </div>` : ''}
        <p class="f-err" role="alert" data-pl-err${err ? '' : ' hidden'}>${esc(err)}</p>
        <div class="pl-go">
          <button type="button" class="btn btn-primary" data-pl-make${busy.making ? ' aria-busy="true"' : ''}>${busy.making ? 'Making your plan…' : plans()[draft.subject] ? 'Make a new plan' : 'Make my plan'}</button>
          <span class="hint">${ready < MIN ? 'Pick at least one paper the AI has read.' : ready < RECOMMENDED ? `Ready with ${ready} paper${ready === 1 ? '' : 's'}. ${RECOMMENDED} or more is recommended for a better plan. Uses one request.` : `Ready with ${ready} papers. Uses one request on the strongest free Gemini model.`}</span>
        </div>
      </section>`;
  }

  function planHTML() {
    const saved = plans()[draft.subject];
    if (!saved || !saved.plan) return '';
    const p = saved.plan;
    const pred = K.predict ? K.predict.predict(draft.subject) : null;
    const papers = saved.papers.map((id) => T.testsOf().find((t) => t.id === id)).filter(Boolean);
    const avg = papers.length ? Math.round(papers.reduce((a, t) => a + T.pctOf(t), 0) / papers.length) : null;
    const strong = strengthsOf(saved.papers);
    const left = daysBetween(T.dayKey(), saved.examDay);
    const nice = (k) => T.dayDate(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return `
      <section class="panel pl-plan" aria-labelledby="pl-plan-h">
        <p class="pl-kicker">${esc(draft.subject)} exam, ${esc(nice(saved.examDay))}${left > 0 ? `, in ${left} day${left === 1 ? '' : 's'}` : left === 0 ? ', today' : ', passed'}</p>
        <h2 class="pl-title" id="pl-plan-h" tabindex="-1">${esc(p.headline || 'Your plan')}</h2>
        <div class="pl-stats">
          ${pred && pred.enough ? `<div><b>${esc(pred.grade)}</b><span>predicted now (${pred.pct}%)</span></div>` : ''}
          ${avg != null ? `<div><b>${avg}%</b><span>average of the ${papers.length === 1 ? 'paper' : `${papers.length} papers`}</span></div>` : ''}
          <div><b>${esc(T.fmtDur(studyLast14()))}</b><span>studied in the last 14 days</span></div>
        </div>

        <h3 class="pl-h">Start here</h3>
        <ol class="pl-first">
          ${p.first.map((x) => `
            <li>
              <div class="pl-first-top"><strong>${esc(x.topic)}</strong><span class="pl-min">${x.minutes} min</span></div>
              <p class="pl-type">${esc(x.type)}</p>
              ${x.why ? `<p class="pl-why">${esc(x.why)}</p>` : ''}
              <p class="pl-how">${esc(x.how)}</p>
            </li>`).join('')}
        </ol>

        ${strong.length ? `
          <h3 class="pl-h">What you are good at</h3>
          <p class="hint">From the papers planned from: topics where you scored ${Math.round(STRONG * 100)}% or more. Keep them warm, do not spend the week on them.</p>
          <ul class="pl-strong">${strong.map((x) => `<li><span>${esc(x.topic)}</span><b>${x.pct}%</b></li>`).join('')}</ul>` : ''}

        <h3 class="pl-h">Day by day</h3>
        <div class="pl-days">
          ${p.days.filter((d) => d.blocks.length).map((d) => `
            <article class="pl-day${d.exam ? ' is-exam' : ''}${d.date === T.dayKey() ? ' is-today' : ''}">
              <header><strong>${esc(nice(d.date))}</strong>${d.date === T.dayKey() ? '<em>Today</em>' : d.exam ? '<em>Exam</em>' : ''}</header>
              ${d.focus ? `<p class="pl-focus">${esc(d.focus)}</p>` : ''}
              <ul>${d.blocks.map((b) => `<li class="pl-b is-${b.kind}"><span class="pl-b-min">${b.minutes}m</span><span>${esc(b.what)}<small>${KIND_TEXT[b.kind]}</small></span></li>`).join('')}</ul>
            </article>`).join('')}
        </div>

        ${p.examDay.length ? `<h3 class="pl-h">The night before and on the day</h3><ul class="pl-tips">${p.examDay.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}

        <div class="pl-acts">
          ${saved.added ? '<span class="pl-chip is-ok">In My Calendar</span><a class="btn btn-small btn-ghost" href="#calendar">Open My Calendar</a>'
            : `<button type="button" class="btn" data-pl-cal>Add to My Calendar</button><span class="hint">Each block becomes a task from ${esc(T.fmtTime(saved.start))}.</span>`}
        </div>
        <p class="ai-note">${esc(K.ai.NOTE)}${saved.lite ? ' Written by the lighter backup model, which makes more mistakes.' : ''}</p>
      </section>`;
  }

  function draw() {
    const main = K.ui.app.querySelector('main.pl-page');
    if (!main) return;
    const box = main.querySelector('[data-pl-body]');
    const had = document.activeElement && main.contains(document.activeElement) ? document.activeElement : null;
    const keep = had && (had.dataset.plPick ? `[data-pl-pick="${CSS.escape(had.dataset.plPick)}"]` : had.name ? `[name="${had.name}"]` : had.hasAttribute('data-pl-make') ? '[data-pl-make]' : null);
    box.innerHTML = setupHTML() + papersHTML() + planHTML();
    if (keep) { const el = box.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }

  /* ---------- The page ---------- */
  K.pages.plan = function (user) {
    const ui = K.ui;
    if (!draft || !T.subjects().some((s) => s.name === draft.subject)) draft = freshDraft(defaultSubject());
    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter pl-page">
        ${K.kit.head('Exam planner', 'Exam coming up? Do past papers (3 or more recommended), let the AI read them, and get a plan that starts with exactly what you need to review.', '', '#ai')}
        <div data-pl-body></div>
      </main>`;
    draw();
    const main = ui.app.querySelector('main');
    main.addEventListener('change', (e) => {
      const f = e.target;
      if (f.name === 'subject') { draft = freshDraft(f.value); err = ''; draw(); return; }
      if (f.name === 'examDay' && /^\d{4}-\d{2}-\d{2}$/.test(f.value) && f.value >= T.dayKey()) { draft.examDay = f.value; draw(); return; }
      if (f.name === 'hours') { draft.hours = Number(f.value) || 3; return; }
      if (f.name === 'start' && /^\d{2}:\d{2}$/.test(f.value)) { draft.start = f.value; return; }
      if (f.dataset.plPick) {
        const id = f.dataset.plPick;
        draft.picked = f.checked ? draft.picked.concat([id]) : draft.picked.filter((x) => x !== id);
        draw();
      }
    });
    main.addEventListener('click', async (e) => {
      const read = e.target.closest('[data-pl-read]');
      if (read) {
        const id = read.dataset.plRead;
        busy.reading = id;
        err = '';
        draw();
        const res = await K.weakness.read(id, { mode: 'marked' });
        busy.reading = null;
        if (!res.ok) err = res.error;
        else if (!draft.picked.includes(id)) draft.picked.push(id);
        draw();
        if (res.ok) K.ui.toast(res.read.ack || `Read ${T.testTitle(res.test)}. Your weak spots are updated.`);
        return;
      }
      const attach = e.target.closest('[data-pl-attach]');
      if (attach) { K.paper.open({ testId: attach.dataset.plAttach, canSwap: true, opener: attach, onChange: draw }); return; }
      if (e.target.closest('[data-pl-tests]')) { if (K.pages.progress.show) K.pages.progress.show('tests'); return; }
      if (e.target.closest('[data-pl-make]')) {
        if (busy.making) return;
        const ready = draft.picked.filter((id) => readOf(id)).length;
        if (ready < MIN) {
          err = 'Pick at least one paper the AI has read.';
          draw();
          const p = main.querySelector('[data-pl-err]');
          if (p) p.scrollIntoView({ block: 'center' });
          return;
        }
        makePlan();
        return;
      }
      if (e.target.closest('[data-pl-cal]')) addToCalendar();
    });
  };

  // Data changed (a read finished, a test saved): redraw the parts in place
  K.pages.plan.refresh = function () {
    if (!draft) return K.ui.render();
    draft.picked = draft.picked.filter((id) => wholePapers(draft.subject).some((t) => t.id === id));
    if (!busy.making) draw();
  };
})(window.StudyApp);
