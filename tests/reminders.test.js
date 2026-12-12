// Run: npm test  (node --test)
// Appointment reminders (1.13.0): which one is owed today, the sent markers
// that stop repeats, what Settings shows, and the daily sender itself
// (tools/reminders/send.mjs) against an in-memory Firestore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APP_VERSION, VAPID_PUBLIC_KEY } from '../js/config.js';
import { addDays, todayISO } from '../js/dates.js';
import { THRESHOLDS, sentId, reminderFor, dueReminders, isIPhone, phoneState, keyBytes } from '../js/reminders.js';
import { run, report } from '../tools/reminders/send.mjs';

const TODAY = '2026-12-14';
const visit = (days, more = {}) => ({ key: 'v-1', date: addDays(TODAY, days), time: '09:00', category: 'Tour', title: 'Hospital tour', status: 'Upcoming', gest: { weeks: 20, day: 1 }, ...more });
const marks = (r) => r.mark.map((m) => m.threshold);

// ---------- the rules ----------
test('each threshold day sends its own copy; body is the card\'s date line; the tap opens the appointment', () => {
  const title = (days) => reminderFor(visit(days), TODAY)?.message.title;
  assert.equal(title(14), 'Request time off: Hospital tour in 2 weeks');
  assert.equal(title(7), '1 week out: Hospital tour');
  assert.equal(title(1), 'Tomorrow: Hospital tour');
  const { message } = reminderFor(visit(7), TODAY);
  assert.equal(message.body, 'MON, DEC 21 · 9:00 AM · 20w 1d');
  assert.equal(message.url, './#visits/v/v-1');
  assert.equal(reminderFor(visit(7, { title: '', category: undefined, type: 'Prenatal' }), TODAY).message.title, '1 week out: Prenatal visit');
});

test('boundaries: nothing at 15 days, today, or past', () => {
  assert.deepEqual([15, 14, 8, 7, 2, 1, 0, -1].map((d) => reminderFor(visit(d), TODAY)?.threshold ?? null), [null, 14, 14, 7, 7, 1, null, null]);
});

test('a late booking gets one catch-up reminder: the most urgent, marking every larger one', () => {
  assert.deepEqual(marks(reminderFor(visit(14), TODAY)), [14]);
  assert.deepEqual(marks(reminderFor(visit(3), TODAY)), [14, 7]);
  assert.deepEqual(marks(reminderFor(visit(1), TODAY)), [14, 7, 1]);
});

test('walking the calendar: exactly three reminders, one per threshold, however often the job runs', () => {
  const v = { ...visit(0), date: addDays(TODAY, 20) };
  const sent = new Set(), got = [];
  for (let i = 0; i <= 22; i++) for (let again = 0; again < 2; again++) {
    const r = reminderFor(v, addDays(TODAY, i), sent);
    if (r) { got.push([20 - i, r.threshold]); r.mark.forEach((m) => sent.add(m.id)); }
  }
  assert.deepEqual(got, [[14, 14], [7, 7], [1, 1]]);
});

test('a rescheduled date re-arms; the old date\'s markers don\'t carry over', () => {
  const sent = new Set(THRESHOLDS.map((t) => sentId('v-1', addDays(TODAY, 1), t)));
  assert.equal(reminderFor(visit(1), TODAY, sent), null);
  assert.equal(reminderFor(visit(7), TODAY, sent).threshold, 7);
});

test('deleted, Completed and undated appointments are skipped; the rest come soonest first', () => {
  for (const more of [{ deleted: true }, { status: 'Completed' }, { date: '' }, { date: null }, { date: '2026-13-40' }]) assert.equal(reminderFor(visit(7, more), TODAY), null, JSON.stringify(more));
  assert.deepEqual(dueReminders([visit(14, { key: 'b' }), visit(30, { key: 'c' }), visit(1, { key: 'a' })], TODAY, new Set()).map((r) => r.visitKey), ['a', 'b']);
});

