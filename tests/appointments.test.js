// Run: npm test  (node --test)
// Appointments (1.12.0): the Visits docs widened to any category. Old docs
// read as OB visits untouched; Today's "next appointment" picks across
// categories; the .ics file keeps America/Phoenix wall time whatever the
// phone's zone or the calendar's DST; the gestational stamp is the visit's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DUE } from '../js/config.js';
import { setDue, todayISO } from '../js/dates.js';
import { gestFor, sortVisits } from '../js/visits.js';
import {
  CATEGORIES, DEFAULT_CATEGORY, APPT_FILTERS, categoryOf, isOB, appointmentTitle, apptPasses,
  nextAppointment, endOf, phoenixInstant, icsFor, icsFileName, fold, whenLine,
} from '../js/appointments.js';
import { store } from '../js/store.js';

const fresh = () => { store.docs = new Map(); store.identity = { user: 'Q', code: 'test' }; setDue(null); };
// The store's write() goes through IndexedDB; here it is the same merge + stamp, in memory.
store.write = async function (coll, key, patch) {
  const id = `${coll}/${key}`;
  const prev = this.docs.get(id) || { id, coll, key, createdAt: Date.now(), createdBy: this.user };
  const doc = { ...prev, ...patch, updatedAt: Date.now(), updatedBy: this.user };
  this.docs.set(id, doc);
  this.emit();
  return doc;
};
/** A visit doc exactly as 1.11.0 wrote it — no category, title, location or endTime. */
const OLD = { id: 'visits/v-old', coll: 'visits', key: 'v-old', createdAt: 1, createdBy: 'Staci', updatedAt: 1, updatedBy: 'Staci',
  date: '2026-10-06', time: '09:30', type: 'Prenatal', gest: { weeks: 9, day: 1, due: DUE }, provider: 'Wombkeepers', seenBy: '', attendees: '',
  status: 'Completed', vitals: { weight: '', bloodPressure: '', fundalHeight: '', fetalHeartRate: '' }, summary: 'all good', nextSteps: '' };
const lines = (ics) => ics.split('\r\n');
/** The named property of the VEVENT (the VTIMEZONE above it has its own DTSTART). */
const line = (ics, name) => { const L = lines(ics); return L.slice(L.indexOf('BEGIN:VEVENT')).find((l) => l.startsWith(name + ':') || l.startsWith(name + ';')); };

// ---------- categories: old docs default, nothing is rewritten ----------
test('seven categories; a doc without one (every pre-1.12.0 visit) is an OB visit titled by its type', () => {
  assert.deepEqual(CATEGORIES, ['OB visit', 'Ultrasound / Lab', 'Class', 'Tour', 'Pediatrician', 'Dental', 'Other']);
  assert.equal(DEFAULT_CATEGORY, 'OB visit');
  assert.equal(categoryOf(OLD), 'OB visit');
  assert.equal(categoryOf({}), 'OB visit');
  assert.equal(categoryOf({ category: 'Spa day' }), 'OB visit');   // unknown → OB, never a crash
  assert.equal(categoryOf({ category: 'Dental' }), 'Dental');
  assert.equal(isOB(OLD), true);
  assert.equal(isOB({ category: 'Tour' }), false);
  assert.equal(appointmentTitle(OLD), 'Prenatal visit');
  assert.equal(appointmentTitle({ type: 'Lab draw' }), 'Lab draw visit');
  assert.equal(appointmentTitle({ category: 'Tour' }), 'Tour');
  assert.equal(appointmentTitle({ category: 'Tour', title: '  Renewal Center tour ' }), 'Renewal Center tour');
  assert.equal(appointmentTitle({ category: 'Dental', title: '' }), 'Dental');
  assert.deepEqual(APPT_FILTERS, ['All', 'OB', 'Other']);
  assert.deepEqual([OLD, { category: 'Class' }].map((v) => apptPasses(v, 'OB')), [true, false]);
  assert.deepEqual([OLD, { category: 'Class' }].map((v) => apptPasses(v, 'Other')), [false, true]);
  assert.deepEqual([OLD, { category: 'Class' }].map((v) => apptPasses(v, 'All')), [true, true]);
});

