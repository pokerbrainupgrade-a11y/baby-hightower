# baby-hightower

Private two-phone pregnancy PWA for Q & Staci. Due 2027-05-11, LMP 2026-08-03,
all dates America/Phoenix. Vanilla JS, no build step, one static folder;
IndexedDB on-device, Firestore sync when `firebase-config.js` is present.
Run: `npm start` · tests: `npm test` (Playwright; wait for the service worker's
post-install reload before asserting) · deploy: GitHub Pages serves `main` (root) at
https://pokerbrainupgrade-a11y.github.io/baby-hightower/ on every push; bump `VERSION`
in `sw.js` and `APP_VERSION` in `js/config.js` first.
Photos live only in the synced store (`photos` collection), never in this repo — it is public; local `photos/` is git-ignored.
`firebase-config.js` holds real keys — never print or commit it (see .gitignore).
Venture PERS; README in ../README.md. Operator rules: ~/Anubis/anubis-skills/brain/AGENTS.md.
