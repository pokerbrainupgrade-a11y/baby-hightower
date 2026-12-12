// The daily reminder job (.github/workflows/reminders.yml). Reads the
// household's appointments, works out what's owed today (js/reminders.js holds
// every rule), pushes it to each phone with reminders on, and records what
// was sent.
//
// THE REPO IS PUBLIC, SO ARE ITS ACTIONS LOGS. Print counts and fixed words
// only: never a title, a date, an endpoint, the household code, or a library's
// own error message (Firestore's contain document paths, web-push's endpoints).
import { pathToFileURL } from 'node:url';
import { todayISO } from '../../js/dates.js';
import { dueReminders, canReceive, TEST_MESSAGE } from '../../js/reminders.js';

/**
 * One run. `db` is Firestore (firebase-admin), `push(subscription, payload)`
 * rejects with a `statusCode` when the push service refuses. Returns the
 * counts; `ok` is false when a phone that should have been reached wasn't.
 */
export async function run({ db, push, code, test = false, now = Date.now() }) {
  const home = db.collection('households').doc(code);
  const read = async (coll) => (await home.collection(coll).get()).docs.map((d) => ({ ...d.data(), key: d.id }));

  let devices = (await read('devices')).filter(canReceive);
  const count = { devices: devices.length, due: 0, delivered: 0, failed: 0, turnedOff: 0 };

  let due = [{ message: TEST_MESSAGE, mark: [] }];
  if (!test) {
    const sent = new Set((await read('remindersSent')).map((d) => d.key));
    due = dueReminders(await read('visits'), todayISO(new Date(now)), sent);
  }
  count.due = due.length;

  for (const r of due) {
    let reached = 0;
    const gone = new Set();
    await Promise.all(devices.map(async (d) => {
      try {
        await push({ endpoint: d.endpoint, keys: d.keys }, JSON.stringify(r.message));
        reached += 1;
      } catch (e) {
        if (e?.statusCode !== 404 && e?.statusCode !== 410) { count.failed += 1; return; }
        gone.add(d.key);
        // The phones keep whichever copy has the newer updatedAt (store.applyRemote), so this
        // has to beat the phone's own stamp, even if that phone's clock runs ahead.
        await home.collection('devices').doc(d.key).set({ enabled: false, updatedAt: Math.max(now, (d.updatedAt || 0) + 1), updatedBy: 'reminders' }, { merge: true });
      }
    }));
    count.delivered += reached;
    count.turnedOff += gone.size;
    devices = devices.filter((d) => !gone.has(d.key));
    // Reached nobody → not sent: tomorrow's run tries again.
    if (reached && r.mark.length) {
      const batch = db.batch();
      for (const m of r.mark) batch.set(home.collection('remindersSent').doc(m.id), { visitKey: r.visitKey, date: r.date, threshold: m.threshold, sentAt: now });
      await batch.commit();
    }
  }
  return { ...count, ok: count.failed === 0 && (!test || count.delivered > 0) };
}

export const report = (c) => `Phones with reminders on: ${c.devices}. Reminders due: ${c.due}. Delivered: ${c.delivered}. Failed: ${c.failed}. Phones turned off (subscription gone): ${c.turnedOff}.`;

async function main() {
  let stage = 'setup';
  const fail = (e) => {
    const why = e?.code ?? e?.name ?? 'unknown';
    console.error(`Reminders failed during ${stage} (${/^[\w/-]{1,40}$/.test(String(why)) ? why : 'unknown'}).`);
    process.exit(1);
  };
  process.on('unhandledRejection', fail);
  process.on('uncaughtException', fail);

  const need = ['FIREBASE_SERVICE_ACCOUNT', 'HOUSEHOLD_CODE', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
  const env = Object.fromEntries(need.map((k) => [k, (process.env[k] || '').trim()]));
  const missing = need.filter((k) => !env[k]);
  if (missing.length) { console.error(`Missing repository secrets: ${missing.join(', ')}.`); process.exit(1); }
  const test = process.env.TEST === 'true';

  try {
    const [{ initializeApp, cert }, { getFirestore }, { sendNotification }, { VAPID_PUBLIC_KEY }] = await Promise.all([
      import('firebase-admin/app'), import('firebase-admin/firestore'), import('web-push'), import('../../js/config.js'),
    ]);
    stage = 'reading the service account secret';
    const app = initializeApp({ credential: cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT)) });
    stage = 'the run';
    const options = {
      vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
      TTL: 12 * 3600, urgency: 'high', timeout: 20_000,   // a phone off past the evening shouldn't get "Tomorrow" a day late
    };
    const result = await run({ db: getFirestore(app), push: (sub, payload) => sendNotification(sub, payload, options), code: env.HOUSEHOLD_CODE, test });
    console.log(`${test ? 'Test run. ' : ''}${report(result)}`);
    if (test && !result.devices) console.error('No phone has reminders on under this household code. Turn them on in Settings, or check the HOUSEHOLD_CODE secret.');
    process.exit(result.ok ? 0 : 1);
  } catch (e) { fail(e); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
