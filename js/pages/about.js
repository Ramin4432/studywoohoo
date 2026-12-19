/* =========================================================================
   Deckademy: About (#about), open to everyone, signed in or not
   What Deckademy is for, where the AI is and how each part decides, what
   it cannot do, how it is built, the sample data rule, and credits.
   (Hackathon rubric: "AI is meaningful, explained, and its limits are
   understood" and "Truthful about AI use".)
   ========================================================================= */

(function (K) {
  'use strict';

  const AI_PARTS = [
    ['Assistant', 'Gemini 3.8 Flash', 'Reads your message plus a short summary of your subjects, weak spots and predicted grades. It answers in words or asks to use one of 20 tools (add a task, start the timer, save a test, and so on). The tools run inside Deckademy with the same rules as the buttons, so it cannot do anything you could not. Every change shows Undo; deleting always asks you first.'],
    ['Weakness Spotter', 'Gemini 4 Hydrogen', 'Reads a marked script, your answers with the mark scheme, or the question paper with the marks you lost. For every question part it names the syllabus topic, a subtopic and the exact kind of question, and why marks went (did not know the method, working went wrong, slip, blank, misread). The ranking of weak spots is plain arithmetic: marks lost over marks available, recent papers counting more.'],
    ['Hard mode quizzes', 'Gemini 3.6 Flash', 'Writes six harder exam-style questions for a topic, kept to that topic\'s notes and aimed at the kinds of question you lose marks on. Answers are checked for shape (four different options, one right answer) before they are shown.'],
    ['Exam planner', 'Gemini 4 Hydrogen', 'For an exam that is close: after three past papers read by the Weakness Spotter, it reads them question by question with your weak spots, topical scores, predicted grade, topics not done and recent study time, and writes a day-by-day plan that starts with exactly what to review. What you are good at is worked out from the papers, not by the AI. The plan can go into My Calendar.'],
    ['Study plan', 'Gemini 3.6 Flash', 'From your weak spots: what the examiner wants in each kind of question and one way to practise it this week.'],
    ['Parent and teacher report', 'Gemini 3.6 Flash', 'Reads the same numbers the parent or teacher sees (habits, grades, weak spots, deadlines) and writes a short summary with ways to help.'],
    ['Predicted grades', 'Not AI', 'A formula shown with its working, from yearly past papers only: a weighted average (recent papers count more) and a capped trend. Class, coaching and topical tests are left out, because only a real past paper covers the whole syllabus. The same results always give the same grade.']
  ];

  K.pages.about = function () {
    const ui = K.ui;
    const { esc, head } = K.kit;
    const user = K.store.currentUser();
    ui.app.innerHTML = ui.topbar(user) + `
      <main class="page enter about-page">
        ${head('About Deckademy', 'A study space for secondary students: subjects, work, learning, progress and AI help in one place.',
          user ? '' : `<a class="btn btn-ghost" href="${K.guard && K.guard.me() ? '#watch' : '#login'}">Back</a>`, user ? (user.admin ? '#admin' : '#home') : '')}

        <section class="panel" aria-labelledby="ab-why">
          <h2 class="set-h" id="ab-why">The problem it solves</h2>
          <p>Students preparing for big exams (O Level, IGCSE, AS and A Level) have work spread across notebooks, chats and reminders, and no clear idea of what to study next. Deckademy puts it in one place and answers that question: it finds the exact kinds of question you lose marks on, plans time for them in your calendar, times your study, and shows you and your parents or teachers how it is going.</p>
        </section>

        <section class="panel" aria-labelledby="ab-ai">
          <h2 class="set-h" id="ab-ai">Where the AI is, and how it decides</h2>
          <div class="ab-grid">${AI_PARTS.map(([t, by, d]) => `
            <article class="ab-card"><h3>${esc(t)} <span class="ab-by${by === 'Not AI' ? ' is-plain' : ''}">${esc(by)}</span></h3><p>${esc(d)}</p></article>`).join('')}
          </div>
          <h3 class="ab-h3">What the AI cannot do</h3>
          <ul class="ab-list">
            <li>It can make mistakes: it can misread handwriting, mark a part wrongly or get a question wrong. Every live AI answer says so. Check against the mark scheme, your notes or your teacher.</li>
            <li>It only knows what is in Deckademy and the files you give it. It does not see your other apps.</li>
            <li>It does not give medical or well-being advice.</li>
            <li>Everything runs on Gemini's free tier, which allows a limited number of requests a day for each model. Each kind of task starts on its own model (the strongest, Gemini 4 Hydrogen, for reading papers and the exam planner), so the allowances add up. When one is used up, the next model in line takes over. The lighter Flash-Lite model is only the last resort, and every answer from it says so.</li>
          </ul>
          <h3 class="ab-h3">AI used to build it</h3>
          <p>The team built Deckademy with help from Claude (Anthropic) for code, design and first drafts of the notes, flashcards and quizzes. The study notes were written with AI help and are marked as such; the team checks them before they are shown.</p>
        </section>

        <section class="panel" aria-labelledby="ab-stack">
          <h2 class="set-h" id="ab-stack">How it is built</h2>
          <ul class="ab-list">
            <li>Plain HTML, CSS and JavaScript, no build step. It opens offline from index.html.</li>
            <li>Data: Supabase (Postgres), synced live between devices, kept on the device when offline.</li>
            <li>AI: Google Gemini, called through a Supabase Edge Function that holds the key, checks the account and limits each person per day. No AI key is ever in the browser.</li>
            <li>Optional: Google Calendar (one-way copy of your Deckademy calendar), YouTube and Spotify players.</li>
          </ul>
        </section>

        <section class="panel" aria-labelledby="ab-safe">
          <h2 class="set-h" id="ab-safe">Privacy and sample data</h2>
          <ul class="ab-list">
            <li>Use a made-up username, not your real name. Passwords are stored only as a scrambled SHA-256 code.</li>
            <li>The demo uses sample accounts with made-up data (sample_aisha, sample_ben, sample_parent, sample_teacher).</li>
            <li>Parents and teachers see a student only after the student shares a code, and the student can remove them at any time.</li>
          </ul>
        </section>

        <section class="panel" aria-labelledby="ab-credits">
          <h2 class="set-h" id="ab-credits">Credits</h2>
          <ul class="ab-list">
            <li>Supabase client: supabase-js (MIT). PDF viewing: pdf.js (Mozilla, Apache 2.0).</li>
            <li>Fonts: Unbounded and Figtree (SIL Open Font License, via Fontsource).</li>
            <li>AI: Google Gemini API. Code and design help: Claude (Anthropic).</li>
            <li>Wallpaper: the "Spaceman" live wallpaper by its original artist, toned down; not made by the team.</li>
            <li>Liquid glass buttons adapted from the "Liquid Glass Wordmark Footer" component by Troy Lorents (Automate Flows).</li>
            <li>Syllabus topics: cross-checked with the Cambridge, Oxford AQA and Pearson Edexcel websites.</li>
          </ul>
        </section>
      </main>`;
  };
})(window.StudyApp);
