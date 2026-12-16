// The photo gallery (1.14.0):
//   #gallery           the grid — newest first, undated last — and "Add photos"
//   #gallery/p/<key>   one photo: the whole picture, caption, date, week, who added it
// plus the Photos card on Today. Not a tab: routed like settings (app.js).
//
// Every store change calls update(), and these pictures are big, so nothing here is rebuilt
// unless its own photo changed: grid tiles are kept by key, the photo page is patched in place,
// and Today gets the same card element back.
// Caption and date save exactly like an appointment's fields (visitsview.js).
import { store } from './store.js';
import { esc, stamp } from './ui.js';
import { visits } from './visitsview.js';
import { dateFromName, encodeUnder, photoDate, photoWeek, photoAlt } from './gallery.js';

// ---------- pictures ----------
// The stored data URL as a short blob: address, made once per picture.
const urls = new Map();   // key → { image, url }
function srcOf(p) {
  const hit = urls.get(p.key);
  if (hit?.image === p.image) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const bytes = Uint8Array.from(atob(p.image.slice(p.image.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  urls.set(p.key, { image: p.image, url });
  return url;
}
const imgTag = (p, attrs = '') => `<img src="${srcOf(p)}" alt="${esc(photoAlt(p))}" width="${p.width}" height="${p.height}" ${attrs}>`;

/**
 * A picked file → { image, width, height }, small enough to sync. Throws if it can't be read.
 * The browser applies the photo's rotation when it draws, and the redraw leaves the file's
 * metadata — location included — behind. Keep it that way: never store the original file.
 */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const ctx = canvas.getContext('2d');
    let drawn = '';
    const out = encodeUnder(img.naturalWidth, img.naturalHeight, (w, h, q) => {
      if (drawn !== `${w}x${h}`) {
        canvas.width = w; canvas.height = h;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);   // JPEG has no transparency
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        drawn = `${w}x${h}`;
      }
      return canvas.toDataURL('image/jpeg', q);
    });
    if (!out?.image.startsWith('data:image/jpeg')) throw new Error('could not encode');
    return out;
  } finally {
    canvas.width = canvas.height = 0;   // iPhone frees canvas memory late otherwise
    URL.revokeObjectURL(url);
  }
}

// ---------- the Today card ----------
let card = { sig: null, el: null };
/** The card's element: the same one until the newest photo or the count changes. */
export function photosCard() {
  const all = store.photos(), p = all[0];
  const sig = p ? `${all.length}/${p.key}/${p.updatedAt}` : 'none';
  if (sig === card.sig) return card.el;
  const el = document.createElement('div');
  el.className = 'sec photos-sec';
  el.innerHTML = `<div class="sec-head"><h2 class="serif">Photos</h2></div>
    ${p ? `<button class="card photos-card" data-go="gallery">${imgTag(p)}<span class="photos-text">
        <span class="ev-date">${esc([photoDate(p), photoWeek(p)].filter(Boolean).join(' · ') || 'Newest photo')}</span>
        <span class="ev-title">${esc(p.caption || 'See the gallery')}</span>
        <small>${all.length} photo${all.length === 1 ? '' : 's'}</small></span></button>`
      : `<button class="linkrow" data-go="gallery"><span>Add your first photo<small>Sonograms, the nursery, anything — on both phones</small></span><span class="arrow">→</span></button>`}`;
  card = { sig, el };
  return el;
}

