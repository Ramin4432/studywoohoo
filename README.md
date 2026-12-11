# Deckademy: build your study deck

Accounts, exam board, level and subject setup; My Learning with notes, flashcards and a quiz for every syllabus topic;
and the study tracker from AS Progress: Focus Mode, My Work (tests, grades and a notebook) and My Progress.
**Deckademy shares its accounts and data with AS Progress**, through the same Supabase database.

## How to run

Open `index.html` in Chrome, Edge or Firefox. Nothing to install.
Logging in and making an account need the internet. After that the app keeps a copy on the device, so it opens and
works offline; changes made offline are sent to AS Progress when the connection comes back.

## Shared with AS Progress

- **Accounts:** log in with an AS Progress username and password. A new account made in Deckademy also appears in
  AS Progress and waits, as it does there, until the AS Progress admin admits it. Shut out there means shut out here,
  and the admin's switches for logging sessions and recording tests apply here too.
- **The same records:** sessions, the running timer and tests are stored exactly as AS Progress stores them
  (row `u:<username>` in the `app_storage` table), so both apps always show the same things. A timer started in one
  runs in the other; a test saved in one is listed in the other; an A* celebrated in one is not celebrated again.
- **Subjects:** sessions and tests use the account's AS Progress subjects. Saving a deck adds any missing ones
  (A Level maths becomes Pure Math 1 and Statistics 1). Nothing is ever removed.
- **Deckademy's own parts** (the deck, quiz scores, ticked topics, notebook and settings) are saved in the same
  record under `deck`. AS Progress keeps fields it does not use, so they are safe there.
- **Live and safe to use side by side:** changes from AS Progress or another device arrive within a second over
  Supabase Realtime. Before saving, Deckademy reads the record again and applies only what it changed, so a
  session logged in AS Progress a moment earlier is never overwritten. Papers attached in AS Progress open from
  My Work.
- **Sync state** shows in the account menu and in Settings (synced, saving, or offline with changes waiting).

## What it does

1. **Create account / Log in** with an AS Progress username and password. A strength meter rates a new password as you type.
2. **Board:** Cambridge International (CIE), Oxford AQA or Pearson Edexcel.
3. **Level:** O Level, AS Level or A2 Level.
4. **Build your deck:** every subject is a collectible card showing its syllabus code, papers and topic count.
   Tap a card to add it, flip it to read the syllabus topics. Added cards fly into the deck tray.
5. **Home base:** feature buttons either side of the astronaut. **My Subjects** shows the deck, with confetti the first time it is saved.
6. **My Learning:** every topic in the deck, grouped by subject, with a search box. Each topic opens a study screen with three modes:
   - **Notes:** the key points for the topic.
   - **Flashcards:** tap or press Space to flip; arrows or the buttons move through the set; Shuffle mixes them.
   - **Quiz:** multiple choice, one question at a time. You see the right answer and why after each one, then a score.
     The best score is saved and shown next to the topic. Answer options are shuffled every attempt.
   Topics on the back of any subject card open the same study screen.
   Each topic also has a **tick** to mark it done (the topic checklist).
7. **Top bar:** liquid glass, on every screen. The app name, the **day streak** (opens My Progress) and the
   **account menu**: Settings, Change board or subjects, Log out.
8. **Focus Mode:** a timer for one sitting on one subject. Flip between **Deep focus** and **At the desk** while it runs;
   stopping saves each mode as its own session (under a minute is not saved). Sessions done away from the app can be
   logged by hand (quick lengths 30m to 3h, or hours and minutes, any day up to today). Recent sessions can be deleted.
   While a sitting runs, a small **timer dock** shows on every other screen: drag it anywhere (the spot is remembered),
   shrink it, flip the mode, stop and save, or **pop it out** into its own window (Picture-in-Picture in Chrome and Edge,
   a small window elsewhere). The tab title shows the clock. The clock keeps counting through a refresh.
