# Baby Hightower

A private, installable PWA for Q & Staci to run the pregnancy together.
Due **May 11, 2027** · LMP Aug 3, 2026 · all dates America/Phoenix.

Vanilla JS, no build step, one static folder. Everything is stored on the phone
(IndexedDB) and works fully offline; if a `firebase-config.js` is present the
two phones sync in real time through Firestore.

Six tabs: **Today** (live week counter, countdown, next three events, baby-development
note, the **This week** action card — the plan's logistics for the current week
(from `data/week-actions.json`, checkable and synced, with "show all", an add row,
and a "Next 4 weeks" expander; an empty week shows the next item instead), the
quick-log row of the **Symptom log** — six tags, tap logs Moderate with an
Undo, hold for Mild / Moderate / Rough and a note — the **Next appointment** card (the
soonest Upcoming one of any category, with its + Appointment button), the **Photos** card (the newest
photo and the count — it opens the gallery), and, once the dating
ultrasound has a confirmed due date, the due-date banner) · **Timeline** (the v1 trimester timeline; every event opens its guide,
checklist, completion toggle and notes — and every date is tappable: set the
real date + time once you have it, or clear it to fall back to the estimate) · **Lists** (the **Budget** first — spent / committed / remaining against an
editable ceiling (default $4,000), a bar in the palette, breakdowns by coverage and by
list, and an "unpriced only" filter with inline estimates; every item on the Purchases,
Nursery Build, Clothing, Nursery Essentials and Go Bag lists can carry an estimate,
actual cost, bought-on date, bought-by, coverage, vendor and link from its ⋯ editor —
then the **Open decisions** log — a manual mirror of the master plan doc's
decision layer: thirteen seeded decisions with owner, deadline or target week, status,
context, blocker, what closing unblocks, and the decision itself; closing needs the
answer written down, and closed ones stay folded at the bottom for good — then Go Bag, Purchases, Legal,
Nursery Build, First 30 Days, Classes, plus the two sectioned lists — **Baby
Clothing & Accessories** and **Nursery Essentials** — with collapsible
sections, Must / Nice / Later / Skip tags and filter chips, quantities (per
size for clothing), notes, and read-only info cards for the buying rules,
skin-care and cloth-diaper notes) · **Appointments** (1.12.0 — the Visits tab, widened
to every appointment: **+ Appointment** opens a sheet — title, category, date, time, end
time, location; only the date is required — and the list pins Upcoming on top with an All ·
OB · Other filter. Categories: OB visit, Ultrasound / Lab, Class, Tour, Pediatrician,
Dental, Other. Every appointment has its date + stamped week, location, notes, next steps
and an **Add to calendar** button (a `.ics` for Apple / Google Calendar, times in
America/Phoenix, reminders a day and an hour before); an **OB visit** also keeps the visit
log's type, provider, who you saw, vitals as free text, and the open questions to tick off
and answer right there; plus the **Results & labs** section — twelve seeded
records, a status with history, dates, result text, and the dating ultrasound's
confirmed due date; and the **Symptom log** — by day, with each day's sleep / mood /
appetite — and **Since last visit**, everything after the latest Completed OB visit grouped
by tag with counts and a Copy-as-text button for the waiting room) · **Notes & Questions** (one tab, two segments:
**Questions** — Open / Asked / Answered / No longer relevant, with an Open ·
Answered · All filter; answered ones fold up with the answer and the visit they
came from — and **Notes**) · **Resources** (the **Wombkeepers emergency pager** card — text or call the pager in one tap, with the provider's instructions — then the **Wombkeepers reference** and **OB First Call**: the
Wombkeepers first-call phone guide as a live checklist — facts, Steps 1–4 with
the scripted lines, fill-in fields, nice-to-haves and the ER box; and
**Listen**: podcast episodes grouped by host, each opening in the browser, with
a shared "listened" tick per episode).

**Photos** (1.14.0) is a page, not a tab: Today → the Photos card. Add several at once; each is
resized on the phone, then synced and kept offline. Newest first by date, undated last; every photo has a
caption, a date with its stamped week, who added it, previous / next and Delete. A file named
`YYYY-MM-DD…` fills its own date; any other photo waits for one. **This repo is public: real photos
live only in the synced store, never here** — the local `photos/` folder is ignored by git.