test('an old doc is read, not migrated: the store never touches it until someone edits it', async () => {
  fresh();
  store.docs.set(OLD.id, { ...OLD });
  const v = store.visit('v-old');
  assert.deepEqual(v, OLD);                       // exactly what was stored
  assert.equal(store.obVisits().length, 1);
  assert.equal(store.lastCompletedVisit().key, 'v-old');
  assert.equal(store.docs.get(OLD.id).updatedAt, 1);   // reading added nothing, wrote nothing
  // an edit merges the one field and leaves the rest, still with no category written
  await store.saveVisit('v-old', { location: 'Suite 200' });
  const after = store.visit('v-old');
  assert.equal(after.location, 'Suite 200');
  assert.equal(after.category, undefined);
  assert.deepEqual(after.gest, OLD.gest);
  assert.equal(categoryOf(after), 'OB visit');
});

test('a new appointment writes every field once, well under the 40-field rule; an OB one keeps the provider default', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-14T12:00:00-07:00') });   // the fixtures' "today"
  fresh();
  const ob = store.visit(await store.addVisit({ date: '2026-10-20' }));
  assert.equal(ob.category, 'OB visit');
  assert.equal(ob.provider, 'Wombkeepers');
  assert.equal(ob.title, '');
  assert.equal(ob.location, '');
  assert.equal(ob.endTime, null);
  const tour = store.visit(await store.addVisit({ date: '2026-11-02', time: '14:00', endTime: '15:30', category: 'Tour', title: 'Renewal Center tour', location: '123 Main St' }));
  assert.equal(tour.category, 'Tour');
  assert.equal(tour.provider, '');
  assert.equal(tour.endTime, '15:30');
  assert.equal(tour.status, 'Upcoming');
  // the full doc, with a soft delete on top, is the biggest a visit doc gets
  const deleted = { ...tour, deleted: true };
  assert.equal(Object.keys(deleted).length, 23);
  assert.ok(Object.keys(deleted).length <= 40);
  assert.ok(!Object.values(tour).includes(undefined));
  // unknown category / bad times are cleaned on the way in
  const odd = store.visit(await store.addVisit({ date: '2026-11-03', category: 'Spa', time: '9am', endTime: '25:00' }));
  assert.equal(odd.category, 'OB visit');
  assert.equal(odd.time, null);
  assert.equal(odd.endTime, null);
  await store.saveVisit(odd.key, { category: 'Dental', time: '08:15', endTime: 'noon' });
  assert.equal(store.visit(odd.key).category, 'Dental');
  assert.equal(store.visit(odd.key).time, '08:15');
  assert.equal(store.visit(odd.key).endTime, null);
  await store.saveVisit(odd.key, { category: 'Nope' });
  assert.equal(store.visit(odd.key).category, 'OB visit');
});

// ---------- the gestational stamp on save ----------
test('saving from the sheet stamps the week exactly as a visit does, against the live due date, and never rewrites it', async () => {
  fresh();
  const key = await store.addVisit({ date: '2026-12-31', time: '20:00', category: 'Class', title: 'Birth class' });
  assert.deepEqual(store.visit(key).gest, gestFor('2026-12-31'));
  assert.deepEqual(store.visit(key).gest, { weeks: 21, day: 3, due: DUE });
  // the due date moves: the stamp stays, and says what it was counted against
  await store.setDueDate('2027-05-18');
  assert.deepEqual(store.visit(key).gest, { weeks: 21, day: 3, due: DUE });
  await store.saveVisit(key, { location: 'Room B' });
  assert.deepEqual(store.visit(key).gest, { weeks: 21, day: 3, due: DUE });
  // only a new date re-stamps, under the live anchor
  await store.saveVisit(key, { date: '2027-01-01' });
  assert.deepEqual(store.visit(key).gest, { weeks: 20, day: 4, due: '2027-05-18' });
  setDue(null);
});