9. **My Work,** laid out like AS Progress, with tabs for Class tests, Coaching tests, Past papers (Topical or Yearly) and Notebook:
   - **Record a test:** the test name (or the topic, or the series and year), the subject, marks out of the total with a
     live percentage and grade, the date and points for improvement. Topical topics come from the AS Progress subject,
     by unit (or from the Deckademy syllabus if that subject has none there).
   - **The list:** tests of that kind grouped by subject (tests, average, best, A* count) with subject filters; each
     group folds away. Each test shows its mark, percentage, grade, a score bar and what to improve, plus the paper if
     one was attached in AS Progress. Tests can be edited and deleted.
   - Grades: A* 90%, A 80%, B 70%, C 60%, D 50%, E 40%, U, as a guide.
   - **Notebook:** pages with a title, optional subject and notes, saved as you type (Deckademy only).
10. **My Progress:** today against the daily goal, streak and best streak, hours this month, topics done, quizzes taken
    and test average; a month calendar shaded by study time against the goal (with a table view); minutes per subject;
    tests per grade band; topics done per subject.
11. **Streak and awards:** a day counts when you save a session, finish a quiz or tick a topic. Today still counts
    until midnight. A message (with confetti) appears for every 10 day streak and for every A* test.
12. **Settings:** sync state and Sync now, change password (the AS Progress password too), change deck, daily study goal,
    wallpaper video on or off, glass motion on or off, award messages on or off, clear Deckademy records.
    Accounts are deleted by the AS Progress admin, not here.

Not brought over from AS Progress: levels and EXP (left out for now), the shared board, feed and nudges, the admin
panel, and attaching new papers (attached papers can be opened).

## Notes coverage

All 605 topics across the three boards and three levels have notes, at least 3 flashcards and a 3 question quiz
(366 note sets in total; a set is shared only where boards teach the same content, such as O Level Waves).

The notes live in `js/notes/`, one file per subject family. Each entry is keyed by board, level, subject, paper group and
the exact topic name from `js/curriculum.js`:

```js
N(['cie/o/physics/-/Waves', 'edexcel/o/physics/-/Waves'],
  ['Key point one', 'Key point two', ...],                  // notes (4 or more)
  [['Question', 'Answer'], ...],                            // flashcards (3 or more)
  [['Question', ['A', 'B', 'C', 'D'], 1, 'Why B is right'], ...]);   // quiz: correct option index 0 to 3
```

To check nothing is missing or broken, run `node tests/check-notes.js .` from the project folder (Node.js needed).
It fails if any topic has no notes, a quiz question has repeated options or no explanation, or a key has a typo.

## AI content and checking (hackathon rule)

The notes, flashcards and quiz questions were written with AI help, in original wording (not copied from ZNotes,
Save My Exams or any revision site). The rules say the team must check AI study content before users see it,
so a teacher or strong student should review each subject before the demo. The app tells students this on
My Learning and on every study screen: "Written with AI help. AI can make mistakes, so check anything important
against your textbook or teacher."

## Look and effects

- **Wallpaper:** the Spaceman astronaut live wallpaper plays behind every screen as a 29 second seamless loop at 60 fps
  (`media/wallpaper.mp4`, with `media/wallpaper.webm` as a fallback and `media/wallpaper.jpg` while it loads).
  Light noise reduction keeps the file near 7 MB. The artwork belongs to its creator; it is included for private use only.
- **Home base:** the astronaut stays in the middle; six large liquid glass feature buttons sit either side and drift in when home opens.
  The glass is almost clear and frosts over when the pointer is on it, and in Chrome and Edge its rim bends the wallpaper like a thick lens. The edges stretch
  towards the pointer and spring back, a small glass droplet follows the pointer over a button, and a press sends a ripple across it.
  Nothing moves while the pointer is away. AI Helper shows a "Soon" pill until it is built.
- **Top bar and timer pod:** the same liquid glass, a little more frosted so text under it stays readable. Cream and white only.
- **Study screen:** a glass panel over a blurred page, lit in the subject’s colour. Flashcards flip in 3D; wrong answers shake;
  the score fills a ring. On phones it slides up from the bottom.
- Slate panels with cream outlines and neon rim light; the main button glows and pulses.
- Subject cards tilt towards the mouse, flip in 3D to show topics, and glow in their subject colour once in the deck.
- With reduced motion turned on, the wallpaper stays still and other animation stops.

## Files

