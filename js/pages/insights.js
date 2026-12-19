/* =========================================================================
   Deckademy: AI notes (#insights)
   -------------------------------------------------------------------------
   Everything the AI has noticed about the student, in one place:
     - every weak kind of question it has found, by subject and topic, with
       how often it came up, the share of marks lost, the usual cause and the
       paper questions it came from (every one at 25% of marks lost or more,
       not just the top few shown on AI Helper)
     - topics weak from topical paper scores alone
     - what it has seen them do well (topics at 80% or more in the papers)
     - the papers it has read, with its one-line note on each
   Nothing here calls the AI: it is the saved result of every read
   (deck.reads), worked out by js/weakness.js.
   ========================================================================= */

(function (K) {
  'use strict';

  const T = K.track;
  const W = () => K.weakness;
  const STRONG = 80;                    // % of a topic's marks: shown as a strength

  const esc = (v) => K.kit.esc(v);
  const nice = (key) => K.kit.niceDay(key, false);

  function strengths() {
    const reads = W().readsOf();
    const by = {};
    T.testsOf().forEach((t) => {
      const rd = reads[t.id];
      if (!rd) return;
      rd.items.forEach((it) => {
        const k = `${t.subject}|${it.topic}`;
        const x = by[k] || (by[k] = { subject: t.subject, topic: it.topic, got: 0, max: 0 });
        x.got += it.got;
        x.max += it.max;
      });
    });
    return Object.values(by).filter((x) => x.max >= 4 && (x.got / x.max) * 100 >= STRONG)
      .map((x) => Object.assign(x, { pct: Math.round((x.got / x.max) * 100) }))
      .sort((a, b) => b.pct - a.pct || b.max - a.max);
  }

  function typeHTML(ty) {
    const cause = ty.causes[0];
    return `
      <li class="in-type">
        <div class="in-type-top">
          <strong>${esc(ty.type)}</strong>
          <span class="in-rate" style="--r:${ty.lossRate}%"><i aria-hidden="true"></i>${ty.lossRate}% of marks lost</span>
        </div>
        <p class="in-meta">Seen ${ty.count} time${ty.count === 1 ? '' : 's'}${cause ? `. Usually: ${esc(cause.text)}${ty.causes.length > 1 ? ` (${cause.share}%)` : ''}` : ''}.</p>
        ${ty.examples.length ? `<ul class="in-ex">${ty.examples.map((e) => `<li><span>${esc(e.test)} Q${esc(e.q)}</span><b>${e.got}/${e.max}</b>${e.mistake ? `<small>${esc(e.mistake)}</small>` : ''}</li>`).join('')}</ul>` : ''}
      </li>`;
  }

  function subjectHTML(s) {
    const n = s.topics.reduce((a, tp) => a + tp.types.length, 0);
    return `
      <section class="panel in-subject" aria-labelledby="in-${esc(s.subject).replace(/\W+/g, '-')}">
        <div class="in-head">
          <h2 class="set-h" id="in-${esc(s.subject).replace(/\W+/g, '-')}">${esc(s.subject)}</h2>
          <p class="in-count">${n} weak kind${n === 1 ? '' : 's'} of question, from ${s.papers} paper${s.papers === 1 ? '' : 's'}</p>
        </div>
        ${s.topics.map((tp) => `
          <div class="in-topic">
            <p class="in-topic-h"><strong>${esc(tp.topic)}</strong><span>${tp.lossRate}% of marks lost${tp.fromScores ? `, ${tp.fromScores} topical score${tp.fromScores === 1 ? '' : 's'}` : ''}</span></p>
            ${tp.types.length ? `<ul class="in-types">${tp.types.map(typeHTML).join('')}</ul>` : '<p class="in-meta">From topical paper scores only. Read one of these papers to see which kinds of question.</p>'}
          </div>`).join('')}
      </section>`;
  }

  K.pages.insights = function (user) {
    const ui = K.ui;
    const sp = W().spots();                         // the same cut-off as the weak spots: 25% of marks lost
    const weakTopics = new Set();
    sp.subjects.forEach((s) => s.topics.forEach((tp) => weakTopics.add(`${s.subject}|${tp.topic}`)));
    const reads = W().readsOf();
    const papers = T.testsOf().filter((t) => reads[t.id]);
    const strong = strengths().filter((x) => !weakTopics.has(`${x.subject}|${x.topic}`));
    const kinds = sp.subjects.reduce((a, s) => a + s.topics.reduce((b, tp) => b + tp.types.length, 0), 0);
    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter in-page">
        ${K.kit.head('AI notes', 'Everything the AI has noticed about your weak spots, from every paper it has read and your topical paper scores. It is what the assistant, Hard mode and the exam planner work from.', '<a class="btn" href="#ai">Read a paper</a>', '#ai')}
        <div class="in-stats">
          <div><b>${papers.length}</b><span>paper${papers.length === 1 ? '' : 's'} read</span></div>
          <div><b>${kinds}</b><span>weak kind${kinds === 1 ? '' : 's'} of question</span></div>
          <div><b>${strong.length}</b><span>strong topic${strong.length === 1 ? '' : 's'}</span></div>
        </div>
        ${sp.subjects.length ? sp.subjects.map(subjectHTML).join('') : `
          <section class="panel"><p class="empty">Nothing yet. On AI Helper, read a marked paper, or save topical paper scores in My Progress, and what the AI notices shows here.</p></section>`}
        ${strong.length ? `
          <section class="panel" aria-labelledby="in-strong">
            <h2 class="set-h" id="in-strong">What it has seen you do well</h2>
            <p class="hint">Topics where you scored ${STRONG}% or more of the marks across the papers it read.</p>
            <ul class="in-strong">${strong.map((x) => `<li><span>${esc(x.topic)}<small>${esc(x.subject)}</small></span><b>${x.pct}%</b></li>`).join('')}</ul>
          </section>` : ''}
        ${papers.length ? `
          <section class="panel" aria-labelledby="in-papers">
            <h2 class="set-h" id="in-papers">Papers it has read</h2>
            <ul class="in-papers">${papers.map((t) => {
              const rd = reads[t.id];
              const lost = rd.items.filter((x) => x.got < x.max).length;
              return `<li><div><strong>${esc(T.testTitle(t))}</strong><small>${esc(t.subject)}, read ${esc(nice(T.dayKey(rd.at)))}, ${lost} question${lost === 1 ? '' : 's'} lost marks</small></div>${rd.ack ? `<p>${esc(rd.ack)}</p>` : ''}</li>`;
            }).join('')}</ul>
          </section>` : ''}
        <p class="ai-note">${esc(K.ai.NOTE)}</p>
      </main>`;
  };
})(window.StudyApp);