Routes: `#checklists/budget` · `#checklists/decisions` · `#visits` (the Appointments tab — the route
keeps its name, so every old link works) / `#visits/v/<key>` / `#visits/r/<key>` /
`#visits/symptoms` / `#visits/since` · `#notes` /
`#notes/questions` / `#notes/notes` · `#resources` / `#resources/obcall` / `#resources/wombkeepers` ·
`#gallery` / `#gallery/p/<key>`. The pre-1.2 `#questions` and `#obcall` still work — the
router redirects them.

---

**Live:** <https://pokerbrainupgrade-a11y.github.io/baby-hightower/> — scan
[qr-install.png](qr-install.png) with the phone camera, then Share → Add to Home
Screen. Firebase project `baby-hightower` is wired in (`firebase-config.js` is
committed; the household code lives only in the Firestore rules and on the phones).

## 1. Run it locally

```bash
cd "baby-hightower"
npx serve -l 5173 .
```

Open <http://localhost:5173>. Pick "I'm Q" / "I'm Staci", type any household
code (4+ characters), and you're in. Without Firebase it says **Not syncing** —
that's expected and everything still works.

Tests (week math against LMP / due date):

```bash
npm test
```

Regenerate the seed data from the v1 HTML, the sectioned lists from their
markdown:

```bash
npm run seed
```

```bash
npm run lists
```

### Layout

