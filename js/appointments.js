// Appointments (1.12.0): the Visits feature widened to any appointment. Pure
// logic, no DOM, no store — node-testable (tests/appointments.test.js).
//
// A visit doc is an appointment doc. Three optional fields are new —
// `category`, `title`, `location`, `endTime` — and a doc without them reads
// exactly as it did before: an OB visit, titled by its type. Nothing here
// rewrites a stored doc.
import { TZ } from './config.js';
import { isISO, addDays, formatDate, formatTime } from './dates.js';
import { visitType, visitStatus, gestLabel } from './visits.js';

// ---------- categories ----------
export const CATEGORIES = ['OB visit', 'Ultrasound / Lab', 'Class', 'Tour', 'Pediatrician', 'Dental', 'Other'];
export const DEFAULT_CATEGORY = 'OB visit';
/** A doc's category; absent or unknown (every doc written before 1.12.0) reads as an OB visit. */
export const categoryOf = (v) => (CATEGORIES.includes(v?.category) ? v.category : DEFAULT_CATEGORY);
/** The OB-only blocks (vitals, questions, results, since-last-visit) show for these. */
export const isOB = (v) => categoryOf(v) === DEFAULT_CATEGORY;
/** What the card and the page call it: the typed title, else "Prenatal visit" for an OB visit, else the category. */
export function appointmentTitle(v) {
  const t = String(v?.title || '').trim();
  if (t) return t;
  return isOB(v) ? `${visitType(v)} visit` : categoryOf(v);
}

// ---------- list filter: All · OB · Other ----------
export const APPT_FILTERS = ['All', 'OB', 'Other'];
export function apptPasses(v, filter) {
  if (filter === 'OB') return isOB(v);
  if (filter === 'Other') return !isOB(v);
  return true;
}

// ---------- "Next appointment" on Today ----------
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = (t) => TIME.test(t || '');
/**
 * The soonest Upcoming appointment of any category: dated today or later,
 * earliest date then earliest time; with none of those, the oldest undated
 * one ("date to set"). A past-dated one still marked Upcoming is stale — the
 * list flags it, Today doesn't lead with it. Null when there's nothing.
 */
export function nextAppointment(list, today) {
  const up = list.filter((v) => visitStatus(v) === 'Upcoming');
  const dated = up.filter((v) => isISO(v.date) && v.date >= today).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ta = isTime(a.time) ? a.time : '99:99', tb = isTime(b.time) ? b.time : '99:99';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
  if (dated.length) return dated[0];
  return up.filter((v) => !isISO(v.date)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0] || null;
}

// ---------- the calendar file ----------
/**
 * When an appointment ends, as { date, time }: the typed end time when it's
 * later than the start on the same day, otherwise one hour after the start —
 * which can roll into the next day (23:59 → 00:59). Plain clock arithmetic
 * on the Phoenix wall time; no Date object, so the phone's zone and DST never
 * touch it.
 */
export function endOf(date, time, endTime) {
  if (!isISO(date) || !isTime(time)) return null;
  if (isTime(endTime) && endTime > time) return { date, time: endTime };
  const [h, m] = time.split(':').map(Number);
  const mins = h * 60 + m + 60;
  const next = mins >= 1440;
  const hh = Math.floor((mins % 1440) / 60), mm = mins % 60;
  return { date: next ? addDays(date, 1) : date, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` };
}
/** The instant (epoch ms) of a Phoenix wall-clock date + time. Phoenix is UTC−7 all year — no DST, ever. */
export const phoenixInstant = (date, time) => Date.parse(`${date}T${time}:00-07:00`);

const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stampUTC = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const local = (date, time) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const octets = (s) => (enc ? enc.encode(s).length : Buffer.byteLength(s, 'utf8'));
/** RFC 5545 §3.1: lines longer than 75 octets fold onto a continuation line that starts with one space. */
export function fold(line) {
  const out = [];
  let cur = '', budget = 75;
  for (const ch of line) {
    const n = octets(ch);
    if (octets(cur) + n > budget) { out.push(cur); cur = ' '; budget = 75; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

/** The file name a calendar app sees: the title, safe for a file system, plus the date. */
export function icsFileName(v) {
  const t = appointmentTitle(v).replace(/[^\w\s-]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'appointment';
  return `${t}${isISO(v?.date) ? `-${v.date}` : ''}.ics`;
}

/**
 * One VEVENT in a VCALENDAR, times in America/Phoenix with the TZID set and
 * the zone defined inline (one STANDARD rule, −0700 forever). An appointment
 * without a time is an all-day event. Two alarms: a day before, an hour
 * before. `now` stamps DTSTAMP; pass one for a reproducible file.
 */
export function icsFor(v, { now = Date.now() } = {}) {
  if (!isISO(v?.date)) return null;
  const allDay = !isTime(v.time);
  const end = allDay ? null : endOf(v.date, v.time, v.endTime);
  const g = gestLabel(v.gest);
  const notes = [
    categoryOf(v),
    g ? `${g} pregnant` : '',
    v.provider ? `Provider: ${v.provider}` : '',
    v.seenBy ? `Seen by: ${v.seenBy}` : '',
    v.attendees ? `Who's going: ${v.attendees}` : '',
    v.summary ? `\n${v.summary}` : '',
    v.nextSteps ? `\nNext steps: ${v.nextSteps}` : '',
  ].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Baby Hightower//Appointments//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    `TZID:${TZ}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0700',
    'TZOFFSETTO:-0700',
    'TZNAME:MST',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${esc(v.key || v.id || 'appointment')}@baby-hightower`,
    `DTSTAMP:${stampUTC(now)}`,
    allDay ? `DTSTART;VALUE=DATE:${v.date.replace(/-/g, '')}` : `DTSTART;TZID=${TZ}:${local(v.date, v.time)}`,
    allDay ? `DTEND;VALUE=DATE:${addDays(v.date, 1).replace(/-/g, '')}` : `DTEND;TZID=${TZ}:${local(end.date, end.time)}`,
    `SUMMARY:${esc(appointmentTitle(v))}`,
    v.location ? `LOCATION:${esc(v.location)}` : null,
    `DESCRIPTION:${esc(notes)}`,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:Tomorrow: ${esc(appointmentTitle(v))}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:In an hour: ${esc(appointmentTitle(v))}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter((l) => l !== null);
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** The one-line date for a card or the Today card: 'THU, OCT 22 · 9:00 AM – 10:00 AM · 7w 4d'. */
export function whenLine(v) {
  if (!isISO(v?.date)) return 'DATE TO SET';
  const parts = [formatDate(v.date).toUpperCase()];
  if (isTime(v.time)) parts.push(isTime(v.endTime) && v.endTime > v.time ? `${formatTime(v.time)} – ${formatTime(v.endTime)}` : formatTime(v.time));
  const g = gestLabel(v.gest);
  if (g) parts.push(g);
  return parts.join(' · ');
}
