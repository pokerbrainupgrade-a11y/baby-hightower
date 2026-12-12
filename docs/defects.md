# Defects below P1

One line per known defect. Move it to Fixed with the commit that fixed it.
Columns: date found · where · what is wrong · how to see it.

## Open

- 2026-12-12 · tools/reminders/send.mjs, sent markers · markers are per household, not per phone: if one phone gets a reminder and the other phone's push service has a temporary error, the second phone never gets that one (the run does go red and GitHub emails) · codex review of 099abc0.
- 2026-12-12 · tools/reminders/send.mjs, turning off a dead phone · if a phone turns reminders off and on again in the seconds the daily job is running, the job can switch the new subscription off; Settings then shows Off · codex review of 099abc0.
- 2026-12-12 · js/reminders.js, catch-up titles · a late booking uses the fixed wording of its threshold, so 3 days out reads "1 week out" and 8 days out reads "in 2 weeks"; the date in the body is right. The wording is as specified · codex review of 099abc0.

## Fixed
