// Run: npm test  (node --test)
// Photo gallery (1.14.0): the date in a file's name, the order, the resize and size limit,
// the week stamp, deleting for good, and the release wiring. Every picture here is a made-up string.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { store } from '../js/store.js';
import { setDue } from '../js/dates.js';
import { MAX_EDGE, MAX_CHARS, QUALITIES, dateFromName, sortPhotos, fitWithin, encodeUnder, photoPatch, settleDelete, photoDate, photoWeek, photoAlt } from '../js/gallery.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const realWrite = store.write;
const fresh = () => {
  store.docs = new Map(); store.identity = { user: 'Staci', code: 'test' }; store.remote = null; setDue(null);
  store.write = async function (coll, key, patch) {   // the real write minus IndexedDB
    const id = `${coll}/${key}`;
    const doc = { ...(this.docs.get(id) || { id, coll, key, createdAt: Date.now(), createdBy: this.user }), ...patch, updatedAt: Date.now(), updatedBy: this.user };
    this.docs.set(id, doc);
    return doc;
  };
};
afterEach(() => { store.write = realWrite; setDue(null); });
const pic = { image: 'data:image/jpeg;base64,AAAA', width: 1600, height: 1200 };

// ---------- date from the file's name ----------
test('a leading YYYY-MM-DD fills the date; anything else is blank, never today', () => {
  assert.equal(dateFromName('2026-12-10_1.jpg'), '2026-12-10');
  assert.equal(dateFromName('2026-12-10.jpeg'), '2026-12-10');
  assert.equal(dateFromName('2026-12-10 scan.png'), '2026-12-10');
  for (const n of ['undated_1.jpg', 'IMG_4160.JPG', 'scan 2026-12-10.jpg', '2026-13-40_1.jpg', '2026-02-30.jpg', '2026-12-101.jpg', '20261210.jpg', '', undefined]) assert.equal(dateFromName(n), null, String(n));
});

// ---------- order ----------
test('newest date first, undated last, latest added first within a date', () => {
  const p = (key, date, createdAt) => ({ key, date, createdAt });
  const list = [p('none-old', null, 1), p('oct', '2026-10-01', 9), p('dec-a', '2026-12-10', 2), p('none-new', '', 8), p('dec-b', '2026-12-10', 3), p('nov', '2026-11-05', 1)];
  assert.deepEqual(sortPhotos(list).map((x) => x.key), ['dec-b', 'dec-a', 'nov', 'oct', 'none-new', 'none-old']);
  assert.equal(list[0].key, 'none-old', 'the input is left alone');
});

// ---------- resize ----------
test('the long edge comes down to 1600, the shape is kept, and nothing is enlarged', () => {
  assert.equal(MAX_EDGE, 1600);
  assert.deepEqual(fitWithin(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3000, 4000), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(1280, 876), { width: 1280, height: 876 });
  assert.deepEqual(fitWithin(1600, 1), { width: 1600, height: 1 });
  assert.deepEqual(fitWithin(8000, 1), { width: 1600, height: 1 });
});

test('size limit: quality steps down first, then the size, until it is under 700,000 characters', () => {
  assert.equal(MAX_CHARS, 700_000);
  const tried = [];
  const fake = (bytesPerPixel) => (w, h, q) => { tried.push([w, q]); return 'x'.repeat(Math.round(w * h * q * bytesPerPixel)); };
  let out = encodeUnder(4000, 3000, fake(0.3));
  assert.deepEqual([out.width, out.height, tried.length, tried[0]], [1600, 1200, 1, [1600, 0.82]], 'a small one keeps full size and quality');
  tried.length = 0;
  out = encodeUnder(4000, 3000, fake(0.6));
  assert.deepEqual([out.width, tried.map((t) => t[1])], [1600, [0.82, 0.74, 0.66, 0.58]], 'quality goes first');
  tried.length = 0;
  out = encodeUnder(4000, 3000, fake(2));
  assert.ok(out.width < 1600 && Math.abs(out.width / out.height - 4 / 3) < 0.01, 'then the size, same shape');
  assert.deepEqual(tried.slice(0, 5).map((t) => t[0]), QUALITIES.map(() => 1600), 'every quality is tried before shrinking');
  assert.ok(out.image.length < MAX_CHARS);
  assert.equal(encodeUnder(10, 10, () => 'x'.repeat(MAX_CHARS)), null, 'exactly the limit is still too big, and it gives up rather than looping');
});

// ---------- saving ----------
test('a new photo carries its size, its date and the week; with no date it has neither', async () => {
  fresh();
  const a = store.photo(await store.addPhoto({ ...pic, date: '2026-12-10' }));
  assert.deepEqual([a.coll, a.width, a.height, a.caption, a.date, a.gest.weeks, a.gest.day, a.createdBy], ['photos', 1600, 1200, '', '2026-12-10', 18, 3, 'Staci']);
  const b = store.photo(await store.addPhoto(pic));
  assert.deepEqual([b.date, b.gest], [null, null]);
  assert.deepEqual([photoDate(b), photoWeek(b)], ['', '']);
  assert.deepEqual(store.photos().map((p) => p.key), [a.key, b.key]);
});

