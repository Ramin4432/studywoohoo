/* =========================================================================
   Deckademy: sample data (hackathon rule: "student profile sample data")
   -------------------------------------------------------------------------
   Builds made-up accounts for the demo, with six weeks of study, tests,
   papers already read for weak spots, ticked topics, quiz scores and a
   calendar, all dated from the day it is run:
     sample_aisha   student (Cambridge AS: Mathematics, Chemistry, Physics), improving
     sample_ben     student (same subjects), slipping a little
     sample_parent  parent account that can view sample_aisha
     sample_teacher teacher account that can view both
   Password for all four: sample123

   No real names, photos or personal details. The students are not added to
   the shared roster, so the shared database boards do not list them.
   Run it from tools/sample-data.html (not linked from the app). Running it
   again overwrites the four accounts with fresh dates.
   ========================================================================= */

window.StudyApp = window.StudyApp || {};

(function (K) {
  'use strict';

  const PASSWORD = 'sample123';
  const DAY = 86400000;
  const DHAKA = 6 * 3600 * 1000;

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Same random numbers every run, so the sample looks the same
  function rng(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const dayKey = (ts) => new Date(ts + DHAKA).toISOString().slice(0, 10);
  // A time on a Dhaka day, days from today
  function at(now, daysAgo, hh, mm = 0) {
    const d = dayKey(now - daysAgo * DAY);
    return Date.parse(`${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+06:00`);
  }
  const shift = (now, days) => dayKey(now + days * DAY);
  let n = 0;
  const id = (p) => `${p}${(++n).toString(36)}`;

  function deckTopics(subjectKey) {
    const s = K.curriculum.subjectsFor('cie', 'as', null).find((x) => x.key === subjectKey);
    return s ? s.topicGroups.flatMap((g) => g.topics.map((t) => ({ group: g.name, topic: t, key: K.notes.keyOf('cie', 'as', subjectKey, g.name, t) }))) : [];
  }
  // the shared database subjects, with topics named as the deck names them
  function asSubjects() {
    const math = deckTopics('math');
    const unitTopics = (list, unitOf) => list.map((t, i) => ({ id: `t${i}${t.topic.length}`, unit: unitOf(t), name: t.topic, doneAt: null }));
    return [
      { id: 'pm1', name: 'Pure Math 1', topics: unitTopics(math.filter((t) => t.group === 'Pure Mathematics 1'), () => 'Pure Mathematics 1') },
      { id: 'st1', name: 'Statistics 1', topics: unitTopics(math.filter((t) => t.group !== 'Pure Mathematics 1'), () => 'Probability and Statistics 1') },
      { id: 'phy', name: 'Physics', topics: unitTopics(deckTopics('physics'), () => 'Physics') },
      { id: 'chm', name: 'Chemistry', topics: unitTopics(deckTopics('chemistry'), () => 'Chemistry') }
    ];
  }

  function sessions(now, r, opts) {
    const out = [];
    const subs = ['phy', 'chm', 'pm1', 'pm1', 'phy', 'st1'];
    for (let d = 41; d >= 0; d--) {
      if (opts.skip(d, r)) continue;
      const sittings = r() < opts.twoChance(d) ? 2 : 1;
      for (let k = 0; k < sittings; k++) {
        const weekend = [5, 6].includes(new Date(now - d * DAY + DHAKA).getUTCDay());
        const hour = weekend && k === 0 ? 10 + Math.floor(r() * 2) : k === 0 ? 17 + Math.floor(r() * 2) : 20 + Math.floor(r() * 2);
        const minutes = Math.round(opts.minutes(d, r) / 5) * 5;
        if (d === 0 && hour > new Date(now + DHAKA).getUTCHours() - 1) continue;          // nothing later than now
        const end = at(now, d, hour, 0) + minutes * 60000;
        const sid = subs[Math.floor(r() * subs.length)];
        out.push({ id: id('s'), ts: end, subjectId: sid, minutes, mode: r() < opts.deep ? 'deep' : 'desk', topics: 0, note: '', sittingTs: end - minutes * 60000 });
      }
    }
    return out.sort((a, b) => b.ts - a.ts);
  }

  const test = (now, kind, subject, score, outOf, daysAgo, extra = {}) => Object.assign({
    id: id('t'), kind, subject, title: '', score, outOf, date: at(now, daysAgo, 15), improve: '', pdf: null
  }, extra);

  // A paper "read" by the Weakness Spotter: parts as [q, got, max, topic, sub, type, mistake, cause]
  function read(now, daysAgo, parts) {
    const items = parts.map(([q, got, max, topic, sub, type, mistake, cause]) => ({ q, got, max, topic, sub, type, mistake: got < max ? mistake : '', cause: got < max ? cause : 'none' }));
    return {
      at: at(now, daysAgo, 18), mode: 'marked', by: 'gemini', model: 'sample',
      score: items.reduce((a, x) => a + x.got, 0), outOf: items.reduce((a, x) => a + x.max, 0),
      notes: 'Sample data, made up for the demo.', items
    };
  }

  function tasks(now, rows) {
    return rows.map(([kind, title, inDays, start, end, subject, done]) => {
      const t = { id: id('k'), kind, title, date: inDays == null ? null : shift(now, inDays), start, end, subject: subject || '', done: Boolean(done), created: now - 20 * DAY };
      if (done) t.doneAt = now - Math.abs(inDays) * DAY;
      return t;
    });
  }

  function ticksAndScores(subjectKeys, share, r) {
    const ticks = {}, scores = {};
    subjectKeys.forEach((k) => {
      const list = deckTopics(k).filter((t) => K.notes.get(t.key));
      list.slice(0, Math.ceil(list.length * share)).forEach((t, i) => {
        ticks[t.key] = Date.now() - (i + 2) * DAY;
        const total = 5;
        const best = Math.min(total, 3 + Math.floor(r() * 3));
        scores[t.key] = { best, last: best, total, tries: 1 + Math.floor(r() * 3), at: new Date(Date.now() - i * DAY).toISOString() };
        if (i % 4 === 0) scores[`${t.key}#hard`] = { best: Math.max(2, best - 2), last: Math.max(2, best - 2), total: 6, tries: 1, at: new Date(Date.now() - i * DAY).toISOString() };
      });
    });
    return { ticks, scores };
  }

  function student(now, who, pwHash, opts) {
    const r = rng(opts.seed);
    const ts = ticksAndScores(['math', 'chemistry', 'physics'], opts.ticked, r);
    const rec = {
      id: who, name: who, color: opts.color, pwHash,
      subjects: asSubjects(),
      sessions: sessions(now, r, opts.study),
      tests: opts.tests(now),
      awards: [], feed: [], praise: [], status: null, autoTheme: true,
      lastSeen: now - opts.lastSeenHours * 3600000,
      active: null,
      access: { state: 'ok', perms: { board: true, log: true, tests: true, files: true, social: true } },
      deck: {
        createdAt: new Date(now - 45 * DAY).toISOString(),
        profile: { board: 'cie', level: 'as', group: null, subjects: ['math', 'chemistry', 'physics'], complete: true },
        draft: null, ticks: ts.ticks, scores: ts.scores, days: {}, notes: [], study: {},
        tasks: tasks(now, opts.tasks),
        settings: { goal: opts.goal, guide: true },
        reads: {},
        mistakes: {}
      }
    };
    opts.reads(now, rec);
    return rec;
  }

  async function build(now = Date.now()) {
    n = 0;
    const pw = (who) => sha256(`asprogress:${who}:${PASSWORD}`);
    const gpw = (who) => sha256(`deckademy-guardian:${who}:${PASSWORD}`);

    const aisha = student(now, 'sample_aisha', await pw('sample_aisha'), {
      seed: 7, color: '#5590CC', goal: 90, ticked: 0.45, lastSeenHours: 2,
      study: { skip: (d, r) => (d > 28 && r() < 0.35) || d === 17 || d === 9, twoChance: (d) => (d < 14 ? 0.7 : 0.4), minutes: (d, r) => 30 + r() * 45 + (d < 14 ? 15 : 0), deep: 0.7 },
      tests: (t0) => [
        test(t0, 'yearly', 'Physics', 55, 75, 3, { year: 2024, sitting: 'Oct/Nov', paper: 'Paper 2: AS Level Structured Questions', variant: 2, title: 'Oct/Nov 2024, Paper 2, Variant 2', improve: 'Resolve forces first on slopes.' }),
        test(t0, 'yearly', 'Physics', 31, 40, 4, { year: 2024, sitting: 'Oct/Nov', paper: 'Paper 1: Multiple Choice', variant: 2, title: 'Oct/Nov 2024, Paper 1, Variant 2' }),
        test(t0, 'yearly', 'Pure Math 1', 60, 75, 5, { year: 2024, sitting: 'May/June', paper: 'Paper 1: Pure Mathematics 1', variant: 1, title: 'May/June 2024, Paper 1, Variant 1', improve: 'Range of fg(x): use the range of g as the domain of f.' }),
        test(t0, 'class', 'Chemistry', 31, 40, 8, { title: 'Equilibria test' }),
        test(t0, 'yearly', 'Chemistry', 46, 75, 13, { year: 2023, sitting: 'Oct/Nov', paper: 'Paper 2: AS Level Structured Questions', variant: 1, title: 'Oct/Nov 2023, Paper 2, Variant 1' }),
        test(t0, 'yearly', 'Physics', 54, 75, 16, { year: 2023, sitting: 'Feb/March', paper: 'Paper 2: AS Level Structured Questions', variant: 2, title: 'Feb/March 2023, Paper 2, Variant 2' }),
        test(t0, 'yearly', 'Physics', 27, 40, 17, { year: 2023, sitting: 'Feb/March', paper: 'Paper 1: Multiple Choice', variant: 2, title: 'Feb/March 2023, Paper 1, Variant 2' }),
        test(t0, 'topical', 'Pure Math 1', 22, 35, 19, { topic: 'Functions', title: 'Functions' }),
        test(t0, 'yearly', 'Physics', 45, 75, 24, { year: 2023, sitting: 'May/June', paper: 'Paper 2: AS Level Structured Questions', variant: 1, title: 'May/June 2023, Paper 2, Variant 1' }),
        test(t0, 'yearly', 'Physics', 24, 40, 25, { year: 2023, sitting: 'May/June', paper: 'Paper 1: Multiple Choice', variant: 1, title: 'May/June 2023, Paper 1, Variant 1' }),
        test(t0, 'coaching', 'Chemistry', 24, 40, 30, { title: 'Energetics coaching test' }),
        test(t0, 'topical', 'Physics', 20, 35, 33, { topic: 'Kinematics', title: 'Kinematics' }),
        test(t0, 'class', 'Pure Math 1', 32, 40, 37, { title: 'Quadratics test' })
      ],
      tasks: [
        ['task', 'Physics past paper: Oct/Nov 2023 Paper 2', 1, '16:00', '17:15', 'phy'],
        ['task', 'Redo projectile questions from May/June 2023', 2, '19:00', '19:45', 'phy'],
        ['event', 'Chemistry class', 1, '10:00', '11:30', 'chm'],
        ['event', 'Mock exam: Pure Mathematics 1', 9, '09:00', '10:50', 'pm1'],
        ['task', 'Flashcards: Chemical Energetics', 3, '20:00', '20:30', 'chm'],
        ['task', 'Functions topical paper (second go)', 5, '17:00', '18:00', 'pm1'],
        ['task', 'Equilibria worksheet', -2, '18:00', '19:00', 'chm'],
        ['task', 'Kinematics notes', -4, '17:00', '17:45', 'phy', true]
      ],
      reads: (t0, rec) => {
        const by = (subject, title) => rec.tests.find((t) => t.subject === subject && t.title === title);
        const phy24 = by('Physics', 'Oct/Nov 2024, Paper 2, Variant 2');
        const pm24 = by('Pure Math 1', 'May/June 2024, Paper 1, Variant 1');
        const chm23 = by('Chemistry', 'Oct/Nov 2023, Paper 2, Variant 1');
        const phyForces = by('Physics', 'Feb/March 2023, Paper 2, Variant 2');
        const phy23 = by('Physics', 'May/June 2023, Paper 2, Variant 1');
        rec.deck.reads[phy24.id] = read(t0, 3, [
          ['1(a)', 2, 2, 'Physical Quantities and Units', 'Units', 'Expressing a unit in SI base units', '', 'none'],
          ['2(b)', 1, 4, 'Kinematics', 'Projectiles', 'Range of a projectile launched at an angle', 'Used the full speed instead of the horizontal component.', 'concept'],
          ['2(c)', 2, 3, 'Kinematics', 'Projectiles', 'Maximum height of a projectile', 'Forgot that vertical speed is zero at the top.', 'method'],
          ['3(a)', 1, 3, 'Forces, Density and Pressure', 'Equilibrium', 'Resolving forces on an inclined plane', 'Swapped sin and cos for the component along the slope.', 'concept'],
          ['3(b)', 3, 3, 'Dynamics', 'Momentum', 'Conservation of momentum in a collision', '', 'none'],
          ['4', 4, 6, 'Electricity', 'Current', 'Drift velocity from I = nAvq', 'Area in mm² not converted to m².', 'careless'],
          ['5(a)', 3, 3, 'Waves', 'Wave speed', 'Using v = fλ from a graph', '', 'none'],
          ['5(b)', 2, 4, 'Superposition', 'Interference', 'Double slit fringe spacing calculation', 'Mixed up slit separation and fringe spacing.', 'method']
        ]);
        rec.deck.reads[phy23.id] = read(t0, 24, [
          ['1(b)', 1, 2, 'Physical Quantities and Units', 'Uncertainty', 'Combining percentage uncertainties', 'Added absolute uncertainties for a product.', 'concept'],
          ['2(a)', 0, 3, 'Kinematics', 'Projectiles', 'Range of a projectile launched at an angle', 'Left blank.', 'incomplete'],
          ['3', 2, 5, 'Forces, Density and Pressure', 'Equilibrium', 'Resolving forces on an inclined plane', 'Normal force taken as mg.', 'concept'],
          ['4(a)', 3, 3, 'Work, Energy and Power', 'Efficiency', 'Efficiency of a motor lifting a load', '', 'none'],
          ['6', 4, 5, 'D.C. Circuits', 'Potential dividers', 'Potential divider with a thermistor', 'Direction of change not explained.', 'method']
        ]);
        rec.deck.reads[phyForces.id] = read(t0, 16, [
          ['1', 3, 4, 'Forces, Density and Pressure', 'Moments', 'Principle of moments for a uniform beam', 'Missed the weight of the beam acting at its centre.', 'concept'],
          ['2(a)', 2, 2, 'Forces, Density and Pressure', 'Density', 'Density and pressure in a liquid', '', 'none'],
          ['2(b)', 1, 4, 'Forces, Density and Pressure', 'Equilibrium', 'Resolving forces on an inclined plane', 'Friction drawn the wrong way up the slope.', 'concept'],
          ['3', 5, 6, 'Dynamics', 'Newton\'s laws', 'Free body diagram and F = ma for connected bodies', 'Tension left out of one equation.', 'method'],
          ['4', 4, 4, 'Work, Energy and Power', 'Energy', 'Kinetic and potential energy on a slope', '', 'none'],
          ['5', 3, 4, 'Kinematics', 'Graphs', 'Displacement from a velocity-time graph', 'Counted squares below the axis as positive.', 'careless']
        ]);
        rec.deck.reads[pm24.id] = read(t0, 5, [
          ['1', 4, 4, 'Quadratics', 'Discriminant', 'Using the discriminant for the number of roots', '', 'none'],
          ['3(a)', 1, 3, 'Functions', 'Composite functions', 'Range of a composite function fg(x)', 'Used the domain of g instead of the range of g.', 'concept'],
          ['3(b)', 2, 3, 'Functions', 'Inverse functions', 'Inverse of a function with a restricted domain', 'Did not state the domain of the inverse.', 'incomplete'],
          ['5', 3, 5, 'Trigonometry', 'Equations', 'Solving trig equations in a given interval', 'Missed the second solution in the interval.', 'method'],
          ['7', 6, 6, 'Differentiation', 'Stationary points', 'Finding and classifying stationary points', '', 'none'],
          ['9(b)', 2, 4, 'Series', 'Binomial', 'Coefficient of a term in a binomial expansion', 'Sign error with the negative term.', 'careless']
        ]);
        rec.deck.reads[chm23.id] = read(t0, 13, [
          ['1(c)', 1, 3, 'Atoms, Molecules and Stoichiometry', 'Moles', 'Limiting reagent calculation', 'Used the wrong mole ratio.', 'method'],
          ['2(b)', 0, 3, 'Chemical Energetics', 'Bond enthalpy', 'Enthalpy change from bond enthalpies', 'Did bonds formed minus bonds broken.', 'concept'],
          ['2(c)', 1, 2, 'Chemical Energetics', 'Hess cycles', 'Hess cycle with enthalpies of formation', 'Arrow direction wrong in the cycle.', 'concept'],
          ['3(a)', 2, 3, 'Equilibria', 'Le Chatelier', 'Effect of pressure on equilibrium position', 'Counted moles of solid.', 'reading'],
          ['4', 3, 3, 'Chemical Bonding', 'Shapes', 'Shape and bond angle by VSEPR', '', 'none'],
          ['6(a)', 1, 4, 'Introduction to Organic Chemistry', 'Isomerism', 'Drawing structural isomers for a formula', 'Two of the isomers were the same molecule.', 'method']
        ]);
      }
    });

    const ben = student(now, 'sample_ben', await pw('sample_ben'), {
      seed: 21, color: '#74B88C', goal: 60, ticked: 0.25, lastSeenHours: 30,
      study: { skip: (d, r) => (d < 14 ? r() < 0.45 : r() < 0.2), twoChance: () => 0.25, minutes: (d, r) => 25 + r() * 35 - (d < 14 ? 5 : 0), deep: 0.5 },
      tests: (t0) => [
        test(t0, 'class', 'Physics', 24, 40, 6, { title: 'Electricity test' }),
        test(t0, 'yearly', 'Chemistry', 41, 75, 11, { year: 2023, sitting: 'May/June', paper: 'Paper 2: AS Level Structured Questions', variant: 2, title: 'May/June 2023, Paper 2, Variant 2' }),
        test(t0, 'yearly', 'Physics', 50, 75, 20, { year: 2023, sitting: 'Oct/Nov', paper: 'Paper 2: AS Level Structured Questions', variant: 3, title: 'Oct/Nov 2023, Paper 2, Variant 3' }),
        test(t0, 'class', 'Pure Math 1', 30, 40, 27, { title: 'Coordinate geometry test' })
      ],
      tasks: [
        ['task', 'Chemistry past paper: May/June 2024 Paper 2', 2, '17:00', '18:15', 'chm'],
        ['task', 'Electricity corrections', -3, '18:00', '18:45', 'phy'],
        ['task', 'Read Equilibria notes', -1, '20:00', '20:30', 'chm']
      ],
      reads: (t0, rec) => {
        rec.deck.reads[rec.tests.find((t) => t.kind === 'yearly' && t.subject === 'Chemistry').id] = read(t0, 11, [
          ['2(a)', 1, 3, 'Equilibria', 'Kc', 'Calculating Kc from equilibrium amounts', 'Used moles, not concentrations.', 'method'],
          ['2(b)', 0, 2, 'Equilibria', 'Le Chatelier', 'Effect of pressure on equilibrium position', 'Left blank.', 'incomplete'],
          ['4', 2, 4, 'Reaction Kinetics', 'Boltzmann', 'Explaining rate change with a Boltzmann distribution', 'No mention of activation energy.', 'concept']
        ]);
      }
    });

    const guardian = async (who, role, students) => ({ id: who, name: who, role, pwHash: await gpw(who), students, createdAt: now - 20 * DAY });
    const parent = await guardian('sample_parent', 'parent', ['sample_aisha']);
    const teacher = await guardian('sample_teacher', 'teacher', ['sample_aisha', 'sample_ben']);
    const viewer = (g) => ({ id: g.id, name: g.name, role: g.role, at: now - 19 * DAY });

    return {
      'u:sample_aisha': aisha,
      'u:sample_ben': ben,
      'g:sample_parent': parent,
      'g:sample_teacher': teacher,
      'share:sample_aisha': { code: 'AISHA7', made: now - 20 * DAY, viewers: [viewer(parent), viewer(teacher)] },
      'share:sample_ben': { code: 'BENX42', made: now - 20 * DAY, viewers: [viewer(teacher)] }
    };
  }

  K.sample = { build, PASSWORD };
})(window.StudyApp);