// ---------- next appointment across categories ----------
test('Today leads with the soonest Upcoming appointment of any category; same day by time; stale ones stay off it', () => {
  const today = '2026-10-14';
  const list = [
    { key: 'ob', date: '2026-10-20', time: '09:00', status: 'Upcoming', createdAt: 5 },
    { key: 'dentist', date: '2026-10-16', time: '15:00', status: 'Upcoming', category: 'Dental', createdAt: 4 },
    { key: 'tour', date: '2026-10-16', time: '10:30', status: 'Upcoming', category: 'Tour', createdAt: 3 },
    { key: 'done', date: '2026-10-15', status: 'Completed', createdAt: 2 },
    { key: 'stale', date: '2026-10-01', status: 'Upcoming', category: 'Class', createdAt: 1 },
    { key: 'undated', date: '', status: 'Upcoming', category: 'Other', createdAt: 0 },
  ];
  assert.equal(nextAppointment(list, today).key, 'tour');
  assert.equal(nextAppointment(list.filter((v) => v.key !== 'tour'), today).key, 'dentist');
  // today itself counts; an untimed one sorts after the timed ones that day
  assert.equal(nextAppointment([...list, { key: 'now', date: today, status: 'Upcoming', createdAt: 9 }], today).key, 'now');
  assert.equal(nextAppointment([{ key: 'a', date: today, status: 'Upcoming' }, { key: 'b', date: today, time: '08:00', status: 'Upcoming' }], today).key, 'b');
  // nothing dated ahead → the oldest undated one, never the stale or the completed
  assert.equal(nextAppointment(list.filter((v) => !['ob', 'dentist', 'tour'].includes(v.key)), today).key, 'undated');
  assert.equal(nextAppointment([list[3], list[4]], today), null);
  assert.equal(nextAppointment([], today), null);
  // the list's own order agrees: same-day items by time
  assert.deepEqual(sortVisits(list).upcoming.map((v) => v.key), ['stale', 'tour', 'dentist', 'ob', 'undated']);
  assert.equal(whenLine(list[2]), 'FRI, OCT 16 · 10:30 AM');
  assert.equal(whenLine({ date: '2026-10-16', time: '10:30', endTime: '11:15' }), 'FRI, OCT 16 · 10:30 AM – 11:15 AM');
  assert.equal(whenLine({ date: '2026-10-16', time: '10:30', endTime: '10:00' }), 'FRI, OCT 16 · 10:30 AM');   // an end before the start is ignored
  assert.equal(whenLine({}), 'DATE TO SET');
});

test('store.nextAppointment reads every category; since-last-visit reads only OB', async () => {
  fresh();
  const t = todayISO();
  const ob = await store.addVisit({ date: '2027-02-02', category: 'OB visit' });
  const ped = await store.addVisit({ date: '2027-01-20', category: 'Pediatrician', title: 'Meet the pediatrician' });
  assert.equal(store.nextAppointment().key, ped);
  await store.saveVisit(ped, { status: 'Completed' });
  assert.equal(store.nextAppointment().key, ob);
  assert.equal(store.lastCompletedVisit(), null);          // the pediatrician visit is not an OB visit
  await store.saveVisit(ob, { status: 'Completed' });
  assert.equal(store.lastCompletedVisit().key, ob);
  assert.ok(t <= '2027-01-20');
});

// ---------- the calendar file: Phoenix wall time, no DST, ever ----------
test('endOf: the typed end when it is after the start, else an hour on, rolling over midnight by clock arithmetic', () => {
  assert.deepEqual(endOf('2026-10-04', '20:00'), { date: '2026-10-04', time: '21:00' });
  assert.deepEqual(endOf('2026-10-04', '23:59'), { date: '2026-10-05', time: '00:59' });
  assert.deepEqual(endOf('2026-10-05', '00:01'), { date: '2026-10-05', time: '01:01' });
  assert.deepEqual(endOf('2026-12-31', '23:30'), { date: '2027-01-01', time: '00:30' });
  assert.deepEqual(endOf('2026-10-04', '20:00', '21:45'), { date: '2026-10-04', time: '21:45' });
  assert.deepEqual(endOf('2026-10-04', '20:00', '19:00'), { date: '2026-10-04', time: '21:00' });   // not after the start → ignored
  assert.deepEqual(endOf('2026-10-04', '20:00', '20:00'), { date: '2026-10-04', time: '21:00' });
  assert.equal(endOf('2026-10-04', ''), null);
  assert.equal(endOf('nope', '20:00'), null);
});