| File | What it does |
|---|---|
| `index.html` | The single page and the wallpaper video. Loads the CSS and the scripts. |
| `media/` | The wallpaper loop (WebM and MP4) and its still picture. |
| `css/styles.css` | All styling and animations. Colours and fonts are at the top. |
| `js/curriculum.js` | All boards, levels, subjects, papers and topics. Edit this file to fix syllabus data. |
| `js/vendor/supabase.js` | The Supabase client library (v2), saved here so the app opens offline. MIT licence in `supabase-LICENSE.txt`. |
| `js/cloud.js` | The link to the AS Progress database: copy on the device, careful merging before each save, retries, live changes. The project address and key are at the top. |
| `js/store.js` | Accounts (AS Progress logins, the admin's approval), the deck, quiz scores and password checks. |
| `js/notes/_core.js` | The notes library and the key format. |
| `js/notes/*.js` | Notes, flashcards and quizzes, one file per subject family (o-physics, al-chem-organic and so on). |
| `js/study.js` | The study screen: notes, flashcards and quiz. |
| `js/liquid-glass.js` | The liquid glass on the top bar, the home buttons and the timer pod: stretching edges, droplet, ripples and rim refraction. |
| `js/track.js` | Study records in the AS Progress format: timer, sessions, tests and grades, awards; plus streak, notebook, topic ticks and settings. |
| `js/timer.js` | The running timer on every screen: the dock, the pop-out window and the clock in the tab title. |
| `js/pages/kit.js` | Small parts shared by the pages below (page heading, pill buttons, switches, delete-twice buttons). |
| `js/pages/focus.js` | Focus Mode. |
| `js/pages/work.js` | My Work: tests and grades, and the notebook. |
| `js/pages/progress.js` | My Progress: readouts, month calendar and charts. |
| `js/pages/settings.js` | Settings. |
| `js/app.js` | The screens, the top bar, moving between them, awards and the effects. The app name is set at the top. |
| `js/arc-gallery.js` | TEST: WebGL carousel that bends as it moves (plain JS port of the React ArcGallery component). |
| `js/gallery-test.js` | TEST: draws a picture for each subject and shows the carousel at the bottom of the page. |
| `tests/check-notes.js` | Checks every topic has complete notes. |
| `fonts/` | Font files, so the app works offline. |

## Bangla Medium (SSC and HSC)

Hidden for now. The data is still in `js/curriculum.js`; set `hidden: false` on the `nctb` board to bring it back.
It has no notes yet, so the checker would then report those topics as missing.

## Test: subject gallery at the bottom of the page

A WebGL strip of Cambridge AS subjects. Scrolling the page moves it, dragging throws it, and the faster
it moves the more it bends. To remove it, delete the `arc-test` section and the two gallery script tags in
`index.html`, the two gallery files in `js/`, and the "Arc gallery test" block at the end of `css/styles.css`.

## Privacy and safety (hackathon rule: sample data only, no real names or passwords)

- Students use a **username**, not their real name. The form says so.
- Passwords are **never saved as typed**. As in AS Progress, the record holds the SHA-256 code of
  `asprogress:<username>:<password>` (no random salt, so AS Progress logins keep working).
- Data is **online**, in the AS Progress Supabase database, with a copy in the browser.
- The Supabase key in `js/cloud.js` is the same publishable key AS Progress ships. Anyone with the app's files can use it
  to read or change the `app_storage` table unless row level security is set up in Supabase. For the hackathon demo,
  use sample accounts, or point `js/cloud.js` at a separate Supabase project.

## Credits

- Supabase client: supabase-js v2 (Supabase, MIT licence).
- Fonts: Unbounded (The Unbounded Project Authors) and Figtree (Erik Kennedy), both under the SIL Open Font License, via Fontsource.
- Syllabus topics: team syllabus compendium, cross-checked with CIE, Oxford AQA and Pearson Edexcel websites.
- Notes, flashcards and quizzes: written with help from Claude (Anthropic); to be reviewed by the team.
- Focus Mode, My Work, My Progress, streak and awards: ported from the team's AS Progress tracker (React and Supabase) to plain JS, offline.
- Liquid glass buttons: design adapted from the "Liquid Glass Wordmark Footer" component by Troy Lorents (Automate Flows), ported from React to plain JS.
- Built with help from Claude (Anthropic) for code and design.