| Path | What |
|---|---|
| `index.html`, `css/app.css` | Shell + the look (1.11.0, R-1): every colour, font, size, space and radius is a custom property on `:root` — colours by role (`bg`, `ink*`, `light`, `light-bg`, `deep`, `accent2*`, `sand*`, `warn*`, …), sizes and spacing as value scales (`--fs-*`, `--sp-*`, `--size-*`, `--r-*`). Three themes — current / boy / girl — swap the themable roles via `data-theme` on `<html>`; the floating glass tab bar, the selected-tab glass pill and the pill controls are their own blocks. Fraunces (display) and Nunito (body) are self-hosted in `fonts/`. |
| `js/config.js` | **LMP, due date, timezone, version** — the only constants |
| `js/dates.js` · `tests/dates.test.js` · `tests/estimates.test.js` | Week/countdown math, the live due-date anchor, estimate windows + v1-style labels (pure functions) + tests |
| `js/db.js` · `js/store.js` | IndexedDB wrapper · in-memory state, write-through, last-write-wins |
| `js/sync.js` | Optional Firestore mirror, only activates when `firebase-config.js` exists |
| `js/views.js` · `js/app.js` · `js/ui.js` | The tabs, detail pages, settings · router (with legacy redirects), identity, SW update flow · shared view helpers |
| `js/symptoms.js` · `js/symptomsview.js` · `data/symptoms.json` · `tests/symptoms.test.js` | Symptom log: the Phoenix day + week stamp, the quick row's ordering, "since last visit" off the latest Completed visit, grouping and the copy text · the quick row, sheet, log and since pages · the tag set + moods (strings only) · tests |
| `js/weekactions.js` · `data/week-actions.json` · `tests/weekactions.test.js` | "This week": week lookups, the empty-week fallback, the four-week lookahead, link targets · the twenty-seven seeds (plain logistics — the plan timeline plus the Wombkeepers guide's, each citing its page) · tests, incl. the pinned check that the pill and the growing card read the same week |
| `js/budget.js` · `js/budgetview.js` · `tests/budget.test.js` | Spend tracker: the three numbers, bar tones, breakdowns, the unpriced filter, money parsing, the breast-pump seed overlay · the page + the cost editor / money tags on items · tests against a hand-checked example |
| `js/decisions.js` · `js/decisionsview.js` · `tests/decisions.test.js` | Open Decisions Log: seeds (titles, owners, the two target weeks), sort order, week → date under the live anchor, the close gate · the page · tests |
| `js/visits.js` · `js/visitsview.js` · `tests/visits.test.js` | Visits + Results & labs: pure logic and seeds (types, statuses, the gestational stamp, the due-date banner) · the Appointments tab (list, the appointment page, the result page, the **+ Appointment** sheet, the calendar link) · tests, pinned to Phoenix dates across 2026→2027 |
| `js/appointments.js` · `tests/appointments.test.js` | Appointments (1.12.0): the seven categories (absent = OB visit), the title rule, the All · OB · Other filter, "next appointment" across categories, and the `.ics` builder — America/Phoenix wall time with the TZID and a one-rule VTIMEZONE (−0700, no DST), an hour's default length by clock arithmetic, two VALARMs, RFC 5545 escaping + folding · tests at 20:00 / 23:59 / 00:01 Phoenix and on both US DST switch days |
| `js/gallery.js` · `js/galleryview.js` · `tests/gallery.test.js` | Photo gallery (1.14.0): the date from a file's name, sort order, resize math and the size limit, the week re-stamp, delete-wins · Today's card, the grid, one photo's page and the canvas redraw (applies rotation, drops location data) · tests, including that git tracks nothing under `photos/` |
| `js/reminders.js` · `js/remindersview.js` · `tests/reminders.test.js` | Appointment reminders (1.13.0): the 14 / 7 / 1-day rules, the copy, the sent markers and what Settings shows · this phone's permission + push subscription · tests, including the sender against an in-memory Firestore |
| `tools/reminders/` · `.github/workflows/reminders.yml` | The daily sender, with its own `package.json` + lockfile so the app stays dependency-free · its 7:07 AM Phoenix schedule. Logs are public: counts only |
| `js/wombkeepers.js` · `js/wombkeepersview.js` · `data/wombkeepers.json` · `tests/wombkeepers.test.js` | Wombkeepers provider content (1.10.0): the guide extract copied as-is · link + band helpers · the pager card at the top of Resources and the reference page at `#resources/wombkeepers` (fifteen collapsible sections, each with its page attribution; First Call linked at the end) · shape + helper tests. Display only — nothing reads it into logic; the one derivation is which "When to call" band starts open, from the pill's week. |
| `js/obcall.js` · `tests/obcall.test.js` | OB Call content, verbatim from `2026-09-16_OB_First_Call_Guide_v1.pdf` (pure data) + shape tests |
| `data/seed.json` | All events, guide sections and checklist items extracted verbatim from v1; each event also carries `est` — its estimate as week/day of pregnancy, or a fixed calendar date |
| `data/resources.json` · `tests/resources.test.js` | Resources tab content (Listen episodes, verbatim from `Pregnancy_Podcast_Guide_v2.pdf`) + shape tests. Add new resources here. |
| `data/lists.json` · `tests/lists.test.js` · `tools/extract-lists.mjs` | The sectioned lists (Clothing & Accessories, Nursery Essentials), extracted verbatim from `2026-09-25_Baby_Clothing_Nursery_Lists_v1.md` by `npm run lists`; the test re-reads the markdown and checks every row. Items carry `priority`, `qty` or per-size `sizes`, `notes`, and `child` (night-caddy contents); sections carry `intro`, `note`, `infoBefore` / `infoAfter` cards. |
| `tools/extract-seed.mjs` | v1 seed extractor |
| `sw.js` · `manifest.webmanifest` · `icons/` | PWA bits. The worker also answers `appointments/<key>.ics?ics=…` with the file as `text/calendar` (1.12.0) — that is what makes iPhone Safari, standalone included, hand an "Add to calendar" tap to Apple Calendar; without a worker in control the link falls back to a Blob download |
| `firestore.rules` · `firebase-config.example.js` | Sync setup templates |

Data model: one IndexedDB store of documents shaped `{ id: "coll/key", coll, key,
updatedAt, updatedBy, ...fields }` across fifteen collections — `events` (per-event
done/notes, plus the confirmed `date`, `time`, `dateBy`, `dateAt` once one is
entered), `items` (checklist checks, edits, custom items), `notes`, `questions`,
`obcall` (first-call checks, fill-in fields and per-step notes), `resources`
(listened ticks, keyed by episode id), `settings` (`due`, the
household's due date — absent means the config default; `setBy` / `setAt` /
`source` say who last moved it and from where; and `budget`, the ceiling with
`setBy` / `setAt`), `visits` (one doc per visit:
`date`, `time`, `type`, `gest` — the week + day stamped from the app's week
math when the date was saved, plus the due date it was counted against —
`provider`, `seenBy`, `attendees`, `vitals` {weight, bloodPressure,
fundalHeight, fetalHeartRate — free text}, `summary`, `nextSteps`, `status`
Upcoming / Completed — and, from 1.12.0, the optional `category` (one of the seven;
absent reads as OB visit, so no doc was rewritten), `title`, `location` and `endTime`;
a new doc carries all of them, 22 fields, 23 with `deleted` — the Firestore rules cap
a doc at 40), `results` (state for the twelve seeded records in
`js/visits.js` plus custom ones: `status` with a `history` of {status, at, by},
`scheduledDate`, `resultDate`, `result`, `notes`, `linkedVisitId`; the dating
ultrasound also carries `confirmedDueDate`), `decisions` (state for the thirteen
seeded decisions in `js/decisions.js` plus custom ones: `owner` Q / Staci /
Both, `decideBy` date, `decideByWeek` integer, `status` Open / Researching /
Blocked / Closed, `context`, `blockedBy`, `unblocks`, `decision`, `closedAt`,
`closedBy` — never deleted), `symptoms` (one doc per logged symptom: `type`,
`severity` 1–3, `note`, `day` in Phoenix, `at`, and `gest` — the week stamped at
save, never rewritten), `days` (keyed by date: `sleepHours`, `mood`, `appetite`), `weekactions` (done /
`doneBy` / `doneAt` on the "This week" seeds, plus `custom` items with `week`,
`title`, `category`), `devices` (one doc per phone that turned reminders on: `endpoint`,
`keys`, `who`, `enabled`), `photos` (1.14.0, one doc per photo: `image` — a JPEG data URL, long edge
1600px at most and under 700,000 characters because Firestore caps a doc at 1 MiB — `width`, `height`,
`caption`, `date`, `gest`; a delete also sets `image` to null, and always wins over an edit made on the
other phone, so the picture itself is gone from both phones and the server). The sender also keeps `remindersSent`
(`{visit}_{date}_{threshold}`) in Firestore; the phones never read it.
Twelve OB questions are seeded as content (`SEED_QUESTIONS` in `js/visits.js`, 1.10.0): they show as Open with no doc, and the first action on one writes its doc (carrying the text). `data/pending-wombkeepers-seeds.json` holds Wombkeepers-sourced seeds for F7–F10; the app doesn't read it.
Questions gained `askedAtVisitId`
and the `dropped` status; anything written before 1.5.0 reads as Open. Items on
the five budget lists may carry `estimatedCost`, `actualCost`, `purchasedAt`,
`purchasedBy`, `coverage`, `vendor`, `link` (1.8.0); an item without them is
exactly what it was. Gift and Registry items never enter spent or committed —
their value shows beside the numbers as "received as gifts / registry", not
counted. The breast pump's Insurance / $0 estimate is a seed overlay
in `js/budget.js`, not a doc. "HSA" is a label we put on an item, never a ruling.
Deletes are soft (`deleted: true`) so they replicate. Firestore holds the same
docs at `households/<code>/<coll>/<key>`; the newer `updatedAt` wins.

---

## 2. Turn on sync (Firebase, free tier)

Takes about ten minutes. You need a Google account.

### Create the project

1. Go to <https://console.firebase.google.com> → **Create a project** (or "Add project").
2. Name it `baby-hightower` → **Continue**.
3. Google Analytics: toggle **off** → **Create project** → wait → **Continue**.

### Create the database

4. Left sidebar → **Build** → **Firestore Database** → **Create database**.
5. Location: pick `us-west1` or `us-central1` (any is fine) → **Next**.
6. Choose **Start in production mode** → **Create**. (We'll paste our own rules next.)

### Lock it to your household code

7. Firestore → **Rules** tab. Delete everything in the editor and paste the
   contents of [`firestore.rules`](firestore.rules).
8. Replace `CHANGE-ME-household-code` with the exact code you'll type into the
   app (case-sensitive; make it long — it's the password). Example:
   `hightower-may11-sedona-2027`.
9. **Publish**.

   What this does: reads and writes are allowed *only* under
   `households/<your code>/…`. Every other path is denied, and no document may
   carry more than 40 fields. Anyone who knows the code can read/write your
   data, so don't reuse a guessable word.

### Register the web app and get the config

10. Click the **gear** next to "Project Overview" → **Project settings**.
11. Scroll to **Your apps** → click the **`</>`** (Web) icon.
12. Nickname `baby-hightower-web`. Leave "Firebase Hosting" unchecked → **Register app**.
13. Under "Add Firebase SDK", choose **Use npm** or **CDN** — either way, copy
    just the `firebaseConfig = { ... }` object → **Continue to console**.
14. In this folder: copy `firebase-config.example.js` to `firebase-config.js`
    and paste your values in. It's gitignored; never commit it.

    ```bash
    cp firebase-config.example.js firebase-config.js
    ```

15. Reload the app. The dot in the header turns **green** and Settings shows
    "Syncing". If it turns red with "Sync blocked", the household code in the
    app doesn't match the one in the rules.

### Authorized domains (only if you deploy)

16. Firestore doesn't need domain allow-listing for this setup. If you later
    add Firebase Auth, add your GitHub Pages domain under **Authentication →
    Settings → Authorized domains**.

### Optional hardening

The API key in `firebase-config.js` is not a secret (it only identifies the
project); the household code in the rules is what gates access. If you want a
second lock, enable **Authentication → Sign-in method → Anonymous**, add
`request.auth != null &&` to the rule, and call `signInAnonymously()` in
`js/sync.js` before the listeners start.

---

## 3. Deploy to GitHub Pages

Repo will live at `github.com/pokerbrainupgrade-a11y/baby-hightower`; the app
will be at `https://pokerbrainupgrade-a11y.github.io/baby-hightower/`.
All paths in the app are relative, so it works from that sub-path as-is.

1. On GitHub: **New repository** → name `baby-hightower` → **Private** → don't
   add a README (we have one) → **Create repository**.
2. Push:

   ```bash
   git remote add origin git@github.com:pokerbrainupgrade-a11y/baby-hightower.git
   ```

   ```bash
   git push -u origin main
   ```

3. Repo → **Settings** → **Pages** → Source: **Deploy from a branch** → Branch:
   `main`, folder `/ (root)` → **Save**. First deploy takes ~1 minute.

4. **The config file.** `firebase-config.js` is gitignored, so Pages won't have
   it and the deployed app will run local-only. Two options:

   * **Simplest (recommended for a private repo):** remove `firebase-config.js`
     from `.gitignore` and commit it. The Firebase API key isn't a secret; the
     rules do the gating. Since the repo is private, nobody else sees it anyway.
   * **Keep it out of git:** create a GitHub Actions workflow that writes the
     file from a repository secret at deploy time. Ask and I'll add it.

5. Every deploy that changes app files: bump `VERSION` in `sw.js` and
   `APP_VERSION` in `js/config.js`, commit, push. Installed phones show an
   **"Update ready → Reload"** toast the next time they open the app.

GitHub Pages private-repo note: Pages on a private repo requires GitHub Pro or
an organization plan; on a free personal account the repo must be public for
Pages to serve. If that's the case, keep `firebase-config.js` committed only if
you're comfortable with the API key being visible (it's standard practice for
Firebase web apps — the rules are the security boundary), or use the Actions
secret approach.

---

## 4. Add to Home Screen

Do this on **both phones**, then type the **same household code** in each.

**iPhone (Safari — must be Safari, not Chrome):**
1. Open the app URL in Safari.
2. Tap the **Share** button (square with arrow, bottom centre).
3. Scroll the sheet → **Add to Home Screen** → **Add**.
4. Open "Baby H" from the home screen. It runs full-screen with no browser
   chrome. Pick who you are and type the household code.

**Android (Chrome):**
1. Open the app URL in Chrome.
2. Tap **⋮** (top right) → **Install app** (or "Add to Home screen") → **Install**.
3. Open it from the launcher / app drawer.

To confirm it's installed: Settings (gear, top right) → "Installed: Home screen app".

---

## 5. Appointment reminders

Settings → Reminders → **Turn on reminders on this phone**, once on each phone (on iPhone, from the
Home Screen app). Each morning around 7 AM Phoenix a GitHub Actions job (**Appointment reminders**)
pushes what's due: two weeks, one week and one day before. An appointment booked late gets one
catch-up reminder, not three; moving the date starts it over; Completed, deleted and undated ones
are skipped. Tapping a reminder opens that appointment.

* **Secrets** (repo → Settings → Secrets and variables → Actions): `FIREBASE_SERVICE_ACCOUNT` (the
  JSON key), `HOUSEHOLD_CODE` (exactly as typed in the app), `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
  The public VAPID key is in `js/config.js`; replacing the pair means turning reminders on again on
  each phone.
* **Test it:** Actions → Appointment reminders → Run workflow → tick **test**. Every phone with
  reminders on gets "Test reminder (test:true)"; nothing is recorded.
* **If a run fails** GitHub emails the repo owner. The log says which step, never any content.
* **GitHub pauses scheduled jobs in a public repo after 60 days without a commit.** It emails first;
  Actions → Appointment reminders → **Enable workflow** turns it back on.

---

## 6. Backups

Settings → **Export everything as JSON**. On iPhone this opens the share sheet
(save to Files, AirDrop to the Mac, etc.); elsewhere it downloads a file. The
export contains every photo, check, note, question and event state; photos make it large. The seed content
(timeline, guide, list items) lives in the app itself.

---

## 7. Things to know

* **Theme.** Settings → Theme: Current, Boy or Girl. It's a household setting (`settings/theme`, with
  who and when), so both phones follow it; switching asks first. Each phone also remembers the last
  theme it saw so the first paint is already right. Warnings (danger, over budget, blocked, late) keep
  their own colour in every theme.
* **UI checks.** `docs/ui-baseline.md` + `docs/ui-baseline/` are the pre-R-1 record (UI-0);
  `docs/ui/<version>/` holds every tab at 390px and 1280px per theme. From 1.12.0 the capture seeds
  three appointments first (two upcoming, one completed) so Today's card and the Appointments list
  show real rows; the clock is fixed at Wed Oct 14 2026 12:00 America/Phoenix.
* **Add to calendar.** Every dated appointment has one. The `.ics` is built on the phone (no server,
  no calendar API) with the appointment's wall time in America/Phoenix and the zone defined inline, so
  a calendar in any zone shows the right hour and DST never moves it. The reminders are a day and an
  hour before; an appointment without a time is an all-day event. On iPhone the file opens straight
  into Calendar ("Add"); on Android / desktop it downloads and opens in the calendar app.

* **Week math.** Weeks count from LMP (Aug 3), exactly as v1 did: the due date
  is 40w1d and every "WEEK N" Tuesday on the timeline is Nw1d. The countdown
  counts to the due date. One nuance: by strict counting the third trimester
  (28w0d) begins Mon Feb 15, one day before v1's "Feb 16" line — the app
  follows the math for grouping, and draws the T3 range line at 28w1d like v1.
* **Due date.** Settings → Due date. It's stored in Firestore (`settings/due`)
  so both phones agree; changing it moves the LMP with it (due stays 40w1d) and
  every week-based estimate, the trimester ranges, the week counter and the
  countdown follow. `DUE`/`LMP` in `js/config.js` are only the defaults now.
  The dating ultrasound record (Visits → Results & labs) has an optional
  **confirmed due date**; setting it puts a banner on Today ("confirmed as" /
  "revised from May 11, 2027 to …") with one button, **Update app due date**.
  That asks first, records who and when on `settings/due`, and can be undone
  from the same banner (back to May 11). Live week math re-derives; the week
  already stamped on each visit (`gest`) is never rewritten — it says which due
  date it was counted against.
* **Estimated vs confirmed dates.** Every timeline event shows either its
  estimate (`~`, muted — recalculated from the due date, or fixed for
  calendar-bound things like Thanksgiving and the two trips) or a confirmed
  date (`✓`, full weight, optional time). Tap the date anywhere to set or clear
  it. Confirmed dates never move automatically; they live on the event's own
  `events/<id>` doc, keyed by the stable id, so app updates can't wipe them.
  The timeline re-sorts (and re-groups by trimester) on every change.
* **Two phones, one item, both offline.** Last write wins per document when
  they reconnect. Nothing merges character-by-character — that's by design.
* **Identity** is per phone (Settings → Switch) and stamped on every write.
* **Offline.** The service worker precaches the whole app; the Firebase SDK is
  cached after first load. Writes made offline go to IndexedDB immediately and
  push when the network is back (Firestore's own offline queue handles the
  in-flight ones).
* **Lists are content, ticks are state.** Every list and its seed items come
  from `data/seed.json` + `data/lists.json` at boot; only a tick, an edit or a
  custom item becomes an `items/<id>` doc. Adding a list to the data files is
  therefore additive — nothing on either phone is reset. Sectioned-list ids
  are section-scoped (`clothing-1a-3`), so inserting into one section doesn't
  shift the others; `Skip` items don't count toward a list's progress.
* **Seed edits.** Change text in v1 → `npm run seed` → commit. Item ids are
  positional (`gobag-3`), so inserting an item mid-list shifts ids after it
  (checks on those would move); append instead. Event ids embed the v1 date,
  and `tests/estimates.test.js` pins all 26 of them — don't change dates in the
  v1 HTML (set them in the app instead); if you must, the test tells you which
  ids moved. Which events are calendar-fixed lives in `FIXED` in
  `tools/extract-seed.mjs`.
