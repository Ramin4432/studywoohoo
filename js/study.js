/* =========================================================================
   Deckademy: the study screen
   -------------------------------------------------------------------------
   Opens over any page for one syllabus topic, with three modes:
     Notes       the key points
     Flashcards  flip a card to check yourself, step through the set
     Quiz        multiple choice, one question at a time, with a score and a
                 clock; Normal or Hard mode (harder AI questions, less time)

   Notes come from js/notes/*.js. They were written with AI help, so the
   screen always says so (hackathon rule). Answer options are shuffled on
   every attempt, so the position of the right answer gives nothing away.

   "Edit notes" and "Edit flashcards" let the student take out built-in
   notes or cards they do not want, and add their own: typed in, or from a
   file (.txt or .md for notes, one per line; .csv or .txt for cards, one
   "question, answer" per line). Their own are marked "Yours" and saved in
   their record (js/track.js, studyOf). Built-in ones can be brought back.
   Notes also hold PDFs and photos (class handouts, scanned pages): added
   with "Add a PDF", viewed right inside the Notes tab, or opened full size.
   ========================================================================= */

(function (K) {
  'use strict';

  const NT = K.notes;
  const S = K.store;
  const AI_NOTE = 'Written with AI help. AI can make mistakes, so check anything important against your textbook or teacher.';
  const LETTERS = ['A', 'B', 'C', 'D'];
  const FILE_ACCEPT = 'application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif';
  const FILE_ICON = {
    pdf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 13h5M9.5 16.5h5"/></svg>',
    img: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l4.5-4.5 3 3 2.5-2.5L19 17"/></svg>'
  };
  const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
  const isImg = (f) => /^image\//.test(f.type || '') || /\.(png|jpe?g|webp|gif)$/i.test(f.name || '');

  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const ICON = {
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    spark: '<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4z"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>'
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

  let st = null;   // state of the open study screen

  /* ---------- Open and close ---------- */
  function open({ key, topic, subject, colour, opener, onClose, tab }) {
    const built = NT.get(key);
    if (!built) return false;
    if (st) close(true);

    const own = K.track.studyOf(key);
    st = {
      key, topic, subject, opener, onClose,
      data: { points: own.points, cards: own.cards, quiz: built.quiz },
      own,
      tab: tab || 'notes',
      cards: own.cards.slice(), card: 0, flipped: false,
      editing: null,
      quiz: null
    };

    const root = document.createElement('div');
    root.className = 'study';
    root.innerHTML = `
      <div class="study-backdrop" data-study-close></div>
      <section class="study-panel" role="dialog" aria-modal="true" aria-labelledby="study-title" style="--c:${esc(colour || '#8FB4DE')}">
        <header class="study-head">
          <div class="study-titles">
            <p class="study-subject">${esc(subject)}</p>
            <h2 id="study-title" tabindex="-1">${esc(topic)}</h2>
          </div>
          <button type="button" class="study-x" data-study-close aria-label="Close study screen">${svg('close')}</button>
        </header>
        <p class="study-ai">${svg('spark')}<span>${esc(AI_NOTE)}</span></p>
        <div class="study-tabs" role="tablist" aria-label="Study mode">
          ${tabButton('notes', 'Notes')}
          ${tabButton('cards', 'Flashcards')}
          ${tabButton('quiz', 'Quiz')}
        </div>
        <div class="study-body" id="study-body" role="tabpanel"></div>
      </section>`;

    document.body.appendChild(root);
    document.body.classList.add('has-study');
    Array.from(document.body.children).forEach((el) => {
      if (el !== root && el.tagName !== 'SCRIPT') { el.dataset.studyInert = el.inert ? 'keep' : 'set'; el.inert = true; }
    });

    st.root = root;
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    root.addEventListener('change', onUpload);
    show(st.tab, false);
    requestAnimationFrame(() => root.querySelector('#study-title').focus({ preventScroll: true }));
    return true;
  }

  function close(silent) {
    if (!st) return;
    const { root, opener, onClose } = st;
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKey);
    root.removeEventListener('change', onUpload);
    Array.from(document.body.children).forEach((el) => {
      if (el.dataset.studyInert === 'set') el.inert = false;
      delete el.dataset.studyInert;
    });
    document.body.classList.remove('has-study');
    stopClock();
    st = null;

    if (reducedMotion || silent) root.remove();
    else {
      root.classList.add('is-leaving');
      setTimeout(() => root.remove(), 220);
    }
    if (!silent) {
      const openerKey = opener && opener.getAttribute && opener.getAttribute('data-study-key');
      if (onClose) onClose();
      // The page may have redrawn; find the same topic button again
      const target = opener && document.contains(opener) ? opener
        : openerKey ? document.querySelector(`[data-study-key="${CSS.escape(openerKey)}"]`) : null;
      if (target) target.focus({ preventScroll: true });
    }
  }

  function tabButton(id, label) {
    return `<button type="button" role="tab" class="study-tab" id="tab-${id}" data-tab="${id}" aria-controls="study-body">${label}<span class="tab-extra" data-extra="${id}"></span></button>`;
  }

  /* ---------- Tabs ---------- */
  function show(tab, moveFocus = true) {
    st.tab = tab;
    st.root.querySelectorAll('.study-tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const body = st.root.querySelector('.study-body');
    body.setAttribute('aria-labelledby', `tab-${tab}`);
    updateExtras();
    if (tab !== st.editing) st.editing = null;
    if (tab === 'notes') { body.innerHTML = notesHTML(); drawNotePdf(body); }
    if (tab === 'cards') { st.flipped = false; body.innerHTML = cardsHTML(); }
    // Leaving a timed quiz part way ends it (no peeking at the notes), so it starts again from the modes
    if (tab !== 'quiz') { stopClock(); if (st.quiz && !st.quiz.done) st.quiz = null; }
    if (tab === 'quiz') { if (!st.quiz || st.quiz.done || st.quiz.loading) chooseQuiz(); body.innerHTML = quizHTML(); }
    body.scrollTop = 0;
    if (moveFocus) {
      const first = body.querySelector('[data-autofocus]');
      if (first) first.focus({ preventScroll: true });
    }
  }

  function updateExtras() {
    const score = S.scores()[st.key];
    st.root.querySelector('[data-extra="cards"]').textContent = String(st.cards.length);
    st.root.querySelector('[data-extra="quiz"]').textContent = score ? `Best ${score.best}/${score.total}` : '';
  }

  /* ---------- Notes ---------- */
  const YOURS = '<span class="own-tag">Yours</span>';
  function notesHTML() {
    const pts = st.data.points;
    const editingNow = st.editing === 'notes';
    return `
      <div class="own-bar">
        <p class="own-count">${pts.length ? `${pts.length} ${pts.length === 1 ? 'note' : 'notes'}` : 'No notes'}</p>
        <button type="button" class="btn btn-small${editingNow ? ' btn-primary' : ' btn-ghost'}" data-own="edit-notes" aria-pressed="${editingNow}">${editingNow ? 'Done editing' : 'Edit notes'}</button>
      </div>
      ${pts.length ? `
        <ul class="study-points${editingNow ? ' is-editing' : ''}">
          ${pts.map((p) => `<li><span class="pt-text">${esc(p.text)}${p.own ? YOURS : ''}</span>${editingNow ? `<button type="button" class="pt-del" data-del-point="${esc(p.id)}" aria-label="Delete note: ${esc(p.text.slice(0, 60))}">${svg('close')}</button>` : ''}</li>`).join('')}
        </ul>` : `<p class="own-empty">${st.own.hidden.points ? 'You took out the built-in notes for this topic.' : 'No notes for this topic yet.'} Add your own with Edit notes.</p>`}
      ${filesHTML(editingNow)}
      ${editingNow ? ownNotesForm() : `
        <div class="study-next">
          <p>Read them through, then test yourself.</p>
          <div class="study-next-btns">
            <button type="button" class="btn btn-ghost btn-small" data-go="cards" data-autofocus>Flashcards</button>
            <button type="button" class="btn btn-primary btn-small" data-go="quiz">Take the quiz</button>
          </div>
        </div>`}`;
  }

  // The topic's PDFs and photos, each opened right here
  function filesHTML(editingNow) {
    const files = st.own.files || [];
    const user = S.currentUser();
    const canFiles = !user || !user.perms || user.perms.files !== false;
    if (st.viewFile && !files.some((f) => f.id === st.viewFile)) st.viewFile = null;
    const open = files.find((f) => f.id === st.viewFile);
    let viewer = '';
    if (open) {
      const url = K.cloud.fileUrl(open.path);
      viewer = `
        <div class="nf-view">
          ${isImg(open) ? `<img class="nf-img" src="${esc(url)}" alt="${esc(open.name)}">`
            : navigator.pdfViewerEnabled ? `<iframe class="nf-frame" src="${esc(url)}#view=FitH" title="${esc(open.name)}"></iframe>`
              : `<div class="nf-pages" data-nf-pages="${esc(url)}"></div>`}
          <div class="nf-view-acts">
            <button type="button" class="btn btn-small" data-nf-full="${esc(open.id)}">Open full size</button>
            <a class="btn btn-small btn-ghost" href="${esc(url)}" target="_blank" rel="noopener">Open in a new tab</a>
          </div>
        </div>`;
    }
    return `
      <section class="nf" aria-labelledby="nf-h">
        <div class="nf-head">
          <h3 class="nf-h" id="nf-h">PDFs and photos</h3>
          ${canFiles ? `<label class="btn btn-small btn-ghost file-btn" data-nf-add>Add a PDF<input type="file" accept="${FILE_ACCEPT}" data-upload="file"></label>` : ''}
        </div>
        <p class="f-err" data-nf-err hidden></p>
        ${files.length ? `
          <ul class="nf-list">
            ${files.map((f) => {
              const on = f.id === st.viewFile;
              return `<li class="nf-item${on ? ' is-open' : ''}">
                <span class="nf-ico">${isImg(f) ? FILE_ICON.img : FILE_ICON.pdf}</span>
                <span class="nf-name">${esc(f.name)}<small>${fileSize(f.size)}</small></span>
                <button type="button" class="btn btn-small${on ? ' btn-primary' : ' btn-ghost'}" data-nf-view="${esc(f.id)}" aria-expanded="${on}">${on ? 'Hide' : 'View'}</button>
                ${editingNow ? `<button type="button" class="pt-del" data-nf-del="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">${svg('close')}</button>` : ''}
              </li>`;
            }).join('')}
          </ul>${viewer}` : `<p class="nf-empty">Keep handouts and scanned pages for this topic here, as a PDF or a photo up to 15 MB. They open right inside the notes.</p>`}
      </section>`;
  }

  function builtButtons(kind, label) {
    const shown = st.own.builtShown[kind];
    const hidden = st.own.hidden[kind];
    return `
      <div class="own-row own-built">
        ${shown ? `<button type="button" class="btn btn-small btn-ghost btn-danger" data-own="hide-${kind}">Take out all built-in ${label}</button>` : ''}
        ${hidden ? `<button type="button" class="btn btn-small btn-ghost" data-own="restore-${kind}">Bring back ${hidden} built-in ${hidden === 1 ? label.replace(/s$/, '') : label}</button>` : ''}
      </div>`;
  }

  function ownNotesForm() {
    return `
      <div class="own-add">
        <label class="f-label" for="own-points">Add your own notes</label>
        <p class="hint">One note per line.</p>
        <textarea class="f-input" id="own-points" rows="4" maxlength="20000" data-autofocus></textarea>
        <p class="f-err" data-own-err hidden></p>
        <div class="own-row">
          <button type="button" class="btn btn-small btn-primary" data-own="add-points">Add notes</button>
          <label class="btn btn-small btn-ghost file-btn">Upload notes<input type="file" accept=".txt,.md,text/plain,text/markdown" data-upload="points"></label>
        </div>
        <p class="hint">Upload a .txt or .md file. Each line becomes a note; bullet marks are dropped.</p>
        ${builtButtons('points', 'notes')}
      </div>`;
  }

  /* ---------- Flashcards ---------- */
  function cardsHTML() {
    if (st.editing === 'cards') return cardsEditHTML();
    const n = st.cards.length;
    const bar = `
      <div class="own-bar">
        <p class="own-count">${n ? `${n} ${n === 1 ? 'card' : 'cards'}` : 'No flashcards'}</p>
        <button type="button" class="btn btn-small btn-ghost" data-own="edit-cards" aria-pressed="false">Edit flashcards</button>
      </div>`;
    if (!n) return `${bar}<p class="own-empty">${st.own.hidden.cards ? 'You took out the built-in flashcards for this topic.' : 'No flashcards for this topic yet.'} Add your own with Edit flashcards.</p>`;
    if (st.card >= n) st.card = n - 1;
    const c = st.cards[st.card];
    return `
      ${bar}
      <div class="fc-stage">
        <button type="button" class="fc ${st.flipped ? 'is-flipped' : ''}" data-fc="flip" data-autofocus
          aria-label="${st.flipped ? `Answer: ${esc(c.a)}. Press to see the question again.` : `Question: ${esc(c.q)}. Press to reveal the answer.`}">
          <span class="fc-inner" aria-hidden="true">
            <span class="fc-face fc-front">
              <span class="fc-tag">Question${c.own ? ', yours' : ''}</span>
              <span class="fc-text">${esc(c.q)}</span>
              <span class="fc-hint">Tap or press Space to flip</span>
            </span>
            <span class="fc-face fc-back">
              <span class="fc-tag">Answer</span>
              <span class="fc-text">${esc(c.a)}</span>
            </span>
          </span>
        </button>
      </div>
      <div class="fc-nav">
        <button type="button" class="round-btn" data-fc="prev" aria-label="Previous card" ${st.card === 0 ? 'disabled' : ''}>${svg('prev')}</button>
        <div class="fc-dots" aria-label="Card ${st.card + 1} of ${n}">
          ${n <= 24 ? st.cards.map((_, i) => `<span class="${i === st.card ? 'on' : ''}"></span>`).join('') : ''}
        </div>
        <button type="button" class="round-btn" data-fc="next" aria-label="Next card" ${st.card === n - 1 ? 'disabled' : ''}>${svg('next')}</button>
      </div>
      <p class="fc-count" aria-live="polite">Card ${st.card + 1} of ${n}</p>
      <div class="fc-tools">
        <button type="button" class="link-btn" data-fc="shuffle">${svg('shuffle')}Shuffle</button>
        ${st.card === n - 1 ? '<button type="button" class="btn btn-primary btn-small" data-go="quiz">Take the quiz</button>' : ''}
      </div>`;
  }

  function cardsEditHTML() {
    const list = st.data.cards;
    return `
      <div class="own-bar">
        <p class="own-count">${list.length ? `${list.length} ${list.length === 1 ? 'card' : 'cards'}` : 'No flashcards'}</p>
        <button type="button" class="btn btn-small btn-primary" data-own="edit-cards" aria-pressed="true">Done editing</button>
      </div>
      ${list.length ? `
        <ul class="own-cards">
          ${list.map((c) => `
            <li class="own-card">
              <span class="own-q">${esc(c.q)}${c.own ? YOURS : ''}</span>
              <span class="own-a">${esc(c.a)}</span>
              <button type="button" class="pt-del" data-del-card="${esc(c.id)}" aria-label="Delete card: ${esc(c.q.slice(0, 60))}">${svg('close')}</button>
            </li>`).join('')}
        </ul>` : ''}
      <div class="own-add">
        <p class="f-label">Add a flashcard</p>
        <div class="own-two">
          <label><span class="sr-only">Question</span><textarea class="f-input" id="own-q" rows="2" maxlength="300" placeholder="Question" data-autofocus></textarea></label>
          <label><span class="sr-only">Answer</span><textarea class="f-input" id="own-a" rows="2" maxlength="300" placeholder="Answer"></textarea></label>
        </div>
        <p class="f-err" data-own-err hidden></p>
        <div class="own-row">
          <button type="button" class="btn btn-small btn-primary" data-own="add-card">Add card</button>
          <label class="btn btn-small btn-ghost file-btn">Upload flashcards<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values" data-upload="cards"></label>
        </div>
        <p class="hint">Upload a .csv or .txt file with one card per line: the question, a comma, then the answer. A tab, " | " or " - " between them works too.</p>
        ${builtButtons('cards', 'flashcards')}
      </div>`;
  }

  /* ---------- Your own notes and cards ---------- */
  // Reads the topic's notes and cards again after a change, keeping the card in view where it can
  function reload() {
    const built = NT.get(st.key);
    st.own = K.track.studyOf(st.key);
    st.data = { points: st.own.points, cards: st.own.cards, quiz: built.quiz };
    const ids = new Set(st.own.cards.map((c) => c.id));
    const kept = st.cards.filter((c) => ids.has(c.id));
    const known = new Set(kept.map((c) => c.id));
    st.cards = kept.concat(st.own.cards.filter((c) => !known.has(c.id)));
    if (st.card >= st.cards.length) st.card = Math.max(0, st.cards.length - 1);
    updateExtras();
  }
  function redrawBody(focusSel) {
    const body = st.root.querySelector('.study-body');
    const y = body.scrollTop;
    body.innerHTML = st.tab === 'notes' ? notesHTML() : cardsHTML();
    body.scrollTop = y;
    drawNotePdf(body);
    const el = focusSel && body.querySelector(focusSel);
    if (el) el.focus({ preventScroll: true });
  }
  function ownError(text) {
    const p = st.root.querySelector('[data-own-err]');
    if (!p) return;
    p.textContent = text || '';
    p.hidden = !text;
  }

  // One note per line; bullets and numbers at the start are dropped
  function parseNotes(text) {
    return String(text).split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  }
  // One card per line: question and answer split by a tab, a comma (CSV, quotes allowed), " | " or " - "
  function parseCards(text) {
    const out = [];
    String(text).split(/\r?\n/).forEach((line, i) => {
      const l = line.trim();
      if (!l) return;
      let pair = null;
      if (l.includes('\t')) pair = splitOnce(l, '\t');
      else if (l.includes(',')) pair = csvPair(l);
      else if (l.includes(' | ')) pair = splitOnce(l, ' | ');
      else if (l.includes(' - ')) pair = splitOnce(l, ' - ');
      if (!pair || !pair[0] || !pair[1]) return;
      if (i === 0 && /^question$/i.test(pair[0]) && /^answer$/i.test(pair[1])) return;     // a header row
      out.push(pair);
    });
    return out;
  }
  function splitOnce(l, sep) {
    const at = l.indexOf(sep);
    return [l.slice(0, at).trim(), l.slice(at + sep.length).trim()];
  }
  function csvPair(l) {
    const cells = [];
    let cur = '', quoted = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (quoted) {
        if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && !cur.trim()) quoted = true;
      else if (ch === ',' && cells.length === 0) { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells.length >= 2 ? [cells[0], cells[1].replace(/^"|"$/g, '')] : null;
  }

  function ownAction(what) {
    const T = K.track;
    const toast = (t) => { if (K.ui) K.ui.toast(t); };
    if (what === 'edit-notes' || what === 'edit-cards') {
      const kind = what === 'edit-notes' ? 'notes' : 'cards';
      st.editing = st.editing === kind ? null : kind;
      st.flipped = false;
      redrawBody(st.editing ? '[data-autofocus]' : `[data-own="${what}"]`);
      return;
    }
    if (what === 'add-points') {
      const box = st.root.querySelector('#own-points');
      const items = parseNotes(box.value);
      if (!items.length) { ownError('Type a note first.'); box.focus(); return; }
      const n = T.addStudy(st.key, 'points', items);
      reload();
      redrawBody('#own-points');
      toast(n ? `Added ${n} ${n === 1 ? 'note' : 'notes'}.` : 'This topic has the most notes it can hold.');
      return;
    }
    if (what === 'add-card') {
      const q = st.root.querySelector('#own-q');
      const a = st.root.querySelector('#own-a');
      if (!q.value.trim()) { ownError('Type the question.'); q.focus(); return; }
      if (!a.value.trim()) { ownError('Type the answer.'); a.focus(); return; }
      const n = T.addStudy(st.key, 'cards', [[q.value, a.value]]);
      reload();
      redrawBody('#own-q');
      toast(n ? 'Card added.' : 'This topic has the most cards it can hold.');
      return;
    }
    const m = what.match(/^(hide|restore)-(points|cards)$/);
    if (m) {
      if (m[1] === 'hide') T.removeStudy(st.key, m[2], 'built'); else T.restoreStudy(st.key, m[2]);
      reload();
      redrawBody('[data-own^="edit-"]');
      toast(m[1] === 'hide' ? `Built-in ${m[2] === 'points' ? 'notes' : 'flashcards'} taken out. You can bring them back here.` : `Built-in ${m[2] === 'points' ? 'notes' : 'flashcards'} are back.`);
    }
  }

  function removeOne(kind, id) {
    K.track.removeStudy(st.key, kind, id);
    reload();
    const list = st.root.querySelectorAll(kind === 'points' ? '[data-del-point]' : '[data-del-card]');
    const ids = Array.from(list, (b) => b.dataset.delPoint || b.dataset.delCard);
    const next = ids[ids.indexOf(id) + 1] || ids[ids.indexOf(id) - 1];
    redrawBody(next ? `[data-del-${kind === 'points' ? 'point' : 'card'}="${CSS.escape(next)}"]` : '[data-own^="edit-"]');
  }

  async function onUpload(e) {
    const input = e.target.closest('[data-upload]');
    if (!input || !st) return;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (input.dataset.upload === 'file') return addFile(file);
    if (file.size > 200 * 1024) { ownError('That file is over 200 KB. Split it into smaller files.'); return; }
    let text = '';
    try { text = await file.text(); } catch (err) { ownError('That file could not be read.'); return; }
    if (!st) return;
    const kind = input.dataset.upload;
    const items = kind === 'points' ? parseNotes(text) : parseCards(text);
    if (!items.length) {
      ownError(kind === 'points' ? 'No notes found in that file. Put one note on each line.' : 'No cards found in that file. Put one card on each line: question, answer.');
      return;
    }
    const n = K.track.addStudy(st.key, kind, items);
    reload();
    redrawBody(kind === 'points' ? '#own-points' : '#own-q');
    if (K.ui) K.ui.toast(`Added ${n} ${kind === 'points' ? (n === 1 ? 'note' : 'notes') : (n === 1 ? 'flashcard' : 'flashcards')} from ${file.name}.${n < items.length ? ` ${items.length - n} did not fit.` : ''}`);
  }

  // No PDF viewer in this browser (phones): draw the pages with pdf.js
  function drawNotePdf(body) {
    const box = body && body.querySelector('[data-nf-pages]');
    if (box && K.paper && K.paper.drawInto) K.paper.drawInto(box.dataset.nfPages, box);
  }

  async function addFile(file) {
    const err = st.root.querySelector('[data-nf-err]');
    const label = st.root.querySelector('[data-nf-add]');
    const say = (t) => { if (err) { err.textContent = t || ''; err.hidden = !t; } };
    const problem = K.track.fileProblem(file);
    if (problem) return say(problem);
    say('');
    if (label) { label.classList.add('is-busy'); label.firstChild.textContent = 'Uploading…'; }
    const key = st.key;
    const res = await K.track.addStudyFile(key, file);
    if (!st || st.key !== key) return;
    if (!res.ok) {
      if (label) { label.classList.remove('is-busy'); label.firstChild.textContent = 'Add a PDF'; }
      return say(res.error);
    }
    reload();
    st.viewFile = res.file.id;
    redrawBody(`[data-nf-view="${CSS.escape(res.file.id)}"]`);
    if (K.ui) K.ui.toast(`Added ${res.file.name} to the notes.`);
  }

  function flip() {
    const fc = st.root.querySelector('.fc');
    if (!fc) return;
    st.flipped = !st.flipped;
    fc.classList.toggle('is-flipped', st.flipped);
    const { q, a } = st.cards[st.card];
    fc.setAttribute('aria-label', st.flipped
      ? `Answer: ${a}. Press to see the question again.`
      : `Question: ${q}. Press to reveal the answer.`);
  }

  function moveCard(step) {
    const next = st.card + step;
    if (next < 0 || next >= st.cards.length) return;
    st.card = next;
    st.flipped = false;
    st.root.querySelector('.study-body').innerHTML = cardsHTML();
    const fc = st.root.querySelector('.fc');
    fc.classList.add(step > 0 ? 'from-right' : 'from-left');
    fc.focus({ preventScroll: true });
  }

  /* ---------- Quiz ----------
     Two modes, picked before each go:
       Normal  the topic's checked questions, NORMAL_SECONDS per question
       Hard    harder, exam-style questions written live by Gemini, aimed at
               the kinds of question this student loses marks on (from the
               Weakness Spotter), HARD_SECONDS per question. If the AI is
               not reachable, Hard mode uses the topic's questions with the
               shorter time and says so.
     Running out of time counts as wrong. Hard scores are kept apart
     (deck.scores["<topic key>#hard"]). */
  const NORMAL_SECONDS = 60;
  const HARD_SECONDS = 25;
  const HARD_COUNT = 6;
  const hardKey = () => `${st.key}#hard`;

  function chooseQuiz() {
    stopClock();
    st.quiz = { choose: true };
  }

  function startQuiz(mode = 'normal', items = null, note = '') {
    stopClock();
    const bank = items || st.data.quiz.map(([q, options, answer, why]) => ({ q, options, answer, why }));
    st.quiz = {
      mode, ai: Boolean(items), note,
      bank,
      items: shuffle(bank).slice(0, mode === 'hard' ? HARD_COUNT : bank.length).map((x) => {
        const order = shuffle([0, 1, 2, 3]);
        return { q: x.q, why: x.why, options: order.map((i) => x.options[i]), answer: order.indexOf(x.answer) };
      }),
      seconds: mode === 'hard' ? HARD_SECONDS : NORMAL_SECONDS,
      i: 0, picked: null, score: 0, done: false, result: null, left: 0
    };
    startClock();
  }

  /* The clock for the question on screen */
  let clock = null;
  function startClock() {
    stopClock();
    const z = st.quiz;
    z.ends = Date.now() + z.seconds * 1000;
    z.left = z.seconds;
    clock = setInterval(tick, 250);
  }
  function stopClock() { clearInterval(clock); clock = null; }
  function tick() {
    if (!st || !st.quiz || st.quiz.done || st.quiz.picked !== null) return stopClock();
    const z = st.quiz;
    const left = Math.max(0, Math.ceil((z.ends - Date.now()) / 1000));
    if (left !== z.left) {
      z.left = left;
      const el = st.root.querySelector('[data-qz-time]');
      if (el) {
        el.textContent = `${left}s`;
        el.classList.toggle('is-low', left <= 5);
        const bar = st.root.querySelector('.qz-clock i');
        if (bar) bar.style.width = `${(left / z.seconds) * 100}%`;
      }
      if (left === 0) { stopClock(); pick(-1); }
    }
  }

  function chooserHTML() {
    const scores = S.scores();
    const normal = scores[st.key];
    const hard = scores[hardKey()];
    const aiOn = Boolean(K.ai) && K.ai.ready() !== false;
    if (K.ai && K.ai.ready() === null) K.ai.status();          // checked in the background for next time
    return `
      <div class="qz-choose">
        <h3 tabindex="-1" id="qz-choose-h">Pick a mode</h3>
        <div class="qz-modes">
          <button type="button" class="qz-mode" data-qz-mode="normal" data-autofocus>
            <strong>Normal</strong>
            <span>This topic's ${st.data.quiz.length} questions. ${NORMAL_SECONDS} seconds each.</span>
            <span class="qz-mode-best">${normal ? `Best ${normal.best}/${normal.total}` : 'Not tried yet'}</span>
          </button>
          <button type="button" class="qz-mode is-hard" data-qz-mode="hard">
            <strong>Hard mode</strong>
            <span>${aiOn ? `${HARD_COUNT} harder, exam-style questions written by AI for the kinds of question you lose marks on` : `This topic's questions (the AI is not connected)`}. Only ${HARD_SECONDS} seconds each.</span>
            <span class="qz-mode-best">${hard ? `Best ${hard.best}/${hard.total}` : 'Not tried yet'}</span>
          </button>
        </div>
        <p class="qz-tip">Running out of time counts as wrong.</p>
      </div>`;
  }

  function quizHTML() {
    const z = st.quiz;
    if (z.choose) return chooserHTML();
    if (z.loading) return `<div class="qz-loading" role="status"><span class="ai-dots" aria-hidden="true"><i></i><i></i><i></i></span><p>Writing hard questions for ${esc(st.topic)}…</p></div>`;
    if (z.done) return resultHTML();
    const item = z.items[z.i];
    const n = z.items.length;
    const answered = z.picked !== null;
    return `
      <div class="qz${z.mode === 'hard' ? ' is-hard' : ''}">
        ${z.mode === 'hard' ? `<p class="qz-hard-tag">Hard mode${z.ai ? ' · questions written live by AI' : ''}</p>` : ''}
        ${z.ai ? `<p class="qz-ai-note">${esc(K.ai.NOTE)}</p>` : ''}
        ${z.note ? `<p class="qz-ai-note">${esc(z.note)}</p>` : ''}
        <div class="qz-top">
          <p class="qz-count">Question ${z.i + 1} of ${n}</p>
          <p class="qz-score">Score ${z.score}</p>
          <p class="qz-time${!answered && z.left <= 5 ? ' is-low' : ''}" ${answered ? '' : 'data-qz-time'} aria-label="Seconds left">${answered ? '' : `${z.left}s`}</p>
        </div>
        <div class="qz-clock" aria-hidden="true"><i style="width:${answered ? 0 : (z.left / z.seconds) * 100}%"></i></div>
        <div class="qz-bar" aria-hidden="true"><span style="width:${((z.i + (answered ? 1 : 0)) / n) * 100}%"></span></div>
        <h3 class="qz-q" id="qz-q" tabindex="-1">${esc(item.q)}</h3>
        <div class="qz-opts" role="group" aria-labelledby="qz-q">
          ${item.options.map((o, i) => {
            const state = !answered ? '' : i === item.answer ? 'is-right' : i === z.picked ? 'is-wrong' : 'is-dim';
            return `<button type="button" class="qz-opt ${state}" data-opt="${i}" ${answered ? 'aria-disabled="true"' : ''} ${i === 0 && !answered ? 'data-autofocus' : ''}>
              <span class="qz-letter" aria-hidden="true">${LETTERS[i]}</span><span class="qz-text">${esc(o)}</span>
              ${state === 'is-right' ? '<span class="qz-mark" aria-hidden="true">✓</span>' : state === 'is-wrong' ? '<span class="qz-mark" aria-hidden="true">✗</span>' : ''}
            </button>`;
          }).join('')}
        </div>
        <div class="qz-feedback" aria-live="polite">${answered ? feedbackHTML(item) : ''}</div>
        ${answered ? `<div class="qz-actions"><button type="button" class="btn btn-primary" data-qz="next">${z.i === n - 1 ? 'See my score' : 'Next question'}</button></div>` : '<p class="qz-tip">Pick an answer. Keys A to D work too.</p>'}
      </div>`;
  }

  function feedbackHTML(item) {
    const z = st.quiz;
    const right = z.picked === item.answer;
    const verdict = right ? 'Correct.' : z.picked === -1 ? `Time's up. The answer is ${LETTERS[item.answer]}.` : `Not quite. The answer is ${LETTERS[item.answer]}.`;
    return `
      <div class="qz-why ${right ? 'good' : 'bad'}">
        <p class="qz-verdict">${verdict}</p>
        <p>${esc(item.why)}</p>
      </div>`;
  }

  function pick(i) {
    const z = st.quiz;
    if (!z || z.choose || z.loading || z.picked !== null || z.done) return;
    stopClock();
    z.picked = i;
    if (i === z.items[z.i].answer) z.score++;
    st.root.querySelector('.study-body').innerHTML = quizHTML();
    st.root.querySelector('[data-qz="next"]').focus({ preventScroll: true });
  }

  function nextQuestion() {
    const z = st.quiz;
    if (z.i < z.items.length - 1) {
      z.i++;
      z.picked = null;
      startClock();
      st.root.querySelector('.study-body').innerHTML = quizHTML();
      st.root.querySelector('#qz-q').focus({ preventScroll: true });
    } else {
      z.done = true;
      stopClock();
      z.result = S.saveScore(z.mode === 'hard' ? hardKey() : st.key, z.score, z.items.length);
      updateExtras();
      st.root.querySelector('.study-body').innerHTML = resultHTML();
      st.root.querySelector('.qz-result h3').focus({ preventScroll: true });
    }
  }

  function resultHTML() {
    const z = st.quiz;
    const n = z.items.length;
    const msg = z.score === n ? (z.mode === 'hard' ? 'Full marks in hard mode. Exam ready on this one.' : 'Full marks. This topic is locked in.')
      : z.score >= n - 1 ? 'Nearly there. Check the one you missed in the notes.'
        : 'Worth another go after a quick read of the notes.';
    const best = z.result ? z.result.best : z.score;
    return `
      <div class="qz-result ${z.score === n ? 'is-full' : ''}">
        <div class="qz-ring" style="--p:${(z.score / n) * 100}"><span><b>${z.score}</b>/${n}</span></div>
        <h3 tabindex="-1">${esc(msg)}</h3>
        <p class="qz-best">${z.mode === 'hard' ? 'Hard mode. ' : ''}${z.result && z.result.tries > 1 ? `Best so far ${best}/${n}, after ${z.result.tries} tries.` : 'Score saved to your account.'}</p>
        <div class="study-next-btns">
          <button type="button" class="btn btn-ghost btn-small" data-go="notes">Read the notes</button>
          <button type="button" class="btn btn-ghost btn-small" data-qz="modes">Change mode</button>
          <button type="button" class="btn btn-primary btn-small" data-qz="again">${z.mode === 'hard' && z.ai ? 'Same questions again' : 'Try again'}</button>
          ${z.mode === 'hard' && z.ai ? '<button type="button" class="btn btn-primary btn-small" data-qz-mode="hard">New hard questions</button>' : ''}
        </div>
      </div>`;
  }

  /* Hard questions from Gemini, kept to the topic's notes and aimed at weak spots */
  async function hardQuestions() {
    if (!K.ai) return { ok: false, error: 'The AI is not part of this copy.' };
    const user = K.store.currentUser();
    const p = user.profile;
    const C = K.curriculum;
    const board = C.board(p.board);
    const level = C.level(p.board, p.level);
    const norm = (x) => String(x || '').toLowerCase();
    let weak = [];
    if (K.weakness) {
      const list = K.weakness.top(30).filter((w) => norm(w.subject).includes(norm(st.subject)) || norm(st.subject).includes(norm(w.subject)));
      const here = list.filter((w) => norm(w.topic).includes(norm(st.topic)) || norm(st.topic).includes(norm(w.topic)));
      weak = (here.length ? here : list).slice(0, 4);
    }
    const prompt = [
      `Course: ${st.subject}, ${board ? board.name : ''}${level ? `, ${level.name}` : ''}. Topic: ${st.topic}.`,
      `Write ${HARD_COUNT} HARD multiple choice questions on this topic only, harder than these normal questions:`,
      st.data.quiz.slice(0, 6).map(([q]) => `- ${q}`).join('\n'),
      'Hard means: exam style, two or more steps, applying ideas to a new situation, with wrong options built from common mistakes. Each must be answerable in under 25 seconds by a strong student.',
      `Stay inside what these notes cover:\n${st.data.points.slice(0, 25).map((x) => `- ${x.text}`).join('\n')}`,
      weak.length ? `This student loses marks on these kinds of question, so aim at least half the questions at them:\n${weak.map((w) => `- ${w.type}${w.cause ? ` (mostly: ${w.cause})` : ''}`).join('\n')}` : '',
      'Exactly 4 options each, all different, one correct. answer is the index (0 to 3) of the correct option. why explains the answer in one or two sentences. Plain text, maths written like x^2.'
    ].filter(Boolean).join('\n\n');
    const res = await K.ai.call('chat', {
      tier: 'quick',
      system: 'You write accurate exam practice questions for one secondary school student. Check every answer twice. Answer only with the JSON asked for.',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      json: {
        type: 'object',
        properties: { questions: { type: 'array', items: { type: 'object', properties: {
          q: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, answer: { type: 'number' }, why: { type: 'string' }
        }, required: ['q', 'options', 'answer', 'why'] } } },
        required: ['questions']
      }
    });
    if (!res.ok) return res;
    const out = K.ai.jsonFrom(K.ai.textOf(res.content));
    const items = (out && Array.isArray(out.questions) ? out.questions : []).map((x) => {
      const options = Array.isArray(x.options) ? x.options.map((o) => String(o).trim().slice(0, 200)) : [];
      const answer = Number(x.answer);
      const ok = x.q && options.length === 4 && options.every(Boolean) && new Set(options.map(norm)).size === 4 && Number.isInteger(answer) && answer >= 0 && answer <= 3;
      return ok ? { q: String(x.q).trim().slice(0, 400), options, answer, why: String(x.why || '').trim().slice(0, 400) } : null;
    }).filter(Boolean).slice(0, HARD_COUNT);
    if (items.length < 3) return { ok: false, error: 'The AI questions did not come out right.' };
    return { ok: true, items, weak: weak.length, lite: Boolean(res.lite) };
  }

  async function startHard() {
    const keyNow = st.key;
    st.quiz = { loading: true };
    st.root.querySelector('.study-body').innerHTML = quizHTML();
    const res = K.ai && K.ai.ready() === false ? { ok: false, error: 'The AI is not connected.' } : await hardQuestions();
    if (!st || st.key !== keyNow || st.tab !== 'quiz') return;
    if (res.ok) startQuiz('hard', res.items, res.lite ? 'Written by the lighter backup model (today\'s free allowance of the main ones is used up). It makes more mistakes, so check any answer that looks wrong.' : null);
    else startQuiz('hard', null, `${res.error || 'The AI is not reachable.'} Hard mode is using this topic's own questions with the shorter time limit.`);
    st.root.querySelector('.study-body').innerHTML = quizHTML();
    st.root.querySelector('#qz-q').focus({ preventScroll: true });
  }

  /* ---------- Events ---------- */
  function onClick(e) {
    if (e.target.closest('[data-study-close]')) return close();
    const own = e.target.closest('[data-own]');
    if (own) return ownAction(own.dataset.own);
    const dp = e.target.closest('[data-del-point]');
    if (dp) return removeOne('points', dp.dataset.delPoint);
    const dc = e.target.closest('[data-del-card]');
    if (dc) return removeOne('cards', dc.dataset.delCard);
    const nv = e.target.closest('[data-nf-view]');
    if (nv) {
      st.viewFile = st.viewFile === nv.dataset.nfView ? null : nv.dataset.nfView;
      redrawBody(`[data-nf-view="${CSS.escape(nv.dataset.nfView)}"]`);
      return;
    }
    const nfull = e.target.closest('[data-nf-full]');
    if (nfull) {
      const f = (st.own.files || []).find((x) => x.id === nfull.dataset.nfFull);
      if (f && K.paper) K.paper.open({ file: f, title: f.name, opener: nfull });
      return;
    }
    const nd = e.target.closest('[data-nf-del]');
    if (nd) {
      const gone = K.track.removeStudyFile(st.key, nd.dataset.nfDel);
      if (st.viewFile === nd.dataset.nfDel) st.viewFile = null;
      reload();
      redrawBody('[data-own="edit-notes"]');
      if (gone && K.ui) K.ui.toast(`Removed ${gone.name}.`);
      return;
    }
    const tab = e.target.closest('[data-tab]');
    if (tab) return show(tab.dataset.tab);
    const go = e.target.closest('[data-go]');
    if (go) return show(go.dataset.go);

    const fc = e.target.closest('[data-fc]');
    if (fc) {
      const a = fc.dataset.fc;
      if (a === 'flip') flip();
      else if (a === 'prev') moveCard(-1);
      else if (a === 'next') moveCard(1);
      else if (a === 'shuffle') {
        st.cards = shuffle(st.cards);
        st.card = 0;
        st.flipped = false;
        st.root.querySelector('.study-body').innerHTML = cardsHTML();
        st.root.querySelector('.fc').focus({ preventScroll: true });
      }
      return;
    }

    const opt = e.target.closest('[data-opt]');
    if (opt) return pick(Number(opt.dataset.opt));
    const mode = e.target.closest('[data-qz-mode]');
    if (mode) {
      if (mode.dataset.qzMode === 'hard') return startHard();
      startQuiz('normal');
      st.root.querySelector('.study-body').innerHTML = quizHTML();
      st.root.querySelector('#qz-q').focus({ preventScroll: true });
      return;
    }
    const qz = e.target.closest('[data-qz]');
    if (qz) {
      if (qz.dataset.qz === 'next') nextQuestion();
      if (qz.dataset.qz === 'modes') {
        chooseQuiz();
        st.root.querySelector('.study-body').innerHTML = quizHTML();
        st.root.querySelector('#qz-choose-h').focus({ preventScroll: true });
      }
      if (qz.dataset.qz === 'again') {
        const z = st.quiz;
        startQuiz(z.mode, z.ai ? z.bank : null, z.note);
        st.root.querySelector('.study-body').innerHTML = quizHTML();
        st.root.querySelector('#qz-q').focus({ preventScroll: true });
      }
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); return close(); }

    // Arrow keys move between tabs when a tab has focus
    const tab = e.target.closest && e.target.closest('[role="tab"]');
    if (tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const tabs = Array.from(st.root.querySelectorAll('[role="tab"]'));
      const i = (tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      show(tabs[i].dataset.tab, false);
      tabs[i].focus();
      return;
    }

    if (st.tab === 'cards' && !tab && !st.editing && !(e.target.matches && e.target.matches('input, textarea'))) {
      if (e.key === 'ArrowRight') { e.preventDefault(); moveCard(1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); moveCard(-1); return; }
    }

    if (st.tab === 'quiz' && st.quiz && st.quiz.items && !st.quiz.done && st.quiz.picked === null && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = LETTERS.indexOf(e.key.toUpperCase());
      if (i !== -1 && !(e.target.matches && e.target.matches('input, textarea'))) { e.preventDefault(); pick(i); return; }
    }

    // Keep Tab inside the dialog
    if (e.key === 'Tab') {
      const focusable = Array.from(st.root.querySelectorAll('button:not([disabled]), [href], textarea, input:not([type="file"]), [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  K.study = { open, close, isOpen: () => Boolean(st), AI_NOTE };
})(window.StudyApp);
