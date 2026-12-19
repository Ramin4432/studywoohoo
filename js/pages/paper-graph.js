/* =========================================================================
   Deckademy: yearly past paper graphs (K.paperGraph)
   -------------------------------------------------------------------------
   One graph per subject, one line per paper (P1, P2...). Across: the series
   ("ON 2024 V2"), oldest on the left. Up: the percentage, 0 to 100. A paper
   sat twice in the same series and variant shows the latest attempt.

   Tweak: COLOURS (line colours, checked for colour blindness on the dark
   panel), SHAPES (marker per paper), H (graph height), NEWEST_FIRST.
   ========================================================================= */

(function (K) {
  'use strict';

  const COLOURS = ['#6C9FDB', '#D17F40', '#A585E0', '#3DAA9B', '#B39A33'];
  const SHAPES = ['x', 'circle', 'square', 'diamond', 'triangle'];
  const H = 260;
  const NEWEST_FIRST = false;        // true puts the newest series on the left, as on paper
  const NOT_SET = 'Paper not set';

  const esc = (s) => K.kit.esc(s);

  // { subject: [{ paper, tag, points: [{ x, pct, test }] }], labels }
  function build(tests) {
    const P = K.papers;
    const T = K.track;
    const bySubject = {};
    tests.filter((t) => t.kind === 'yearly').forEach((t) => {
      (bySubject[t.subject] = bySubject[t.subject] || []).push(t);
    });
    return Object.keys(bySubject).sort().map((subject) => {
      const list = bySubject[subject];
      const xs = [];
      list.forEach((t) => {
        const label = P.seriesLabel(t);
        if (!xs.find((x) => x.label === label)) xs.push({ label, rank: P.seriesRank(t) * 10 + (Number(t.variant) || 0) });
      });
      xs.sort((a, b) => (NEWEST_FIRST ? b.rank - a.rank : a.rank - b.rank));
      const order = P.list(subject).map((x) => x.name);
      const papers = {};
      list.forEach((t) => {
        const name = t.paper || NOT_SET;
        const p = papers[name] || (papers[name] = { paper: name, tag: t.paper ? P.tag(t.paper) : '?', at: {} });
        const i = xs.findIndex((x) => x.label === P.seriesLabel(t));
        const had = p.at[i];
        if (!had || (t.date || 0) >= (had.date || 0)) p.at[i] = t;
      });
      const lines = Object.values(papers)
        .sort((a, b) => rankOf(order, a.paper) - rankOf(order, b.paper))
        .map((p) => ({ paper: p.paper, tag: p.tag, points: Object.keys(p.at).map(Number).sort((a, b) => a - b).map((i) => ({ x: i, pct: T.pctOf(p.at[i]), test: p.at[i] })) }));
      return { subject, labels: xs.map((x) => x.label), lines, count: list.length };
    });
  }
  const rankOf = (order, name) => (order.indexOf(name) < 0 ? 99 : order.indexOf(name));

  function marker(shape, x, y, colour) {
    const r = 5;
    if (shape === 'x') return `<path d="M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}" stroke="${colour}" stroke-width="2.4" stroke-linecap="round"/>`;
    if (shape === 'square') return `<rect x="${x - r + 0.5}" y="${y - r + 0.5}" width="${2 * r - 1}" height="${2 * r - 1}" rx="2" fill="${colour}" stroke="var(--suit)" stroke-width="2"/>`;
    if (shape === 'diamond') return `<path d="M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}Z" fill="${colour}" stroke="var(--suit)" stroke-width="2"/>`;
    if (shape === 'triangle') return `<path d="M${x} ${y - r - 1}L${x + r + 1} ${y + r}L${x - r - 1} ${y + r}Z" fill="${colour}" stroke="var(--suit)" stroke-width="2"/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}" stroke="var(--suit)" stroke-width="2"/>`;
  }

  function svg(g, width) {
    const W = Math.max(300, Math.round(width));
    const many = g.labels.length > Math.floor((W - 60) / 74);       // labels turn when they would touch
    const m = { l: 40, r: 18, t: 14, b: many ? 66 : 34 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const n = g.labels.length;
    const pad = many ? 46 : Math.min(44, iw / (2 * Math.max(1, n)));   // room for the first and last labels
    const X = (i) => m.l + (n === 1 ? iw / 2 : pad + ((iw - 2 * pad) * i) / (n - 1));
    const Y = (pct) => m.t + ih - (ih * Math.max(0, Math.min(100, pct))) / 100;
    const grid = [0, 25, 50, 75, 100].map((v) => `
      <line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="ppg-grid${v === 0 ? ' is-base' : ''}"/>
      <text x="${m.l - 8}" y="${Y(v) + 4}" class="ppg-tick" text-anchor="end">${v}</text>`).join('');
    const xl = g.labels.map((l, i) => many
      ? `<text class="ppg-tick" transform="translate(${X(i) + 4} ${H - m.b + 14}) rotate(-38)" text-anchor="end">${esc(l)}</text>`
      : `<text class="ppg-tick" x="${X(i)}" y="${H - m.b + 20}" text-anchor="middle">${esc(l)}</text>`).join('');
    const lines = g.lines.map((ln, k) => {
      const c = COLOURS[k % COLOURS.length];
      const d = ln.points.map((p, j) => `${j ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.pct).toFixed(1)}`).join('');
      return `<g class="ppg-line" data-line="${k}">
        ${ln.points.length > 1 ? `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="7 5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${ln.points.map((p) => marker(SHAPES[k % SHAPES.length], X(p.x), Y(p.pct), c)).join('')}
        ${ln.points.map((p) => `<circle class="ppg-hit" cx="${X(p.x)}" cy="${Y(p.pct)}" r="13" data-tip="${esc(`${ln.tag === '?' ? NOT_SET : ln.paper.split(':')[0]}, ${g.labels[p.x]}|${p.pct}%  (${fmt(p.test.score)}/${fmt(p.test.outOf)})`)}"/>`).join('')}
      </g>`;
    }).join('');
    return `<svg class="ppg-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${g.subject}: yearly past paper percentages by series, one line per paper`)}">${grid}${xl}${lines}</svg>`;
  }
  const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

  function legend(g) {
    return `<ul class="ppg-legend">${g.lines.map((ln, k) => `
      <li><svg width="22" height="14" aria-hidden="true"><line x1="1" x2="21" y1="7" y2="7" stroke="${COLOURS[k % COLOURS.length]}" stroke-width="2" stroke-dasharray="5 3"/>${marker(SHAPES[k % SHAPES.length], 11, 7, COLOURS[k % COLOURS.length])}</svg>${esc(ln.paper)}</li>`).join('')}</ul>`;
  }

  function table(g) {
    return `<details class="ppg-table"><summary>Show as a table</summary>
      <div class="ppg-scroll"><table>
        <thead><tr><th scope="col">Series</th>${g.lines.map((ln) => `<th scope="col">${esc(ln.tag === '?' ? NOT_SET : ln.paper.split(':')[0])}</th>`).join('')}</tr></thead>
        <tbody>${g.labels.map((l, i) => `<tr><th scope="row">${esc(l)}</th>${g.lines.map((ln) => { const p = ln.points.find((q) => q.x === i); return `<td>${p ? `${p.pct}%` : ''}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div></details>`;
  }

  // Draws the graphs for these tests into el. Returns how many were drawn.
  function draw(el, tests) {
    const groups = build(tests).filter((g) => g.count >= 2);
    if (!groups.length) { el.innerHTML = ''; el.hidden = true; return 0; }
    el.hidden = false;
    el.innerHTML = `<h2 class="rec-label">Marks by paper</h2>` + groups.map((g, i) => `
      <figure class="ppg" data-pg="${i}">
        <figcaption><span class="ppg-subj">${esc(g.subject)}</span><span class="ppg-sub">${esc(g.lines.map((l) => l.tag === '?' ? 'no paper' : l.tag).join(' and '))} marks, %</span></figcaption>
        <div class="ppg-plot"></div>
        ${g.lines.length > 1 || g.lines[0].tag !== '?' ? legend(g) : ''}
        ${table(g)}
      </figure>`).join('') +
      '<p class="hint">Add the paper (and variant) to each yearly paper to split its line. Older papers without one are under "Paper not set".</p>';
    const tip = document.createElement('div');
    tip.className = 'ppg-tip';
    tip.hidden = true;
    el.appendChild(tip);
    const paint = () => groups.forEach((g, i) => {
      const plot = el.querySelector(`[data-pg="${i}"] .ppg-plot`);
      if (plot) plot.innerHTML = svg(g, plot.clientWidth || 600);
    });
    paint();
    el.addEventListener('pointerover', (e) => {
      const hit = e.target.closest && e.target.closest('.ppg-hit');
      if (!hit) return;
      const [a, b] = hit.dataset.tip.split('|');
      tip.innerHTML = `<b>${esc(b)}</b><span>${esc(a)}</span>`;
      tip.hidden = false;
      const r = hit.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      tip.style.left = `${Math.min(box.width - 150, Math.max(0, r.left - box.left + r.width / 2 - 70))}px`;
      tip.style.top = `${r.top - box.top - 54}px`;
    });
    el.addEventListener('pointerout', (e) => { if (e.target.closest && e.target.closest('.ppg-hit')) tip.hidden = true; });
    if (el._pgObserver) el._pgObserver.disconnect();
    if (window.ResizeObserver) {
      let last = el.clientWidth;
      el._pgObserver = new ResizeObserver(() => { if (Math.abs(el.clientWidth - last) > 8) { last = el.clientWidth; paint(); } });
      el._pgObserver.observe(el);
    }
    return groups.length;
  }

  K.paperGraph = { build, draw, COLOURS };
})(window.StudyApp);