// ---------- this phone ----------
test('Settings state: Home Screen first on iPhone; on only when the phone and the synced doc agree', () => {
  const ok = { iphone: true, standalone: true, supported: true, permission: 'granted', endpoint: 'https://p/1', device: { enabled: true, endpoint: 'https://p/1' } };
  assert.equal(phoneState(ok), 'on');
  assert.equal(phoneState({ ...ok, standalone: false, supported: false }), 'install');
  assert.equal(phoneState({ ...ok, iphone: false, standalone: false }), 'on');
  assert.equal(phoneState({ ...ok, supported: false }), 'unsupported');
  assert.equal(phoneState({ ...ok, permission: 'denied' }), 'blocked');
  for (const off of [{ permission: 'default' }, { endpoint: null }, { device: undefined }, { device: { ...ok.device, enabled: false } }, { endpoint: 'https://p/2' }]) assert.equal(phoneState({ ...ok, ...off }), 'off', JSON.stringify(off));
  assert.ok(isIPhone({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }));
  assert.ok(isIPhone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }));
  assert.ok(!isIPhone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }));
});

test('the committed public key is a real P-256 point', () => {
  const b = keyBytes(VAPID_PUBLIC_KEY);
  assert.equal(b.length, 65);
  assert.equal(b[0], 4);
  assert.deepEqual(Buffer.from(b), Buffer.from(VAPID_PUBLIC_KEY, 'base64url'));
});

test('release: one version everywhere, and every module is precached', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const sw = read('sw.js');
  assert.equal(sw.match(/const VERSION = '([^']+)'/)[1], APP_VERSION);
  assert.equal(JSON.parse(read('package.json')).version, APP_VERSION);
  for (const f of readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js'))) assert.ok(sw.includes(`'./js/${f}'`), `${f} missing from ASSETS`);
  assert.match(read('js/sync.js'), /const COLLS = \[[^\]]*'devices'/);
});

// ---------- the sender ----------
const CODE = 'SECRET-household';
const NOW = Date.parse(`${TODAY}T14:07:00Z`);
/** Just enough Firestore: households/{code}/{coll}/{id}, get, merge-set, batch. */
function fakeDb(colls) {
  const data = new Map(Object.entries(colls).map(([c, docs]) => [c, new Map(docs.map((d) => [d.key, d]))]));
  const coll = (c) => { if (!data.has(c)) data.set(c, new Map()); return data.get(c); };
  const ref = (c, id) => ({ c, id, set: async (d, o) => { coll(c).set(id, o?.merge ? { ...coll(c).get(id), ...d } : d); } });
  return {
    data: coll,
    collection: (root) => ({ doc: (code) => {
      assert.deepEqual([root, code], ['households', CODE]);
      return { collection: (c) => ({ get: async () => ({ docs: [...coll(c)].map(([id, d]) => ({ id, data: () => d })) }), doc: (id) => ref(c, id) }) };
    } }),
    batch: () => { const ops = []; return { set: (r, d) => ops.push([r, d]), commit: async () => { for (const [r, d] of ops) await r.set(d); } }; },
  };
}
const phone = (key, more = {}) => ({ key, endpoint: `https://push.example/${key}`, keys: { p256dh: 'p', auth: 'a' }, who: 'Q', enabled: true, updatedAt: 1, ...more });
/** A push service: `answers[key]` is the status that phone's endpoint refuses with. */
function pusher(answers = {}) {
  const got = [];
  const push = async (sub, payload) => {
    const key = sub.endpoint.split('/').pop();
    if (answers[key]) throw Object.assign(new Error(sub.endpoint), { statusCode: answers[key] });
    got.push([key, JSON.parse(payload).title]);
  };
  return { got, push };
}

