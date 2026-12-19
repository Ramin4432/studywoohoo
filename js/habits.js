/* =========================================================================
   Deckademy: study habit charts
   -------------------------------------------------------------------------
   Drawn for the student (My Progress) and for a parent or teacher
   (js/pages/watch.js), from any record's sessions:
     Last 14 days     stacked bars: deep focus and casual studying, with the goal
     Time of day      when sittings happen over the last 30 days
     Days of the week average minutes per weekday over the last 8 weeks
   Every bar has a tooltip (data-tip, shown by K.pages.tips) and the same
   numbers are in a table under "Show as a table".
   Colours: deep focus the chart blue, casual studying a lighter step of it.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const DEEP = '#5590CC';
  const DESK = '#A9C7EC';
  const DAY = 86400000;
  const PARTS = [
    { k: 'morning', t: 'Morning', range: '5 am to 12 noon', from: 5, to: 12 },
    { k: 'afternoon', t: 'Afternoon', range: '12 noon to 5 pm', from: 12, to: 17 },
    { k: 'evening', t: 'Evening', range: '5 pm to 9 pm', from: 17, to: 21 },
    { k: 'night', t: 'Night', range: '9 pm to 5 am', from: 21, to: 29 }
  ];
  const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dhakaHour = (ts) => new Date(ts + 6 * 3600 * 1000).getUTCHours();

  function data(r, goal) {
    const today = T.dayKey();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = T.shiftDay(today, -i);
      const v = T.daySplit(d, r);
      days.push({ d, deep: v.deep, desk: v.desk, total: v.total });
    }
    const now = Date.now();
    const sessions = T.sessionsOf(r);
    const parts = PARTS.map((p) => Object.assign({ mins: 0 }, p));
    sessions.filter((s) => now - s.ts < 30 * DAY).forEach((s) => {
      let h = dhakaHour(s.ts - s.minutes * 60000);           // when the sitting started
      if (h < 5) h += 24;
      const p = parts.find((x) => h >= x.from && h < x.to);
      if (p) p.mins += s.minutes;
    });
    const wk = WEEK.map((w) => ({ w, mins: 0 }));
    sessions.filter((s) => now - s.ts < 56 * DAY).forEach((s) => {
      const i = (new Date(`${s.day}T00:00:00Z`).getUTCDay() + 6) % 7;
      wk[i].mins += s.minutes;
    });
    wk.forEach((x) => { x.avg = Math.round(x.mins / 8); });
    return { days, parts, wk, goal };
  }

  // Sentences that say what the charts show, for the screen and the AI report
  function summary(r, goal) {
    const d = data(r, goal);
    const studied = d.days.filter((x) => x.total > 0);
    const total = d.days.reduce((a, x) => a + x.total, 0);
    const deep = d.days.reduce((a, x) => a + x.deep, 0);
    const best = d.parts.slice().sort((a, b) => b.mins - a.mins)[0];
    const bestDay = d.wk.slice().sort((a, b) => b.avg - a.avg)[0];
    const met = d.days.filter((x) => x.total >= goal).length;
    return {
      daysStudied: studied.length, total, deepShare: total ? Math.round((deep / total) * 100) : 0,
      goalDays: met, bestTime: best && best.mins ? best.t.toLowerCase() : null, bestDay: bestDay && bestDay.avg ? bestDay.w : null,
      text: total
        ? `Studied on ${studied.length} of the last 14 days, ${T.fmtDur(total)} in all (${total ? Math.round((deep / total) * 100) : 0}% deep focus). Met the daily goal on ${met} day${met === 1 ? '' : 's'}.${best && best.mins ? ` Studies most in the ${best.t.toLowerCase()}.` : ''}${bestDay && bestDay.avg ? ` Best day of the week: ${bestDay.w}.` : ''}`
        : 'No study logged in the last 14 days.'
    };
  }

  function html(r, goal, opts = {}) {
    const { esc, niceDay } = K.kit;
    const d = data(r, goal);
    const id = opts.id || 'hb';
    const max = Math.max(goal, ...d.days.map((x) => x.total), 1);
    const pMax = Math.max(1, ...d.parts.map((x) => x.mins));
    const wMax = Math.max(1, ...d.wk.map((x) => x.avg));
    const sum = summary(r, goal);
    const bars = d.days.map((x) => {
      const label = niceDay(x.d, false);
      return `
        <div class="hb-col" data-tip="${esc(`${T.fmtDur(x.total)}|${label}: ${T.fmtDur(x.deep)} deep, ${T.fmtDur(x.desk)} casual studying`)}">
          <span class="hb-plot">
            <span class="hb-stack" style="height:${(x.total / max) * 100}%">
              ${x.desk ? `<i style="flex:${x.desk};--bar:${DESK}"></i>` : ''}${x.deep ? `<i style="flex:${x.deep};--bar:${DEEP}"></i>` : ''}
            </span>
          </span>
          <span class="hb-x${x.d === T.dayKey() ? ' is-today' : ''}">${esc(WEEK[(new Date(`${x.d}T00:00:00Z`).getUTCDay() + 6) % 7].charAt(0))}</span>
        </div>`;
    }).join('');
    return `
      <div class="hb-head">
        <h2 class="set-h" id="${id}-title">${esc(opts.title || 'Study habits')}</h2>
        <p class="hb-key" aria-hidden="true"><span><i style="--bar:${DEEP}"></i>Deep focus</span><span><i style="--bar:${DESK}"></i>Casual studying</span><span><i class="hb-goal-key"></i>Daily goal</span></p>
      </div>
      <p class="hb-sum">${esc(sum.text)}</p>
      <div class="hb-grid">
        <figure class="hb-fig hb-days">
          <figcaption>Last 14 days</figcaption>
          <div class="hb-cols" role="img" aria-label="${esc(`Study time for each of the last 14 days. ${sum.text}`)}">
            <span class="hb-goal" style="bottom:${(goal / max) * 100}%" aria-hidden="true"></span>
            ${bars}
          </div>
        </figure>
        <figure class="hb-fig">
          <figcaption>Time of day, last 30 days</figcaption>
          <ul class="hb-rows">${d.parts.map((p) => `
            <li data-tip="${esc(`${T.fmtDur(p.mins)}|${p.t}, ${p.range}`)}"><span class="hb-name">${p.t}</span><span class="hb-line"><i style="width:${(p.mins / pMax) * 100}%"></i></span><span class="hb-fig-n">${T.fmtDur(p.mins)}</span></li>`).join('')}
          </ul>
        </figure>
        <figure class="hb-fig">
          <figcaption>Average a day, last 8 weeks</figcaption>
          <ul class="hb-rows">${d.wk.map((w) => `
            <li data-tip="${esc(`${T.fmtDur(w.avg)}|Average ${w.w}`)}"><span class="hb-name">${w.w}</span><span class="hb-line"><i style="width:${(w.avg / wMax) * 100}%"></i></span><span class="hb-fig-n">${T.fmtDur(w.avg)}</span></li>`).join('')}
          </ul>
        </figure>
      </div>
      <details class="table-view">
        <summary>Show the last 14 days as a table</summary>
        <table>
          <thead><tr><th scope="col">Day</th><th scope="col">Deep focus</th><th scope="col">Casual studying</th><th scope="col">Total</th></tr></thead>
          <tbody>${d.days.slice().reverse().map((x) => `<tr><th scope="row">${esc(niceDay(x.d, false))}</th><td>${T.fmtDur(x.deep)}</td><td>${T.fmtDur(x.desk)}</td><td>${T.fmtDur(x.total)}</td></tr>`).join('')}</tbody>
        </table>
      </details>`;
  }

  K.habits = { html, data, summary };
})(window.StudyApp);