// ---------- the page ----------
export const gallery = {
  timers: new Map(),
  tiles: new Map(),   // key → { sig, el }
  adding: null,       // { n, total } while files are being processed
  added: 0, failed: [],
  gridY: 0,           // where the grid was scrolled when a photo was opened

  // typed fields: the appointment page's own debounce / flush
  instant: visits.instant, keyFor: visits.keyFor, queue: visits.queue, flush: visits.flush, flushAll: visits.flushAll,
  writeEl(el) { return store.savePhoto(el.dataset.doc.split('/')[1], { [el.dataset.f]: el.value }); },

  render(root, params) {
    root.innerHTML = '<section class="gallery"></section>';
    this.frame = root.firstElementChild;
    this.gridY = 0;
    const f = this.frame;
    f.addEventListener('change', (e) => {
      const el = e.target;
      if (el.matches('[data-add]')) { const files = [...el.files]; el.value = ''; this.add(files); }
      else if (el.matches('[data-doc][data-f]') && this.instant(el)) this.writeEl(el);
    });
    f.addEventListener('input', (e) => { const el = e.target.closest('[data-doc][data-f]'); if (el && !this.instant(el)) this.queue(el); });
    f.addEventListener('focusout', (e) => this.flush(e.target));
    f.addEventListener('click', (e) => { const t = e.target.closest('[data-delete]'); if (t) this.remove(t.dataset.delete); });
    if (!this.bound) {
      this.bound = true;
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flushAll(); });
      addEventListener('pagehide', () => this.flushAll());
    }
    this.show(params);
  },
  navigate(params) {
    this.flushAll();
    if (!this.photoKey) this.gridY = window.scrollY;
    this.show(params);
  },
  /** Where the router should leave the page: back where the grid was, or at the top of a photo. */
  scrollTop() { return this.photoKey ? 0 : this.gridY; },

  show(params) {
    this.photoKey = params[0] === 'p' ? params[1] || '' : '';
    this.shown = false;
    if (!this.photoKey) {
      this.frame.innerHTML = `<div class="page">
        <button class="back" data-go="today">← Today</button>
        <div class="sec-head"><h2 class="serif">Photos</h2><small data-count></small></div>
        <label class="btn primary big gal-add"><span data-add-label></span><input type="file" accept="image/*" multiple data-add aria-label="Add photos"></label>
        <div class="gal-status" role="status" data-status></div>
        <div class="empty" data-empty><b>No photos yet</b>Add the first one — it shows up on both phones and stays there offline.</div>
        <div class="gal-grid" data-grid></div>
      </div>`;
      this.paintStatus();
    }
    this.update();
  },
  update() { return this.photoKey ? this.photoPage() : this.grid(); },

  // ---- the grid ----
  grid() {
    const all = store.photos();
    const $ = (s) => this.frame.querySelector(s);
    $('[data-count]').textContent = all.length ? `${all.length} photo${all.length === 1 ? '' : 's'}` : '';
    $('[data-empty]').hidden = all.length > 0;
    const keys = new Set(all.map((p) => p.key));
    for (const k of this.tiles.keys()) if (!keys.has(k)) this.tiles.delete(k);
    for (const [k, u] of urls) if (!keys.has(k)) { URL.revokeObjectURL(u.url); urls.delete(k); }
    const els = all.map((p) => {
      const hit = this.tiles.get(p.key);
      if (hit?.sig === p.updatedAt) return hit.el;
      const el = this.tile(p);
      this.tiles.set(p.key, { sig: p.updatedAt, el });
      return el;
    });
    const host = $('[data-grid]');
    if (els.length !== host.children.length || els.some((el, i) => el !== host.children[i])) host.replaceChildren(...els);
  },
  tile(p) {
    const el = document.createElement('button');
    el.className = 'gal-tile';
    el.dataset.go = `gallery/p/${p.key}`;
    el.innerHTML = `${imgTag(p, 'loading="lazy" decoding="async"')}
      <span class="ev-date">${esc(photoDate(p) || 'Add date')}</span>
      <small>${esc(photoWeek(p))}</small>`;
    return el;
  },

  // ---- adding ----
  async add(files) {
    if (this.adding || !files.length) return;
    this.added = 0; this.failed = [];
    for (const [i, file] of files.entries()) {
      this.adding = { n: i + 1, total: files.length };
      this.paintStatus();
      await new Promise((r) => { setTimeout(r); });   // let the count paint before the heavy part
      let pic;
      try { pic = await shrink(file); } catch { this.failed.push(`${file.name} couldn't be read, so it was skipped.`); continue; }
      try { await store.addPhoto({ ...pic, date: dateFromName(file.name) }); this.added += 1; }
      catch { this.failed.push(`${file.name} couldn't be saved on this phone — its storage may be full.`); }
    }
    this.adding = null;
    this.paintStatus();
  },
  paintStatus() {
    const host = this.frame?.querySelector('[data-status]');
    if (!host) return;   // on a photo's page, or another tab: the next visit to the grid paints it
    const a = this.adding;
    this.frame.querySelector('[data-add]').disabled = !!a;
    this.frame.querySelector('.gal-add').classList.toggle('busy', !!a);
    this.frame.querySelector('[data-add-label]').textContent = a ? 'Adding…' : '+ Add photos';
    const lines = a ? [`Adding ${a.n} of ${a.total}`] : this.added ? [`Added ${this.added} photo${this.added === 1 ? '' : 's'}.`] : [];
    host.innerHTML = [...lines.map((t) => `<p>${esc(t)}</p>`), ...this.failed.map((t) => `<p class="bad">${esc(t)}</p>`)].join('');
  },

  // ---- one photo ----
  photoPage() {
    const key = this.photoKey, p = store.photo(key);
    if (!p) {
      this.shown = false;
      this.frame.innerHTML = `<div class="page"><button class="back" data-go="gallery">← Photos</button><div class="empty"><b>Not in the gallery</b>That photo was removed.</div></div>`;
      return;
    }
    const $ = (s) => this.frame.querySelector(s);
    if (!this.shown) {
      this.shown = true;
      const doc = `photos/${esc(key)}`;
      this.frame.innerHTML = `<div class="page">
        <button class="back" data-go="gallery">← Photos</button>
        <div class="gal-photo">${imgTag(p)}</div>
        <div class="gal-nav"><button class="btn" data-prev>← Previous</button><small data-pos></small><button class="btn" data-next>Next →</button></div>
        <h2 class="title" data-when></h2>
        <small class="date-meta" data-week></small>
        <label class="field"><span>Caption <em>(optional)</em></span><input type="text" data-hold data-doc="${doc}" data-f="caption" placeholder="What's in this one?" maxlength="500" autocomplete="off" enterkeyhint="done"></label>
        <label class="field"><span data-date-label></span><input type="date" data-hold data-doc="${doc}" data-f="date"></label>
        <small class="date-meta" data-by></small>
        <div class="stack gal-delete"><button class="btn danger ghost" data-delete="${esc(key)}">Delete photo</button></div>
      </div>`;
    }
    const all = store.photos(), i = all.findIndex((x) => x.key === key), week = photoWeek(p);
    const nav = (el, to) => { el.disabled = !to; if (to) el.dataset.go = `gallery/p/${to.key}`; else delete el.dataset.go; };
    nav($('[data-prev]'), all[i - 1]);
    nav($('[data-next]'), all[i + 1]);
    $('[data-pos]').textContent = `${i + 1} of ${all.length}`;
    $('[data-when]').textContent = photoDate(p) || 'No date yet';
    $('[data-week]').textContent = week ? `${week} on this date` : p.date ? '' : 'Add a date to see the week';
    $('[data-date-label]').textContent = p.date ? 'Date' : 'Add date';
    $('[data-by]').innerHTML = `Added by ${stamp(p.createdBy, p.createdAt)}`;
    $('.gal-photo img').alt = photoAlt(p);
    for (const el of this.frame.querySelectorAll('[data-doc]')) {
      const v = p[el.dataset.f] || '';
      // never under a thumb, and never over typing that hasn't been saved yet
      if (el !== document.activeElement && !this.timers.has(this.keyFor(el)) && el.value !== v) el.value = v;
    }
  },
  remove(key) {
    if (!confirm('Delete this photo? It goes from both phones and can\'t be brought back.')) return;
    for (const [k, t] of this.timers) if (k.startsWith(`photos/${key}#`)) { clearTimeout(t.t); this.timers.delete(k); }
    store.removePhoto(key).then(() => { location.hash = '#gallery'; });
  },
};
