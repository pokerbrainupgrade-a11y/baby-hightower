// Push reminders for appointments (1.13.0). Pure logic, no DOM, no store —
// node-testable (tests/reminders.test.js). Two callers: the Settings screen
// (what state is this phone in?) and tools/reminders/send.mjs, the daily job
// that decides what's due and sends it.
import { dayNumber, isISO } from './dates.js';
import { visitStatus } from './visits.js';
import { appointmentTitle, whenLine } from './appointments.js';

// ---------- what's due ----------
/** Days before an appointment, largest first. */
export const THRESHOLDS = [14, 7, 1];
const COPY = {
  14: (t) => `Request time off: ${t} in 2 weeks`,
  7: (t) => `1 week out: ${t}`,
  1: (t) => `Tomorrow: ${t}`,
};

/** The sent marker's doc id. The date is part of it, so a rescheduled appointment starts over. */
export const sentId = (key, date, threshold) => `${key}_${date}_${threshold}`;
/** Where a tap lands, relative to the app's own folder. */
export const visitUrl = (key) => `./#visits/v/${key}`;

/**
 * The one reminder an appointment is owed today ('YYYY-MM-DD', Phoenix), or
 * null. Only the most urgent threshold reached counts, and `mark` carries it
 * plus every larger one — so something booked three days out gets a single
 * catch-up reminder, not two. `sent` is the Set of marker ids already written.
 */
export function reminderFor(v, today, sent = new Set()) {
  if (!v?.key || v.deleted || visitStatus(v) === 'Completed' || !isISO(v.date)) return null;
  const days = dayNumber(v.date) - dayNumber(today);
  if (days <= 0) return null;
  const reached = THRESHOLDS.filter((t) => days <= t);
  if (!reached.length) return null;
  const threshold = Math.min(...reached);
  if (sent.has(sentId(v.key, v.date, threshold))) return null;
  return {
    visitKey: v.key, date: v.date, threshold,
    mark: reached.map((t) => ({ id: sentId(v.key, v.date, t), threshold: t })),
    message: { title: COPY[threshold](appointmentTitle(v)), body: whenLine(v), url: visitUrl(v.key) },
  };
}

/** Everything owed today, soonest appointment first. */
export const dueReminders = (visits, today, sent) => visits.map((v) => reminderFor(v, today, sent)).filter(Boolean)
  .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

export const TEST_MESSAGE = { title: 'Test reminder (test:true)', body: 'Reminders are working on this phone.', url: './#today' };

/** A device doc the sender can actually reach. */
export const canReceive = (d) => !!(d && d.enabled === true && !d.deleted && d.endpoint && d.keys?.p256dh && d.keys?.auth);

// ---------- this phone ----------
/** iPhone or iPad. An iPad calls itself a Mac, but only an iPad has a touch screen. */
export const isIPhone = ({ userAgent = '', maxTouchPoints = 0 } = {}) => /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/**
 * What Settings shows: 'install' (iPhone only allows push from the Home Screen
 * app) · 'unsupported' · 'blocked' (notifications refused) · 'on' · 'off'.
 * On means both halves agree: the phone holds a live subscription, and the
 * synced doc lists that same one as enabled.
 */
export function phoneState({ iphone, standalone, supported, permission, endpoint, device }) {
  if (iphone && !standalone) return 'install';
  if (!supported) return 'unsupported';
  if (permission === 'denied') return 'blocked';
  return permission === 'granted' && endpoint && device?.enabled === true && device.endpoint === endpoint ? 'on' : 'off';
}

/** The VAPID public key (base64url) as the bytes PushManager.subscribe wants. */
export function keyBytes(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}