test('sender: reaches every enabled phone once; a second run the same day sends nothing', async () => {
  const db = fakeDb({ visits: [visit(1)], devices: [phone('a'), phone('b'), phone('off', { enabled: false }), phone('cut', { keys: null })] });
  const p = pusher();
  const c = await run({ db, push: p.push, code: CODE, now: NOW });
  assert.deepEqual(p.got.sort(), [['a', 'Tomorrow: Hospital tour'], ['b', 'Tomorrow: Hospital tour']]);
  assert.deepEqual(c, { devices: 2, due: 1, delivered: 2, failed: 0, turnedOff: 0, ok: true });
  assert.deepEqual([...db.data('remindersSent').keys()], THRESHOLDS.map((t) => `v-1_${addDays(TODAY, 1)}_${t}`));
  assert.equal((await run({ db, push: p.push, code: CODE, now: NOW })).due, 0);
  assert.equal(p.got.length, 2);
});

test('sender: "today" is the Phoenix day, not UTC\'s', async () => {
  // 11:30 PM Dec 14 in Phoenix is already Dec 15 in UTC
  const late = Date.parse('2026-12-15T06:30:00Z');
  assert.equal(todayISO(new Date(late)), TODAY);
  const p = pusher();
  await run({ db: fakeDb({ visits: [visit(1)], devices: [phone('a')] }), push: p.push, code: CODE, now: late });
  assert.deepEqual(p.got, [['a', 'Tomorrow: Hospital tour']]);
});

test('sender: 404 / 410 turns that phone off with a stamp that wins the sync; the other phone still gets everything', async () => {
  const ahead = NOW + 60_000;   // that phone's clock runs fast
  const db = fakeDb({ visits: [visit(1), visit(7, { key: 'v-2', title: 'Class' })], devices: [phone('a'), phone('gone', { updatedAt: ahead }), phone('lost')] });
  const p = pusher({ gone: 410, lost: 404 });
  const c = await run({ db, push: p.push, code: CODE, now: NOW });
  assert.deepEqual(p.got.map((g) => g[0]), ['a', 'a']);
  assert.deepEqual([c.turnedOff, c.failed, c.ok], [2, 0, true]);
  const d = db.data('devices').get('gone');
  assert.deepEqual([d.enabled, d.updatedAt > ahead, d.endpoint], [false, true, 'https://push.example/gone']);
  assert.equal(db.data('devices').get('a').enabled, true);
});

test('sender: nobody reached → nothing marked, so tomorrow tries again; another error fails the run but keeps the phone on', async () => {
  const none = fakeDb({ visits: [visit(7)], devices: [] });
  assert.deepEqual(await run({ db: none, push: pusher().push, code: CODE, now: NOW }), { devices: 0, due: 1, delivered: 0, failed: 0, turnedOff: 0, ok: true });
  assert.equal(none.data('remindersSent').size, 0);
  const down = fakeDb({ visits: [visit(7)], devices: [phone('a')] });
  const c = await run({ db: down, push: pusher({ a: 503 }).push, code: CODE, now: NOW });
  assert.deepEqual([c.failed, c.ok, down.data('remindersSent').size, down.data('devices').get('a').enabled], [1, false, 0, true]);
});

test('sender: a test run pushes only the test line and writes no markers; reaching nobody is a failure', async () => {
  const db = fakeDb({ visits: [visit(1)], devices: [phone('a'), phone('b')] });
  const p = pusher();
  assert.equal((await run({ db, push: p.push, code: CODE, test: true, now: NOW })).ok, true);
  assert.deepEqual(p.got.map((g) => g[1]), ['Test reminder (test:true)', 'Test reminder (test:true)']);
  assert.equal(db.data('remindersSent').size, 0);
  assert.equal((await run({ db: fakeDb({}), push: p.push, code: CODE, test: true, now: NOW })).ok, false);
});

test('sender: the public log line holds counts only', async () => {
  const c = await run({ db: fakeDb({ visits: [visit(1)], devices: [phone('a'), phone('b')] }), push: pusher({ b: 500 }).push, code: CODE, now: NOW });
  assert.equal(report(c), 'Phones with reminders on: 2. Reminders due: 1. Delivered: 1. Failed: 1. Phones turned off (subscription gone): 0.');
});