test('the week is stamped again only when the date changes', async () => {
  fresh();
  const key = await store.addPhoto({ ...pic, date: '2026-12-10' });
  setDue('2027-05-18');   // the due date moves a week later
  await store.savePhoto(key, { caption: ' Hello ' });
  await store.savePhoto(key, { date: '2026-12-10' });
  assert.deepEqual([store.photo(key).caption, store.photo(key).gest], ['Hello', { weeks: 18, day: 3, due: '2027-05-11' }]);
  await store.savePhoto(key, { date: '2026-12-11' });
  assert.deepEqual(store.photo(key).gest, { weeks: 17, day: 4, due: '2027-05-18' });
  await store.savePhoto(key, { date: '' });
  assert.deepEqual([store.photo(key).date, store.photo(key).gest], [null, null]);
  assert.deepEqual(photoPatch({ date: null }, { date: 'not a date' }), {});
});

test('a photo that never reached storage is not shown', async () => {
  fresh();
  store.write = async function (coll, key) { this.docs.set(`${coll}/${key}`, { id: `${coll}/${key}`, coll, key, ...pic }); throw new Error('QuotaExceededError'); };
  await assert.rejects(store.addPhoto(pic));
  assert.equal(store.photos().length, 0);
});

test('labels: every picture has alt text; a date before the pregnancy shows no week', () => {
  assert.equal(photoAlt({ caption: 'Waving' }), 'Waving');
  assert.equal(photoAlt({ date: '2026-12-10' }), 'Photo from Thu, Dec 10, 2026');
  assert.equal(photoAlt({}), 'Photo with no date yet');
  assert.equal(photoWeek({ gest: { weeks: 18, day: 3 } }), '18w 3d');
  assert.equal(photoWeek({ gest: { weeks: -5, day: 2 } }), '');
});

// ---------- deleting ----------
test('delete clears the picture itself, not just its place in the grid', async () => {
  fresh();
  const key = await store.addPhoto(pic);
  await store.removePhoto(key);
  const d = store.get('photos', key);
  assert.deepEqual([d.deleted, d.image], [true, null]);
  assert.deepEqual([store.photo(key), store.photos().length], [null, 0]);
  assert.equal(await store.savePhoto(key, { caption: 'late' }), null, 'a caption still being typed can\'t touch it');
  assert.ok(!store.exportJSON.call({ user: 'Q', seed: { source: '' }, docs: store.docs }).includes(pic.image));
});

test('a delete wins over an edit made offline on the other phone, in either order', async () => {
  const live = { id: 'photos/p-1', coll: 'photos', key: 'p-1', ...pic, updatedAt: 100 };
  const dead = { ...live, deleted: true, image: null, updatedAt: 200 };
  const late = { ...live, caption: 'typed offline', updatedAt: 300 };
  // this phone has the newer edit; the delete arrives, and the server's merge had put the picture back
  assert.deepEqual(settleDelete(late, dead), { doc: { ...dead, updatedAt: 300 }, push: false });
  assert.equal(settleDelete(late, { ...late, deleted: true }).push, true);
  // this phone deleted it; the other phone's newer edit arrives
  const s = settleDelete(dead, late);
  assert.deepEqual([s.doc.deleted, s.doc.image, s.doc.updatedAt, s.push], [true, null, 300, true]);
  // once settled there is nothing left to push, and other photos and collections keep "newer wins"
  assert.equal(settleDelete(s.doc, s.doc).push, false);
  assert.equal(settleDelete(live, late), null);
  assert.equal(settleDelete({ coll: 'notes', deleted: true }, { coll: 'notes' }), null);
  // and through the store: the picture is not brought back, and the server is told to drop it
  fresh();
  const sent = [];
  store.remote = (d) => sent.push(d);
  store.docs.set(dead.id, dead);
  assert.equal(await store.applyRemote(late), false);
  assert.deepEqual([store.get('photos', 'p-1').image, sent.map((d) => [d.deleted, d.image])], [null, [[true, null]]]);
  store.remote = null;
});

// ---------- release wiring ----------
test('photos sync, and both files work offline', () => {
  assert.match(read('js/sync.js'), /const COLLS = \[[^\]]*'photos'/);
  const assets = read('sw.js').match(/const ASSETS = \[([\s\S]*?)\];/)[1];
  for (const f of ['gallery.js', 'galleryview.js']) assert.ok(assets.includes(`'./js/${f}'`), f);
});

test('git holds nothing from the local photos folder, and ignores whatever lands there', () => {
  const git = (...args) => execFileSync('git', args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  assert.deepEqual(git('ls-files').split('\n').filter((f) => /^photos\//i.test(f)), []);
  assert.equal(git('check-ignore', 'photos/any.jpg', 'Photos/ready/any.jpg').trim().split('\n').length, 2);
});