test('Phoenix instants are UTC−7 on every date — the DST switch days of 2026 and 2027 included', () => {
  assert.equal(phoenixInstant('2026-10-04', '20:00'), Date.parse('2026-10-05T03:00:00Z'));
  assert.equal(phoenixInstant('2026-10-04', '23:59'), Date.parse('2026-10-05T06:59:00Z'));
  assert.equal(phoenixInstant('2026-10-05', '00:01'), Date.parse('2026-10-05T07:01:00Z'));
  // US DST begins Mar 14, 2027 and ended Nov 1, 2026; Arizona does not observe it
  for (const [d, t, utc] of [['2026-11-01', '01:30', '2026-11-01T08:30:00Z'], ['2027-03-14', '02:30', '2027-03-14T09:30:00Z'], ['2027-03-14', '09:00', '2027-03-14T16:00:00Z'], ['2027-07-04', '12:00', '2027-07-04T19:00:00Z']]) {
    assert.equal(phoenixInstant(d, t), Date.parse(utc), `${d} ${t}`);
  }
});

test('ics at 20:00, 23:59 and 00:01 Phoenix: DTSTART/DTEND carry the wall time with TZID, the zone block pins −0700', () => {
  const now = Date.parse('2026-10-14T19:00:00Z');
  const base = { key: 'v-abc', category: 'Tour', title: 'Hospital tour', location: 'HonorHealth Shea, 2nd floor', gest: { weeks: 8, day: 6, due: DUE } };
  const at = (date, time, endTime) => icsFor({ ...base, date, time, endTime }, { now });
  const a = at('2026-10-04', '20:00');
  assert.equal(line(a, 'DTSTART'), 'DTSTART;TZID=America/Phoenix:20261004T200000');
  assert.equal(line(a, 'DTEND'), 'DTEND;TZID=America/Phoenix:20261004T210000');
  const b = at('2026-10-04', '23:59');
  assert.equal(line(b, 'DTSTART'), 'DTSTART;TZID=America/Phoenix:20261004T235900');
  assert.equal(line(b, 'DTEND'), 'DTEND;TZID=America/Phoenix:20261005T005900');   // the hour after rolls to Oct 5, by the clock not by UTC
  const c = at('2026-10-05', '00:01');
  assert.equal(line(c, 'DTSTART'), 'DTSTART;TZID=America/Phoenix:20261005T000100');
  assert.equal(line(c, 'DTEND'), 'DTEND;TZID=America/Phoenix:20261005T010100');
  const d = at('2027-03-14', '09:00', '10:30');   // the US spring-forward morning: nothing moves
  assert.equal(line(d, 'DTSTART'), 'DTSTART;TZID=America/Phoenix:20270314T090000');
  assert.equal(line(d, 'DTEND'), 'DTEND;TZID=America/Phoenix:20270314T103000');
  // the one zone definition every calendar app resolves the TZID against
  const L = lines(a);
  const tz = L.slice(L.indexOf('BEGIN:VTIMEZONE'), L.indexOf('END:VTIMEZONE') + 1);
  assert.deepEqual(tz, ['BEGIN:VTIMEZONE', 'TZID:America/Phoenix', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0700', 'TZOFFSETTO:-0700', 'TZNAME:MST', 'END:STANDARD', 'END:VTIMEZONE']);
  assert.ok(!a.includes('DAYLIGHT'));
  // the rest of the event
  assert.equal(L[0], 'BEGIN:VCALENDAR');
  assert.equal(L[L.length - 2], 'END:VCALENDAR');
  assert.ok(a.endsWith('\r\n'));
  assert.equal(L[1], 'VERSION:2.0');
  assert.equal(line(a, 'UID'), 'UID:v-abc@baby-hightower');
  assert.equal(line(a, 'DTSTAMP'), 'DTSTAMP:20261014T190000Z');
  assert.equal(line(a, 'SUMMARY'), 'SUMMARY:Hospital tour');
  assert.equal(line(a, 'LOCATION'), 'LOCATION:HonorHealth Shea\\, 2nd floor');
  assert.match(line(a, 'DESCRIPTION'), /^DESCRIPTION:Tour\\n8w 6d pregnant/);
  assert.deepEqual(L.filter((l) => l.startsWith('TRIGGER')), ['TRIGGER:-P1D', 'TRIGGER:-PT1H']);
  assert.equal(L.filter((l) => l === 'BEGIN:VALARM').length, 2);
  assert.equal(L.filter((l) => l === 'ACTION:DISPLAY').length, 2);
  assert.ok(!a.includes('\n') || a.split('\n').every((l, i, arr) => i === arr.length - 1 || l.endsWith('\r')), 'CRLF only');
});

test('ics: no time → an all-day event; no date → no file; old docs title by type; names are file-safe', () => {
  const allDay = icsFor({ key: 'k', date: '2026-10-20' }, { now: 0 });
  assert.equal(line(allDay, 'DTSTART'), 'DTSTART;VALUE=DATE:20261020');
  assert.equal(line(allDay, 'DTEND'), 'DTEND;VALUE=DATE:20261021');
  assert.equal(line(allDay, 'SUMMARY'), 'SUMMARY:Other visit');   // no type either → 'Other' visit, as visitType reads it
  assert.equal(line(allDay, 'LOCATION'), undefined);
  const old = icsFor(OLD, { now: 0 });
  assert.equal(line(old, 'SUMMARY'), 'SUMMARY:Prenatal visit');
  assert.equal(line(old, 'DTSTART'), 'DTSTART;TZID=America/Phoenix:20261006T093000');
  assert.match(line(old, 'DESCRIPTION'), /^DESCRIPTION:OB visit\\n9w 1d pregnant\\nProvider: Wombkeepers\\n\\nall good$/);
  assert.equal(icsFor({ key: 'k', date: '' }), null);
  assert.equal(icsFor({ key: 'k', date: '2026-13-40' }), null);
  assert.equal(icsFileName(OLD), 'prenatal-visit-2026-10-06.ics');
  assert.equal(icsFileName({ category: 'Tour', title: 'Hospital tour: Shea / L&D!', date: '2026-11-02' }), 'hospital-tour-shea-ld-2026-11-02.ics');
  assert.equal(icsFileName({ category: 'Other', title: '???' }), 'appointment.ics');
});

test('ics: long lines fold at 75 octets with a leading space; commas, semicolons, newlines are escaped', () => {
  const longLoc = 'A'.repeat(120);
  const ics = icsFor({ key: 'k', date: '2026-10-20', time: '08:00', location: longLoc, title: 'x', category: 'Other', summary: 'line one\nline two; with, punctuation' }, { now: 0 });
  const L = lines(ics);
  for (const l of L) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, `${Buffer.byteLength(l, 'utf8')} octets: ${l.slice(0, 30)}`);
  const i = L.findIndex((l) => l.startsWith('LOCATION:'));
  assert.equal(L[i], 'LOCATION:' + 'A'.repeat(66));
  assert.equal(L[i + 1], ' ' + 'A'.repeat(54));
  // unfolded, the value is intact
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes(`LOCATION:${longLoc}`));
  assert.ok(unfolded.includes('DESCRIPTION:Other\\n\\nline one\\nline two\\; with\\, punctuation'));
  assert.equal(fold('short'), 'short');
  assert.equal(fold('é'.repeat(40)).split('\r\n').length, 2);   // 80 octets of two-byte characters → one fold, never mid-character
});
