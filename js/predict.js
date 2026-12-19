/* =========================================================================
   Deckademy: predicted grades (a formula, not AI, so it can be explained)
   -------------------------------------------------------------------------
   For each subject, from its YEARLY PAST PAPERS only (My Progress, Past
   papers). Class, coaching and topical tests are left out: only a real past
   paper covers the whole syllabus the way the exam does.

   1. Weight of each paper
        w = 0.5 ^ (days since the paper / 45)
      A paper 45 days old counts half as much as one sat today.

   2. Base   B = sum of (w x percentage) / sum of w

   3. Trend  T = slope of the results in points per 30 days, by weighted
             least squares. Used only with 3 or more papers spread over 14
             days or more, and capped at 5 points either way. It looks one
             month ahead.

   4. Predicted percentage P = B + T, kept between 0 and 100.
      Band = (1.5 x weighted spread + 6) / square root of effective number of papers,
      kept between 3 and 12 points. Few or scattered results give a wide band.
      Effective number = (sum of w)^2 / sum of w^2.

   Grades use the same bands as the tests list (A* 90, A 80, B 70, C 60,
   D 50, E 40). Real boundaries move from paper to paper.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const DAY = 86400000;
  const HALF_LIFE = 45;
  const KIND_WEIGHT = { yearly: 1 };          // only yearly past papers count
  const WHOLE = ['yearly'];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const round1 = (x) => Math.round(x * 10) / 10;

  // Share of this subject's topics ticked done (null when nothing is tickable)
  // record: another student's (parent or teacher view); else the signed-in student
  function coverage(subjectName, record) {
    const user = K.store.currentUser();
    const p = record ? record.deck.profile : user && user.profile;
    if (!p || !p.board || !K.ui || !K.notes) return null;
    const key = T.deckKeyFor(subjectName);
    const deck = key && K.ui.selectedSubjects(p).find((x) => x.key === key);
    if (!deck) return null;
    const keys = deck.topicGroups.flatMap((g) => g.topics.map((t) => K.notes.keyOf(p.board, p.level, deck.key, g.name, t))).filter((k) => K.notes.get(k));
    if (!keys.length) return null;
    const ticks = record ? record.deck.ticks : T.ticksOf();
    return { done: keys.filter((k) => ticks[k]).length, total: keys.length };
  }

  function predict(subjectName, opts = {}) {
    const now = opts.now || Date.now();
    const user = K.store.currentUser();
    const board = (opts.record ? opts.record.deck.profile.board : user && user.profile.board) || 'cie';
    const tests = (opts.tests || T.testsOf(opts.record || undefined)).filter((t) => t.subject === subjectName && t.outOf > 0 && KIND_WEIGHT[t.kind] != null);
    if (!tests.length) return { subject: subjectName, enough: false, count: 0 };

    const rows = tests.map((t) => {
      const age = Math.max(0, (now - (t.date || now)) / DAY);
      return { t, kind: t.kind, pct: (t.score / t.outOf) * 100, age, w: KIND_WEIGHT[t.kind] * Math.pow(0.5, age / HALF_LIFE) };
    });
    const sw = rows.reduce((a, r) => a + r.w, 0);
    const sw2 = rows.reduce((a, r) => a + r.w * r.w, 0);
    const base = rows.reduce((a, r) => a + r.w * r.pct, 0) / sw;
    const spread = Math.sqrt(rows.reduce((a, r) => a + r.w * (r.pct - base) ** 2, 0) / sw);
    const neff = (sw * sw) / sw2;

    // Trend from whole papers
    const whole = rows.filter((r) => WHOLE.includes(r.kind));
    let trend = 0, slope = null;
    const spanDays = whole.length ? Math.max(...whole.map((r) => r.age)) - Math.min(...whole.map((r) => r.age)) : 0;
    if (whole.length >= 3 && spanDays >= 14) {
      const W = whole.reduce((a, r) => a + r.w, 0);
      const mx = whole.reduce((a, r) => a + r.w * -r.age, 0) / W;
      const my = whole.reduce((a, r) => a + r.w * r.pct, 0) / W;
      const sxx = whole.reduce((a, r) => a + r.w * (-r.age - mx) ** 2, 0);
      const sxy = whole.reduce((a, r) => a + r.w * (-r.age - mx) * (r.pct - my), 0);
      if (sxx > 0) {
        slope = (sxy / sxx) * 30;              // points per 30 days
        trend = clamp(slope, -5, 5);
      }
    }

    const cov = coverage(subjectName, opts.record);
    const Y = 1;                                // every paper counted is a yearly past paper
    const unseen = 0;                           // a whole past paper already samples the whole syllabus

    const pct = clamp(base + trend - unseen, 0, 100);
    const band = clamp((1.5 * spread + 6) / Math.sqrt(neff), 3, 12);
    const scheme = T.scheme(board);
    const grade = T.gradeFor(Math.round(pct), board);
    const idx = scheme.findIndex((b) => b.g === grade);
    const next = idx > 0 ? scheme[idx - 1] : null;
    return {
      subject: subjectName,
      enough: true,
      count: tests.length,
      pct: Math.round(pct),
      band: Math.round(band),
      grade,
      low: T.gradeFor(Math.round(clamp(pct - band, 0, 100)), board),
      high: T.gradeFor(Math.round(clamp(pct + band, 0, 100)), board),
      next: next ? { grade: next.g, need: Math.max(1, Math.ceil(next.min - pct)) } : null,
      parts: { base: round1(base), trend: round1(trend), unseen: round1(unseen), slope: slope == null ? null : round1(slope) },
      evidence: {
        neff: round1(neff), spread: round1(spread), yearlyShare: Math.round(Y * 100),
        coverage: cov, kinds: Object.keys(KIND_WEIGHT).map((k) => ({ kind: k, n: tests.filter((t) => t.kind === k).length })).filter((x) => x.n)
      },
      latest: tests[0] ? { title: T.testTitle(tests[0]), pct: T.pctOf(tests[0]) } : null
    };
  }

  function all(opts = {}) {
    const r = opts.record || undefined;
    const names = Array.from(new Set(T.subjects(r).map((s) => s.name).concat(T.testsOf(r).map((t) => t.subject)))).filter(Boolean);
    return names.map((n) => predict(n, opts)).filter((p) => p.enough).sort((a, b) => a.subject.localeCompare(b.subject));
  }

  // One line saying how the number was reached, for the screen and the assistant
  function explain(p) {
    if (!p || !p.enough) return 'No yearly past papers yet.';
    const bits = [`weighted average ${p.parts.base}%`];
    if (p.parts.trend) bits.push(`${p.parts.trend > 0 ? '+' : ''}${p.parts.trend} for the trend`);
    if (p.parts.unseen) bits.push(`-${p.parts.unseen} for topics not done yet`);
    return `${bits.join(', ')} = ${p.pct}% (give or take ${p.band}).`;
  }

  K.predict = { predict, all, explain, coverage, KIND_WEIGHT, HALF_LIFE };
})(window.StudyApp);
