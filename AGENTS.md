# baby-hightower

Private two-phone pregnancy PWA for Q & Staci. Due 2027-05-11, LMP 2026-08-03,
all dates America/Phoenix. Vanilla JS, no build step, one static folder;
IndexedDB on-device, Firestore sync when `firebase-config.js` is present.
Run: `npm start` · tests: `npm test` (Playwright; wait for the service worker's
post-install reload before asserting) · deploy: Firebase Hosting from this Mac.
`firebase-config.js` holds real keys — never print or commit it (see .gitignore).
Venture PERS; README in ../README.md. Operator rules: ~/Anubis/anubis-skills/brain/AGENTS.md.
