/* =========================================================================
   Deckademy: study records, shared with AS Progress
   -------------------------------------------------------------------------
   Sessions, the running timer, tests and awards are kept in the AS Progress
   record in exactly the shape AS Progress uses, so both apps show the same
   things:
     sessions  { id, ts, subjectId, minutes, mode: deep|desk, topics, note, sittingTs }
     active    { mode, subjectId, startTs, sittingTs, acc: { deep, desk } }
     tests     { id, kind, title, subject (name), topic, topicId, year, sitting,
                 date (ms), score, outOf, improve, pdf }
     awards    keys like "grade:<test id>"; once shown in either app, not again
   Subjects for sessions and tests are the record's AS Progress subjects.
   Saving a deck adds any of its subjects that are missing there.
   Deckademy's own parts (notebook, ticked topics, settings) are in record.deck.
   ========================================================================= */

(function (K) {
  'use strict';

  const S = K.store;
  const MINUTE = 6e4;
  const nid = () => Math.random().toString(36).slice(2, 9);          // the AS Progress id style
  const changed = () => window.dispatchEvent(new CustomEvent('deckademy:track'));
  const rec = () => S.record();
  const edit = (change) => { const out = S.updateRecord(change); changed(); return out; };

  /* ---------- Days and durations (Dhaka days, like AS Progress) ---------- */
  const dayKey = S.dayKey;
  function dayDate(key) {                       // a local Date, only for showing the date
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function shiftDay(key, n) {
    const [y, m, d] = key.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
  }
  function shiftMonth(ym, n) {
    const [y, m] = ym.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const monthKey = (key) => key.slice(0, 7);
  // Midday in Dhaka on a given day, for sessions typed in for an earlier day
  function noonOf(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 6);
  }

  function fmtDur(minutes) {
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  }

  function clock(ms) {
    const s = Math.floor(Math.max(0, ms) / 1000);
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  /* ---------- Settings (Deckademy only) ---------- */
  const DEFAULTS = { goal: 60, wallpaper: true, glass: true, awards: true };
  const settings = () => Object.assign({}, DEFAULTS, rec() ? rec().deck.settings : {});
  function setSetting(name, value) {
    edit((r) => { r.deck.settings[name] = value; });
  }

  /* ---------- Subjects: the record's AS Progress subjects ---------- */
  function subjects(r = rec()) {
    return r ? r.subjects.filter((s) => s && s.id && s.name).map((s) => ({ id: s.id, name: s.name, topics: s.topics || [] })) : [];
  }
  function subjectName(id, r = rec()) {
    const s = subjects(r).find((x) => x.id === id);
    return s ? s.name : 'a subject';
  }
  const subjectByName = (name, r = rec()) => subjects(r).find((x) => x.name === name) || null;

  // Which AS Progress subjects a deck subject stands for
  function asNamesFor(deckSubject, level) {
    if (deckSubject.key === 'math' && (level === 'as' || level === 'a2')) return ['Pure Math 1', 'Statistics 1'];
    // AS Progress renames a subject called exactly "Mathematics" to Statistics 1, so the O Level one gets its level
    if (['Mathematics', 'Maths', 'Math'].includes(deckSubject.name)) return [`${deckSubject.name} (O Level)`];
    return [deckSubject.name];
  }

  // Adds the deck's subjects to the AS Progress record when they are missing.
  // Topics are left empty: AS Progress fills in its own topic list for the
  // subjects it knows. Nothing is ever removed.
  function ensureSubjects() {
    const user = S.currentUser();
    if (!user || !user.profile.complete || !K.ui) return;
    const wanted = [];
    K.ui.selectedSubjects(user.profile).forEach((s) => asNamesFor(s, user.profile.level).forEach((n) => { if (!wanted.includes(n)) wanted.push(n); }));
    const have = new Set(subjects().map((s) => s.name));
    const missing = wanted.filter((n) => !have.has(n));
    if (!missing.length) return;
    edit((r) => { missing.forEach((name) => r.subjects.push({ id: nid(), name, topics: [] })); });
  }

  // The deck subject (for its colour) that an AS Progress subject belongs to
  function deckKeyFor(name) {
    const user = S.currentUser();
    if (!user || !K.ui) return null;
    const hit = K.ui.selectedSubjects(user.profile).find((s) => asNamesFor(s, user.profile.level).includes(name));
    if (hit) return hit.key;
    const n = String(name).toLowerCase();
    if (n.includes('math') || n.includes('statistics')) return 'math';
    return ['physics', 'chemistry', 'biology', 'economics', 'accounting'].find((k) => n.includes(k)) || null;
  }

  /* ---------- Streak ----------
     Days with a session, a finished quiz or a ticked topic. */
  function activeDays(r) {
    const days = new Set(Object.keys(r.deck.days));
    r.sessions.forEach((s) => days.add(dayKey(s.ts)));
    return days;
  }

  function streak(r = rec()) {
    if (!r) return { current: 0, best: 0, doneToday: false, start: null };
    const days = activeDays(r);
    const today = dayKey();
    const doneToday = days.has(today);
    let cursor = doneToday ? today : shiftDay(today, -1);
    let current = 0;
    while (days.has(cursor)) { current++; cursor = shiftDay(cursor, -1); }
    const start = current ? shiftDay(cursor, 1) : null;
    let best = 0, run = 0, prev = null;
    Array.from(days).sort().forEach((d) => {
      run = prev && shiftDay(prev, 1) === d ? run + 1 : 1;
      best = Math.max(best, run);
      prev = d;
    });
    return { current, best, doneToday, start };
  }

  /* ---------- Timer (the same "active" sitting AS Progress shows) ---------- */
  const MODES = { deep: 'Deep focus', desk: 'At the desk' };

  function sitting(r = rec()) {
    const a = r && r.active;
    if (!a) return null;
    const acc = a.acc || {};
    const leg = Math.max(0, Date.now() - a.startTs);
    const deep = (acc.deep || 0) + (a.mode === 'desk' ? 0 : leg);
    const desk = (acc.desk || 0) + (a.mode === 'desk' ? leg : 0);
    return { subjectId: a.subjectId, mode: a.mode === 'desk' ? 'desk' : 'deep', deep, desk, ms: deep + desk, since: a.sittingTs || a.startTs };
  }

  function start(subjectId, mode) {
    edit((r) => {
      if (r.active || !subjectId) return;
      const now = Date.now();
      const m = MODES[mode] ? mode : 'deep';
      r.active = { mode: m, subjectId, startTs: now, sittingTs: now, acc: { deep: 0, desk: 0 } };
      r.status = { text: `${MODES[m]} on ${subjectName(subjectId, r)}`, ts: now };
      r.lastSeen = now;
    });
  }

  function switchMode(mode) {
    edit((r) => {
      const a = r.active;
      if (!a || a.mode === mode || !MODES[mode]) return;
      const now = Date.now();
      const acc = { deep: (a.acc && a.acc.deep) || 0, desk: (a.acc && a.acc.desk) || 0 };
      acc[a.mode === 'desk' ? 'desk' : 'deep'] += Math.max(0, now - a.startTs);
      r.active = { mode, subjectId: a.subjectId, startTs: now, sittingTs: a.sittingTs || a.startTs, acc };
      r.status = { text: `${MODES[mode]} on ${subjectName(a.subjectId, r)}`, ts: now };
      r.lastSeen = now;
    });
  }

  // Saves the sitting, one session per mode. Under a minute in total is not saved.
  function stop() {
    return edit((r) => {
      const s = sitting(r);
      if (!s) return null;
      const now = Date.now();
      const sittingTs = r.active.sittingTs || r.active.startTs;
      r.active = null;
      r.lastSeen = now;
      const deep = Math.round(s.deep / MINUTE);
      const desk = Math.round(s.desk / MINUTE);
      if (deep + desk < 1) return { saved: false, deep: 0, desk: 0, subjectId: s.subjectId };
      const row = (minutes, mode, ts) => ({ id: nid(), ts, subjectId: s.subjectId, minutes, mode, topics: 0, note: '', sittingTs, timed: true });
      const rows = [];
      if (deep > 0) rows.push(row(deep, 'deep', now));
      if (desk > 0) rows.push(row(desk, 'desk', now - 1));
      r.sessions = rows.concat(r.sessions);
      const parts = [];
      if (deep) parts.push(`${fmtDur(deep)} of focus`);
      if (desk) parts.push(`${fmtDur(desk)} at the desk`);
      r.status = { text: `Finished ${parts.join(' and ')} on ${subjectName(s.subjectId, r)}`, ts: now };
      return { saved: true, deep, desk, subjectId: s.subjectId };
    });
  }

  function discard() {
    edit((r) => { r.active = null; r.lastSeen = Date.now(); });
  }

  /* ---------- Sessions typed in by hand ---------- */
  function addSession({ subjectId, minutes, mode, day, note }) {
    const m = Math.round(Number(minutes));
    if (!subjectId) return { ok: false, field: 'subject', error: 'Pick a subject.' };
    if (!(m >= 1 && m <= 960)) return { ok: false, field: 'minutes', error: 'Enter between 1 minute and 16 hours.' };
    const today = dayKey();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : today;
    if (d > today) return { ok: false, field: 'day', error: 'Pick today or an earlier day.' };
    edit((r) => {
      const ts = d === today ? Date.now() : noonOf(d);
      r.sessions.unshift({ id: nid(), ts, subjectId, minutes: m, mode: MODES[mode] ? mode : 'deep', topics: 0, note: String(note || '').trim().slice(0, 200), sittingTs: ts });
      r.sessions.sort((a, b) => b.ts - a.ts);
      r.lastSeen = Date.now();
    });
    return { ok: true, minutes: m, day: d };
  }

  function removeSession(id) {
    edit((r) => { r.sessions = r.sessions.filter((s) => s.id !== id); });
  }

  // Newest first, each with its day
  const sessionsOf = (r = rec()) => (r ? r.sessions.slice().sort((a, b) => b.ts - a.ts).map((s) => Object.assign({ day: dayKey(s.ts) }, s)) : []);

  /* ---------- Time totals ---------- */
  const split = () => ({ deep: 0, desk: 0, total: 0 });
  function addTo(out, mode, minutes) {
    out[mode === 'desk' ? 'desk' : 'deep'] += minutes;
    out.total += minutes;
  }

  function daySplit(day = dayKey(), r = rec()) {
    const out = split();
    if (!r) return out;
    r.sessions.forEach((s) => { if (dayKey(s.ts) === day) addTo(out, s.mode, s.minutes); });
    const live = sitting(r);
    if (live && day === dayKey()) { addTo(out, 'deep', live.deep / MINUTE); addTo(out, 'desk', live.desk / MINUTE); }
    return out;
  }

  // ym "YYYY-MM": { days: {day: split}, subjects: {subjectId: minutes}, total: split }
  function month(ym, r = rec()) {
    const days = {}, subjectsOut = {}, total = split();
    (r ? r.sessions : []).forEach((s) => {
      const d = dayKey(s.ts);
      if (monthKey(d) !== ym) return;
      days[d] = days[d] || split();
      addTo(days[d], s.mode, s.minutes);
      addTo(total, s.mode, s.minutes);
      subjectsOut[s.subjectId] = (subjectsOut[s.subjectId] || 0) + s.minutes;
    });
    return { days, subjects: subjectsOut, total };
  }

  /* ---------- Tests and grades (AS Progress shape) ---------- */
  const KINDS = {
    class: { label: 'Class test', tag: 'class test', plural: 'Class tests' },
    coaching: { label: 'Coaching test', tag: 'coaching test', plural: 'Coaching tests' },
    topical: { label: 'Topical past paper', tag: 'topical paper', plural: 'Topical past papers' },
    yearly: { label: 'Yearly past paper', tag: 'yearly paper', plural: 'Yearly past papers' }
  };

  // Fixed bands as a guide, as in AS Progress. Real boundaries change from paper to paper.
  const SCHEMES = {
    intl: [
      { g: 'A*', min: 90 }, { g: 'A', min: 80 }, { g: 'B', min: 70 }, { g: 'C', min: 60 },
      { g: 'D', min: 50 }, { g: 'E', min: 40 }, { g: 'U', min: 0 }
    ],
    nctb: [
      { g: 'A+', min: 80 }, { g: 'A', min: 70 }, { g: 'A-', min: 60 }, { g: 'B', min: 50 },
      { g: 'C', min: 40 }, { g: 'D', min: 33 }, { g: 'F', min: 0 }
    ]
  };
  const scheme = (board) => SCHEMES[board === 'nctb' ? 'nctb' : 'intl'];
  const gradeFor = (pct, board) => (scheme(board).find((b) => pct >= b.min) || scheme(board).slice(-1)[0]).g;
  const topGrade = (board) => scheme(board)[0];
  const pctOf = (t) => (t && t.outOf > 0 ? Math.round((t.score / t.outOf) * 100) : 0);

  const SERIES = {
    cie: ['May/June', 'Oct/Nov', 'Feb/March'],          // the AS Progress list
    nctb: ['Dhaka', 'Rajshahi', 'Cumilla', 'Jashore', 'Chattogram', 'Barishal', 'Sylhet', 'Dinajpur', 'Mymensingh'],
    other: ['January', 'May/June', 'Oct/Nov']
  };
  const seriesFor = (board) => SERIES[board] || SERIES.other;

  const testDay = (t) => dayKey(t.date || t.at || Date.now());
  const testsOf = (r = rec()) => (r ? r.tests.slice().sort((a, b) => (b.date || 0) - (a.date || 0)) : []);
  const testTitle = (t) => t.title || (t.kind === 'topical' ? t.topic : t.kind === 'yearly' ? `${t.sitting || ''} ${t.year || ''}`.trim() : '') || KINDS[t.kind].label;

  // data: { id?, kind, subject (name), title, topicId, topic, sitting, year, score, outOf, day, improve }
  function saveTest(data) {
    const score = Number(data.score);
    const outOf = Number(data.outOf);
    const errors = {};
    if (!KINDS[data.kind]) errors.kind = 'Pick a kind of test.';
    if (!data.subject) errors.subject = 'Pick a subject.';
    if ((data.kind === 'class' || data.kind === 'coaching') && !String(data.title || '').trim()) errors.title = 'A test name is required.';
    if (data.kind === 'topical' && !data.topic) errors.topic = 'A topic is required.';
    if (data.kind === 'yearly' && !/^(19|20)\d\d$/.test(String(data.year || ''))) errors.year = 'A four digit year is required.';
    if (!(outOf > 0)) errors.outOf = 'The total mark is required.';
    if (!(score >= 0)) errors.score = 'The mark obtained is required.';
    else if (outOf > 0 && score > outOf) errors.score = 'The mark obtained exceeds the total.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.day || '') || data.day > dayKey()) errors.day = 'Pick today or an earlier day.';
    if (Object.keys(errors).length) return { ok: false, errors };

    const heading = data.kind === 'topical' ? data.topic : data.kind === 'yearly' ? `${data.sitting} ${data.year}` : String(data.title).trim().slice(0, 60);
    const saved = edit((r) => {
      const old = data.id ? r.tests.find((x) => x.id === data.id) : null;
      const t = Object.assign({}, old || {}, {
        id: old ? old.id : nid(),
        kind: data.kind,
        title: heading,
        subject: data.subject,
        date: new Date(data.day).getTime(),          // midnight UTC of that date, as AS Progress saves it
        score,
        outOf,
        improve: String(data.improve || '').trim().slice(0, 1000),
        pdf: old ? old.pdf || null : null
      });
      if (data.kind === 'topical') { t.topic = data.topic; t.topicId = data.topicId || undefined; } else { delete t.topic; delete t.topicId; }
      if (data.kind === 'yearly') { t.year = Number(data.year); t.sitting = data.sitting; } else { delete t.year; delete t.sitting; }
      Object.keys(t).forEach((k) => t[k] === undefined && delete t[k]);
      if (old) r.tests = r.tests.map((x) => (x.id === old.id ? t : x));
      else r.tests = [t].concat(r.tests);
      return t;
    });
    return { ok: true, test: saved };
  }

  function removeTest(id) {
    edit((r) => { r.tests = r.tests.filter((x) => x.id !== id); });
  }

  function testStats(list, board) {
    const pcts = list.map(pctOf);
    const top = topGrade(board);
    return {
      count: list.length,
      average: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : 0,
      best: pcts.length ? Math.max(...pcts) : 0,
      top: pcts.filter((p) => p >= top.min).length
    };
  }

  // A paper attached in AS Progress (kept in its "pdfs" bucket)
  function paperUrl(t) {
    if (!t || !t.pdf) return null;
    return K.cloud.fileUrl(t.pdf.path || `${t.id}.pdf`);
  }

  /* ---------- Notebook (Deckademy only) ---------- */
  function addNote(subject) {
    const note = { id: nid(), title: '', body: '', subject: subject || null, updated: Date.now() };
    S.updateRecord((r) => { r.deck.notes.unshift(note); });
    return note;
  }
  function saveNote(id, change) {
    S.updateRecord((r) => {
      const n = r.deck.notes.find((x) => x.id === id);
      if (!n) return;
      if ('title' in change) n.title = String(change.title).slice(0, 120);
      if ('body' in change) n.body = String(change.body).slice(0, 20000);
      if ('subject' in change) n.subject = change.subject || null;
      n.updated = Date.now();
      r.deck.notes.sort((a, b) => b.updated - a.updated);
    });
  }
  function removeNote(id) {
    S.updateRecord((r) => { r.deck.notes = r.deck.notes.filter((x) => x.id !== id); });
  }
  const notesOf = () => (rec() ? rec().deck.notes : []);

  /* ---------- Topic checklist (Deckademy's topics) ---------- */
  function toggleTick(key) {
    return edit((r) => {
      if (r.deck.ticks[key]) { delete r.deck.ticks[key]; return false; }
      r.deck.ticks[key] = new Date().toISOString();
      r.deck.days[dayKey()] = true;
      return true;
    });
  }
  const ticksOf = () => (rec() ? rec().deck.ticks : {});

  /* ---------- Awards ---------- */
  const STREAK_STEP = 10;
  const PRAISE = {
    streak: [
      '{n} days without missing one. That is the whole trick, {name}.',
      'A {n} day streak. Turning up is the part most people never manage.',
      '{n} straight days. Keep the chain unbroken.'
    ],
    grade: [
      '{pct}% in {subject}. That is an {grade}, {name}.',
      '{pct}% on {title}. Properly done.',
      '{subject} at {pct}%. The work is showing.'
    ]
  };
  const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  const pick = (list, seed) => list[Math.abs(seed) % list.length];

  // Grade awards use AS Progress's own keys, so a mark celebrated in one app
  // is not celebrated again in the other. Deckademy's streak counts quizzes
  // and ticks as well as sessions, so its streak awards have their own keys.
  function pendingAwards(user) {
    const r = rec();
    if (!r) return [];
    const done = new Set(r.awards);
    const out = [];
    const st = streak(r);
    if (st.current >= STREAK_STEP) {
      const n = Math.floor(st.current / STREAK_STEP) * STREAK_STEP;
      const key = `deck-streak:${st.start}:${n}`;
      if (!done.has(key)) out.push({ key, kind: 'streak', title: `${n} day streak`, text: fill(pick(PRAISE.streak, n), { name: user.nickname, n }) });
    }
    const top = topGrade(user.profile.board);
    r.tests.forEach((t) => {
      const pct = pctOf(t);
      const key = `grade:${t.id}`;
      if (pct < top.min || done.has(key)) return;
      out.push({
        key, kind: 'grade', title: `${top.g} on ${testTitle(t)}`,
        text: fill(pick(PRAISE.grade, pct + String(t.id).length), { name: user.nickname, pct, subject: t.subject || 'your test', title: testTitle(t), grade: top.g })
      });
    });
    return out;
  }

  function markAwards(keys) {
    if (!keys.length) return;
    S.updateRecord((r) => { r.awards = Array.from(new Set(r.awards.concat(keys))); });
  }

  K.track = {
    dayKey, dayDate, shiftDay, shiftMonth, monthKey, fmtDur, clock,
    settings, setSetting, DEFAULTS,
    subjects, subjectName, subjectByName, ensureSubjects, deckKeyFor,
    streak,
    MODES, sitting, start, switchMode, stop, discard,
    addSession, removeSession, sessionsOf, daySplit, month,
    KINDS, scheme, gradeFor, topGrade, pctOf, seriesFor, testDay, testsOf, testTitle, saveTest, removeTest, testStats, paperUrl,
    addNote, saveNote, removeNote, notesOf,
    toggleTick, ticksOf,
    pendingAwards, markAwards
  };
})(window.StudyApp);
