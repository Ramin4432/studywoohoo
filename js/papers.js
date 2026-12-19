/* =========================================================================
   Deckademy: which paper a yearly past paper is (K.papers)
   -------------------------------------------------------------------------
   A yearly past paper is saved with its paper (component) and, for
   Cambridge, its variant: "Physics, Paper 2, Variant 3, Oct/Nov 2024".

   The papers come from the curriculum (js/curriculum.js) for AS and A2. An
   A2 student also gets the AS papers, since the full A Level includes them.
   O Level / International GCSE papers are listed here. Practical exams sat
   in a lab or at a computer are left out (PRACTICAL): only written papers
   are practised from past papers.

   Variants: Cambridge only (1, 2 or 3; the second digit of a component code
   such as 9702/23). Edexcel and Oxford AQA do not use variants.
   ========================================================================= */

(function (K) {
  'use strict';

  // O Level (Cambridge) and International GCSE (Oxford AQA, Edexcel), by subject key
  const O_PAPERS = {
    cie: {
      bangla: ['Paper 1: Composition and Translation', 'Paper 2: Language Usage and Comprehension'],
      english: ['Paper 1: Writing', 'Paper 2: Reading'],
      math: ['Paper 1', 'Paper 2'],
      addmath: ['Paper 1', 'Paper 2'],
      chemistry: ['Paper 1: Multiple Choice', 'Paper 2: Theory', 'Paper 3: Practical Test', 'Paper 4: Alternative to Practical'],
      physics: ['Paper 1: Multiple Choice', 'Paper 2: Theory', 'Paper 3: Practical Test', 'Paper 4: Alternative to Practical'],
      economics: ['Paper 1: Multiple Choice', 'Paper 2: Structured Questions'],
      business: ['Paper 1: Short Answer and Data Response', 'Paper 2: Case Study'],
      cs: ['Paper 1: Computer Systems', 'Paper 2: Algorithms, Programming and Logic'],
      accounting: ['Paper 1: Multiple Choice', 'Paper 2: Structured Written Paper']
    },
    oxaqa: {
      english: ['Paper 1', 'Paper 2'],
      math: ['Paper 1 (Non-calculator)', 'Paper 2 (Calculator)'],
      chemistry: ['Paper 1', 'Paper 2'],
      physics: ['Paper 1', 'Paper 2'],
      economics: ['Paper 1', 'Paper 2'],
      business: ['Paper 1', 'Paper 2'],
      cs: ['Paper 1: Programming', 'Paper 2: Computing Concepts'],
      accounting: ['Paper 1', 'Paper 2']
    },
    edexcel: {
      bangla: ['Paper 1'],
      english: ['Paper 1: Non-fiction and Transactional Writing', 'Paper 2: Poetry and Prose and Imaginative Writing'],
      math: ['Paper 1H', 'Paper 2H', 'Paper 1F', 'Paper 2F'],
      addmath: ['Paper 1', 'Paper 2'],
      chemistry: ['Paper 1C', 'Paper 2C'],
      physics: ['Paper 1P', 'Paper 2P'],
      economics: ['Paper 1', 'Paper 2'],
      business: ['Paper 1', 'Paper 2'],
      cs: ['Paper 1: Principles of Computer Science', 'Paper 2: Application of Computational Thinking'],
      accounting: ['Paper 1', 'Paper 2']
    }
  };
  const FALLBACK = ['Paper 1', 'Paper 2', 'Paper 3'];

  // Exams sat in a lab or at a computer: no written past paper, so not offered.
  // Written papers about practical work stay (Cambridge Alternative to Practical,
  // Planning, Analysis and Evaluation; Edexcel Practical Skills units, which are written).
  const PRACTICAL = /Practical Test|Advanced Practical Skills|: Practical$|Practical Programming/i;

  const VARIANT_BOARDS = ['cie'];
  const VARIANTS = [1, 2, 3];

  const SERIES_SHORT = { 'May/June': 'MJ', 'Oct/Nov': 'ON', 'Feb/March': 'FM', January: 'Jan' };
  const SERIES_ORDER = { January: 0, 'Feb/March': 1, 'May/June': 2, 'Oct/Nov': 3 };

  const profileOf = (record) => (record ? record.deck.profile : (K.store.currentUser() || {}).profile) || {};

  // A subject that is one paper of a course: "Pure Math 1", "Statistics 2", "Mechanics 1".
  // Returns a test for the paper names that belong to it, or null for a whole course.
  function partOf(subjectName) {
    const m = String(subjectName || '').toLowerCase().match(/\b(pure|stat|statistics|stats|prob|probability|mech|mechanics|decision)\D*?(\d)\b/);
    if (!m) return null;
    const kind = m[1].startsWith('pure') ? 'pure' : /^(stat|prob)/.test(m[1]) ? 'stat' : m[1].startsWith('mech') ? 'mech' : 'dec';
    const word = { pure: 'pure mathematics', stat: 'statistics', mech: 'mechanics', dec: 'decision' }[kind];
    const letter = { pure: 'P', stat: 'S', mech: 'M', dec: 'D' }[kind];
    const n = m[2];
    return (name) => new RegExp(`${word}\\s*${n}\\b`, 'i').test(name) || (!/^paper/i.test(name) && tag(name) === `${letter}${n}`);
  }

  // The written papers for a subject: [{ name, tag }]
  function list(subjectName, record) {
    const p = profileOf(record);
    const key = K.track.deckKeyFor(subjectName);
    let names = null;
    if (p.board && p.level && key && K.curriculum) {
      const subj = K.curriculum.subjectsFor(p.board, p.level, p.group).find((s) => s.key === key);
      if (subj && subj.papers) {
        names = p.level === 'a2' ? (subj.buildsOn || []).concat(subj.papers) : subj.papers;   // A2: the AS papers too
        // A subject that is one paper ("Pure Math 1", "Statistics 1") gets only that paper,
        // looked for in both AS and A2 (Pure Math 3 and Statistics 2 are A2 papers)
        const part = partOf(subjectName);
        if (part && p.level !== 'o') {
          const both = ['as', 'a2'].flatMap((lv) => ((K.curriculum.subjectsFor(p.board, lv, p.group).find((s) => s.key === key) || {}).papers || []));
          const only = both.filter(part);
          if (only.length) names = only;
        }
      } else if (p.level === 'o') names = (O_PAPERS[p.board] || {})[key] || null;
    }
    names = (names && names.length ? names : FALLBACK).filter((n) => !PRACTICAL.test(n));
    return names.map((name) => ({ name, tag: tag(name) }));
  }

  // A short label: "Paper 1: Pure Mathematics 1" -> "P1", "Unit P2: ..." -> "P2",
  // "Unit 3: ..." -> "U3", "Pure Mathematics 1 (P1)" -> "P1", "Paper 1H" -> "P1H"
  function tag(name) {
    const s = String(name || '').trim();
    let m = s.match(/\(([A-Z]{1,3}\d{1,2})\)$/);
    if (m) return m[1];
    const head = s.split(':')[0].trim();
    m = head.match(/^Paper\s+(\w+)/i);
    if (m) return `P${m[1].toUpperCase()}`;
    m = head.match(/^Unit\s+([A-Z]+\d+)$/i);
    if (m) return m[1].toUpperCase();
    m = head.match(/^Unit\s+(\d+)$/i);
    if (m) return `U${m[1]}`;
    return head.slice(0, 8);
  }

  const hasVariants = (record) => VARIANT_BOARDS.includes(profileOf(record).board);

  // "Oct/Nov 2024, Paper 2, Variant 3": in full, for the AI and the mistakes bucket
  function ref(t) {
    if (!t || t.kind !== 'yearly') return t ? K.track.testTitle(t) : '';
    const bits = [`${t.sitting || ''} ${t.year || ''}`.trim()];
    if (t.paper) bits.push(t.paper.split(':')[0].trim());
    if (t.variant) bits.push(`Variant ${t.variant}`);
    return bits.filter(Boolean).join(', ');
  }
  // "ON 2024 V3": a graph label
  const seriesLabel = (t) => `${SERIES_SHORT[t.sitting] || t.sitting || ''} ${t.year || ''}${t.variant ? ` V${t.variant}` : ''}`.trim();
  // For sorting series in time: year, then the month of the series
  const seriesRank = (t) => (Number(t.year) || 0) * 10 + (SERIES_ORDER[t.sitting] != null ? SERIES_ORDER[t.sitting] : 2);

  // Matches what a person typed ("paper 2", "p2", "2", "unit 3", "S1") to a paper of the subject
  function find(subjectName, said, record) {
    const papers = list(subjectName, record);
    const raw = String(said || '').trim();
    if (!raw) return null;
    const exact = papers.find((x) => x.name.toLowerCase() === raw.toLowerCase());
    if (exact) return exact;
    let t = raw.toUpperCase().replace(/\s+/g, '');
    t = t.replace(/^PAPER/, 'P').replace(/^UNIT(\d)/, 'U$1').replace(/^UNIT/, '');
    if (/^\d/.test(t)) t = `P${t}`;
    return papers.find((x) => x.tag === t) || papers.find((x) => x.tag === t.replace(/^P/, 'U')) || null;
  }

  // The paper's number for a table: "Paper 2: ..." -> "2", "Unit 3" -> "Unit 3", "Statistics 1 (S1)" -> "S1"
  function number(t) {
    if (!t || !t.paper) return '';
    const head = String(t.paper).split(':')[0].trim();
    const m = head.match(/^Paper\s+(\w+)$/i);
    return m ? m[1] : /^Unit\s+\d+$/i.test(head) ? head : tag(t.paper);
  }

  K.papers = { list, tag, number, partOf, ref, seriesLabel, seriesRank, hasVariants, find, VARIANTS, PRACTICAL, O_PAPERS };
})(window.StudyApp);
