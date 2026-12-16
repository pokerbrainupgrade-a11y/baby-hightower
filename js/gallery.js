// Pure logic for the photo gallery (1.14.0). No DOM, no store — node-testable
// (tests/gallery.test.js). The view and the canvas work are in galleryview.js.
//
// A photo is one `photos/<key>` doc: image (a JPEG data URL), width, height,
// caption, date, gest (the week stamped from that date). Photos live only in
// the synced store — this repo is public and never holds one.
import { isISO, formatDate } from './dates.js';
import { gestFor, gestLabel } from './visits.js';

/** Long edge, in pixels, after the resize on the phone. */
export const MAX_EDGE = 1600;
/** Firestore refuses a doc over 1 MiB; the data URL is kept well under that. */
export const MAX_CHARS = 700_000;
/** Tried in order at each size before the picture is made smaller. */
export const QUALITIES = [0.82, 0.74, 0.66, 0.58, 0.5];
const SHRINK = 0.85, MIN_EDGE = 200;

/** A leading YYYY-MM-DD in a file's name, if it's a real date; otherwise null (never today). */
export function dateFromName(name) {
  const m = /^(\d{4}-\d{2}-\d{2})(?!\d)/.exec(String(name || ''));
  return m && isISO(m[1]) ? m[1] : null;
}

/** Newest date first, undated last; on the same date (or with none) the latest added comes first. */
export function sortPhotos(list) {
  return [...list].sort((a, b) => {
    const da = a.date || '', db = b.date || '';
    if (da !== db) return da < db ? 1 : -1;   // '' sorts below every date, so undated lands last
    return (b.createdAt || 0) - (a.createdAt || 0) || (a.key < b.key ? -1 : 1);
  });
}

/** Scale w × h so the long edge is at most `max`. Never upscales. */
export function fitWithin(w, h, max = MAX_EDGE) {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * The first encoding under the limit: quality steps down, then the size, and round again.
 * `encode(width, height, quality)` returns a data URL. Null if nothing fits.
 */
export function encodeUnder(w, h, encode, limit = MAX_CHARS) {
  for (let edge = Math.min(MAX_EDGE, Math.max(w, h)); ; edge = Math.round(edge * SHRINK)) {
    const { width, height } = fitWithin(w, h, edge);
    for (const q of QUALITIES) {
      const image = encode(width, height, q);
      if (image.length < limit) return { image, width, height };
    }
    if (edge <= MIN_EDGE) return null;
  }
}

/** Cleaned caption / date fields. The week is stamped again only when the date really changes. */
export function photoPatch(prev, patch) {
  const clean = {};
  if ('caption' in patch) clean.caption = String(patch.caption || '').trim();
  if ('date' in patch) {
    const date = isISO(patch.date) ? patch.date : null;
    if (date !== (prev?.date ?? null)) { clean.date = date; clean.gest = gestFor(date); }
  }
  return clean;
}

/** What a delete writes: the picture itself goes, not just its place in the grid. */
export const DELETED = { deleted: true, image: null };

/**
 * For photos a delete always wins, whichever write was newer. Without this, a caption typed on the
 * other phone while it was offline would put the picture back on the server.
 * Null when neither side is a deleted photo; otherwise the doc to keep here, and whether the
 * server's copy still needs clearing.
 */
export function settleDelete(local, remote) {
  if (remote.coll !== 'photos' || !(remote.deleted || local?.deleted)) return null;
  const updatedAt = Math.max(local?.updatedAt || 0, remote.updatedAt || 0);
  return { doc: { ...remote, ...DELETED, updatedAt }, push: !remote.deleted || !!remote.image };
}

// ---------- labels ----------
/** 'Thu, Dec 10, 2026', or '' without a date. */
export const photoDate = (p) => (isISO(p?.date) ? formatDate(p.date, { year: true }) : '');
/** '18w 3d', or '' without a date (or for a date before the pregnancy). */
export const photoWeek = (p) => (p?.gest?.weeks >= 0 ? gestLabel(p.gest) : '');
export const photoAlt = (p) => p?.caption || (photoDate(p) ? `Photo from ${photoDate(p)}` : 'Photo with no date yet');
