// bsketch-7f3a9c2e — © Sergio Santiago Bendaña Quesada. All rights reserved. See LICENSE.
// P30: the fixes from the Codex audit of 2026-12-07, one test (or more) each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../js/scene.js';
import * as D from '../js/drawings.js';
import * as S from '../js/store.js';
import { createHistory, MAX_STEPS, MAX_CHARS } from '../js/editor.js';
import { paintScene, toImageBlob, onImageReady, forgetPictures, pictureCache, PICTURE_CACHE_PIXELS, PICTURE_CEILING, decodable } from '../js/render.js';

// An object that counts how often it is read (a file with far more than can be kept must not be read past the limit).
function counted(counter, value) {
  return new Proxy(value, { get(t, k, r) { counter.n += 1; return Reflect.get(t, k, r); } });
}

test('imports cut Excalidraw points and library items before mapping them', () => {
  const late = { n: 0 };
  const points = Array.from({ length: E.MAX_POINTS + 2000 }, (_, i) => (i < E.MAX_POINTS ? [i, 0] : counted(late, [i, 0])));
  const scene = E.fromExcalidraw({ type: 'excalidraw', elements: [{ id: 'f', type: 'freedraw', x: 0, y: 0, width: 1, height: 1, points }] });
  assert.equal(scene.elements[0].points.length, E.MAX_POINTS);
  assert.equal(late.n, 0, 'points past the limit are never read');

  const item = { name: 'x', elements: [{ id: 'r', type: 'rectangle', x: 0, y: 0, w: 10, h: 10 }] };
  for (const type of ['bsketchlib', 'excalidrawlib']) {
    const extra = { n: 0 };
    const list = Array.from({ length: E.MAX_LIBRARY_ITEMS + 50 }, (_, i) => (i < E.MAX_LIBRARY_ITEMS ? item : counted(extra, { ...item })));
    const data = type === 'bsketchlib' ? { type, version: 1, items: list } : { type, version: 2, libraryItems: list.map((it) => (it === item ? { name: 'x', elements: [{ id: 'r', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 }] } : it)) };
    assert.equal(E.parseLibrary(data).length, E.MAX_LIBRARY_ITEMS, type);
    assert.equal(extra.n, 0, `${type}: items past the limit are never read`);
  }
  const old = { n: 0 };
  const lib = Array.from({ length: E.MAX_LIBRARY_ITEMS + 10 }, (_, i) => (i < E.MAX_LIBRARY_ITEMS ? [{ id: 'r', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 }] : counted(old, [])));
  assert.equal(E.parseLibrary({ type: 'excalidrawlib', version: 1, library: lib }).length, E.MAX_LIBRARY_ITEMS);
  assert.equal(old.n, 0, 'version 1 libraries too');
});

test('duplicate element ids in a file: the first keeps its id, later ones get new ones; valid files are untouched', () => {
  const file = {
    type: 'sketch', version: 1, background: '#ffffff',
    elements: [
      { id: 'a', type: 'rectangle', x: 0, y: 0, w: 100, h: 50, seed: 1 },
      { id: 'a', type: 'ellipse', x: 300, y: 0, w: 100, h: 50, seed: 2 },
      { id: 'b', type: 'arrow', x: 100, y: 25, w: 200, h: 0, seed: 3, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], startId: 'a' },
      { id: 'a', type: 'text', x: 0, y: 0, w: 10, h: 10, seed: 4, text: 'x' },
    ],
  };
  const s = E.parseScene(JSON.stringify(file));
  const ids = s.elements.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, `unique: ${ids}`);
  assert.equal(s.elements[0].id, 'a', 'the first keeps its id');
  assert.equal(s.elements[0].type, 'rectangle');
  assert.deepEqual(s.elements.map((e) => e.type), ['rectangle', 'ellipse', 'arrow', 'text'], 'nothing is dropped');
  assert.equal(s.elements[2].startId, 'a', 'a reference goes to the first');
  // Excalidraw files too.
  const x = E.parseScene(JSON.stringify({ type: 'excalidraw', elements: [
    { id: 'q', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 },
    { id: 'q', type: 'diamond', x: 50, y: 0, width: 10, height: 10 },
  ] }));
  assert.equal(new Set(x.elements.map((e) => e.id)).size, 2);
  // A valid file opens with the same ids, in the same objects' order.
  const valid = { ...file, elements: file.elements.map((e, i) => ({ ...e, id: `id${i}`, ...(e.startId ? { startId: 'id0' } : {}) })) };
  assert.deepEqual(E.parseScene(JSON.stringify(valid)).elements.map((e) => e.id), ['id0', 'id1', 'id2', 'id3']);
});

test('the format\'s limits: overLimits names the one passed, and serializeScene refuses an over-limit scene', () => {
  const rect = (i) => ({ ...E.createElement('rectangle', i, 0), w: 10, h: 10 });
  const at = (n) => ({ ...E.emptyScene(), elements: Array.from({ length: n }, (_, i) => rect(i)) });
  assert.equal(E.overLimits(at(E.MAX_ELEMENTS)), null, 'exactly at the limit fits');
  assert.equal(E.overLimits(at(E.MAX_ELEMENTS + 1)), 'elements');
  assert.throws(() => E.serializeScene(at(E.MAX_ELEMENTS + 1)), (err) => err.message === 'over_limits' && err.limit === 'elements');
  // What fits is written and opens again whole.
  assert.equal(E.parseScene(E.serializeScene(at(E.MAX_ELEMENTS))).elements.length, E.MAX_ELEMENTS);

  const stroke = (n) => ({ ...E.createElement('draw', 0, 0), points: Array.from({ length: n }, (_, i) => ({ x: i, y: 0 })) });
  assert.equal(E.overLimits({ ...E.emptyScene(), elements: [stroke(E.MAX_POINTS)] }), null);
  assert.equal(E.overLimits({ ...E.emptyScene(), elements: [stroke(E.MAX_POINTS + 1)] }), 'points');
  const text = (n) => ({ ...E.createElement('text', 0, 0), text: 'x'.repeat(n) });
  assert.equal(E.overLimits({ ...E.emptyScene(), elements: [text(E.MAX_TEXT)] }), null);
  assert.equal(E.overLimits({ ...E.emptyScene(), elements: [text(E.MAX_TEXT + 1)] }), 'text');

  // Pictures: how many and how big, counting only those the elements use.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pics = (n) => {
    const files = {};
    const elements = [];
    for (let i = 0; i < n; i++) {
      files[`f${i}`] = png;
      elements.push({ ...E.createElement('image', i, 0), w: 1, h: 1, fileId: `f${i}` });
    }
    return { ...E.emptyScene(), elements, files };
  };
  assert.equal(E.overLimits(pics(E.MAX_FILES)), null);
  assert.equal(E.overLimits(pics(E.MAX_FILES + 1)), 'pictures');
  const big = `data:image/png;base64,${'A'.repeat(E.MAX_IMAGE_CHARS - 40)}`;
  const heavy = (n) => ({ ...E.emptyScene(), elements: Array.from({ length: n }, (_, i) => ({ ...E.createElement('image', i, 0), w: 1, h: 1, fileId: `b${i}` })), files: Object.fromEntries(Array.from({ length: n }, (_, i) => [`b${i}`, `${big.slice(0, -1 - i)}A`])) });
  assert.equal(E.overLimits(heavy(5)), null);
  assert.equal(E.overLimits(heavy(7)), 'pictures', 'more than 60 MB of pictures');

  // Libraries: items and pictures, as parseLibrary keeps them.
  const item = (fileId, data) => ({ id: fileId, name: '', elements: [{ ...E.createElement('image', 0, 0), w: 1, h: 1, fileId }], files: { [fileId]: data } });
  assert.equal(E.libraryOverLimits(Array.from({ length: E.MAX_LIBRARY_ITEMS }, (_, i) => item(`i${i}`, png))), null);
  assert.equal(E.libraryOverLimits(Array.from({ length: E.MAX_LIBRARY_ITEMS + 1 }, (_, i) => item(`i${i}`, png))), 'items');
  const heavyLib = Array.from({ length: 7 }, (_, i) => item(`h${i}`, big));
  assert.equal(E.libraryOverLimits(heavyLib), 'pictures');
  assert.equal(E.parseLibrary(E.serializeLibrary(heavyLib)).length, 6, 'parseLibrary would drop the seventh: what libraryOverLimits prevents');
});

// A localStorage stand-in; `failing` makes every write throw (a full storage).
function fakeStorage() {
  const m = new Map();
  const st = {
    failing: false,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (st.failing) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
  return st;
}

test('saving: a store writes only over what this tab read (or nothing), never over another tab\'s change', async () => {
  for (const store of [S.memoryStore(), S.webStore(fakeStorage())]) {
    assert.equal(await store.swap('d1', null, 'one'), true, `${store.kind}: a new drawing`);
    assert.equal(await store.swap('d1', 'one', 'two'), true, 'over what this tab wrote');
    assert.equal(await store.swap('d1', 'one', 'mine'), false, 'another tab wrote "two" meanwhile');
    assert.equal(await store.get('d1'), 'two', 'and it is still there');
    await store.remove('d1');
    assert.equal(await store.swap('d1', 'two', 'back'), true, 'deleted by another tab: written again, nothing to lose');
  }
});

test('saving: the same change made in two tabs is a save, not a conflict', async () => {
  for (const store of [S.memoryStore(), S.webStore(fakeStorage())]) {
    await store.swap('d1', null, 'base');
    assert.equal(await store.swap('d1', 'base', 'same'), true, `${store.kind}: one tab saves`);
    assert.equal(await store.swap('d1', 'base', 'same'), true, 'the other tab made the same change: nothing to keep apart');
    assert.equal(await store.get('d1'), 'same');
    assert.equal(await store.swap('d1', 'base', 'other'), false, 'a different change is still a conflict');
  }
});

test('saving: in localStorage, the read-compare-write holds a Web Lock per drawing (and works without one)', async (t) => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => Object.defineProperty(globalThis, 'navigator', real));
  const names = [];
  let release;
  const held = new Promise((r) => { release = r; });
  const locks = { request: async (name, fn) => { names.push(name); await held; return fn(); } };
  Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true, writable: true });
  const storage = fakeStorage();
  const store = S.webStore(storage);
  const saving = store.swap('d1', null, 'mine');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(names, ['bsketch-scene-d1'], 'the lock is per drawing');
  assert.equal(storage.getItem(S.itemKey('d1')), null, 'nothing is read or written before the lock is held');
  release();
  assert.equal(await saving, true);
  assert.equal(storage.getItem(S.itemKey('d1')), 'mine');

  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
  assert.equal(await store.swap('d1', 'mine', 'again'), true, 'without navigator.locks, as before');
  assert.equal(storage.getItem(S.itemKey('d1')), 'again');
});

test('merging: two valid versions whose union passes a limit give mine alone and a conflict, never an over-limit scene', () => {
  const rect = (i) => ({ ...E.createElement('rectangle', i, 0), w: 10, h: 10 });
  const base = { ...E.emptyScene(), elements: Array.from({ length: E.MAX_ELEMENTS - 10 }, (_, i) => rect(i)) };
  const mine = { ...base, elements: [...base.elements, ...Array.from({ length: 10 }, (_, i) => rect(i))] };
  const theirs = { ...base, elements: [...base.elements, ...Array.from({ length: 10 }, (_, i) => rect(i))] };
  assert.equal(E.overLimits(mine), null);
  assert.equal(E.overLimits(theirs), null);
  const out = E.mergeScenes(base, mine, theirs);
  assert.equal(out.conflict, true, 'what theirs adds is kept apart by the caller, like any conflict');
  assert.equal(out.limit, 'elements');
  assert.equal(out.scene, mine);
  assert.doesNotThrow(() => E.serializeScene(out.scene), 'and the result can be saved');
  // Within the limits, nothing changes.
  const small = E.mergeScenes(base, mine, base);
  assert.equal(small.conflict, false);
  assert.equal(small.limit, undefined);
  assert.equal(small.scene.elements.length, E.MAX_ELEMENTS);
});

test('saving: a new or opened drawing changes the list in memory only once the list is stored', async () => {
  const storage = fakeStorage();
  const store = S.memoryStore();
  const idx = D.loadIndex(storage, 'Drawing 1');
  D.saveIndex(storage, idx);
  const before = structuredClone(idx);
  storage.failing = true;
  await assert.rejects(D.createDrawing(storage, store, idx, 'New'));
  assert.deepEqual(idx, before, 'the open drawing is still the one the editor shows');
  storage.failing = false;
  const id = await D.createDrawing(storage, store, idx, 'New');
  assert.equal(idx.active, id);
  storage.failing = true;
  assert.throws(() => D.openDrawing(storage, idx, before.active));
  assert.equal(idx.active, id, 'not switched when the list could not be written');
  storage.failing = false;
  assert.equal(D.openDrawing(storage, idx, before.active), true);
  assert.equal(idx.active, before.active);
});

test('undo history: bounded by size (pictures included, once each) as well as by count, the last step always kept', () => {
  assert.ok(MAX_STEPS === 200 && MAX_CHARS >= 32 * 1024 * 1024);
  const step = (text, files = {}) => ({ text, files });
  const h = createHistory({ maxSteps: 5, maxChars: 1000 });
  for (let i = 0; i < 8; i++) h.push(step(`${i}`.padEnd(100, '.')));
  assert.equal(h.steps, 5, 'by count');
  for (let i = 0; i < 20; i++) h.push(step(`b${i}`.padEnd(300, '.')));
  assert.ok(h.chars <= 1000, `by size: ${h.chars}`);
  assert.equal(h.pop().text.slice(0, 3), 'b19', 'the newest stays');
  // A single step bigger than the budget is still kept: the last change can always be undone.
  h.clear();
  h.push(step('x'.repeat(5000)));
  assert.equal(h.canUndo, true);
  // Redo steps count too: the farthest ones go when an undo step comes in over the budget.
  h.clear();
  h.push(step('a'.repeat(400)));
  h.pushRedo(step('r1'.padEnd(400, '.')));
  h.pushRedo(step('r2'.padEnd(400, '.')));
  assert.ok(h.chars <= 1000);
  assert.equal(h.popRedo().text.slice(0, 2), 'r2', 'the nearest redo stays');
  // The pictures a step holds count, each once however many steps hold it, until the last of them goes.
  const p = createHistory({ maxSteps: 50, maxChars: 10000 });
  const pic = 'p'.repeat(3000);
  p.push(step('one', { a: pic }));
  p.push(step('two', { a: pic }));
  assert.equal(p.chars, 6 + 3000, 'one picture, counted once');
  p.push(step('three', { b: 'q'.repeat(3000) }));
  p.push(step('four', { c: 'r'.repeat(3000) }));
  p.push(step('five', { d: 's'.repeat(3000) }));
  assert.ok(p.chars <= 10000, `${p.chars}`);
  assert.equal(p.steps, 3, 'the oldest steps went, and their picture with them');
  // A large drawing edited many times stays within the default budget.
  const big = createHistory();
  const text = 'x'.repeat(4 * 1024 * 1024);
  for (let i = 0; i < 40; i++) big.push(step(text + i));
  assert.ok(big.chars <= MAX_CHARS, `${big.chars}`);
  assert.ok(big.steps < 40);
});

// Picture headers built byte by byte (only the header matters: the size is read without decoding).
const url = (type, bytes) => `data:image/${type};base64,${Buffer.from(bytes).toString('base64')}`;
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n) => [n & 255, (n >>> 8) & 255];
const le24 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
const pngOf = (w, h) => url('png', [0x89, ...ascii('PNG\r\n'), 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0, 1, 2, 3, 4, ...Array(20).fill(0)]);
const jpegOf = (w, h) => url('jpeg', [0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc4, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const riff = (chunk, body) => url('webp', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(chunk), 0, 0, 0, 0, ...body]);

test('pictures: the size is read from the header (PNG, JPEG, GIF, WebP), and too big ones are refused before decoding', () => {
  assert.deepEqual(E.imageSize(pngOf(640, 480)), { w: 640, h: 480 });
  assert.deepEqual(E.imageSize(jpegOf(4000, 3000)), { w: 4000, h: 3000 }, 'a progressive JPEG, after a Huffman table');
  // A GIF whose one frame is bigger than its "screen": browsers grow the picture.
  const gif = url('gif', [...ascii('GIF89a'), ...le16(10), ...le16(10), 0, 0, 0, 0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, ...le16(5), ...le16(0), ...le16(30000), ...le16(20000), 0, 2, 1, 0, 0, 0x3b]);
  assert.deepEqual(E.imageSize(gif), { w: 30005, h: 20000 });
  assert.deepEqual(E.imageSize(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(1920), ...le16(1080)])), { w: 1920, h: 1080 });
  const w = 1000;
  const h = 700;
  const bits = (w - 1) | ((h - 1) << 14);
  assert.deepEqual(E.imageSize(riff('VP8L', [0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255])), { w, h });
  assert.deepEqual(E.imageSize(riff('VP8X', [0, 0, 0, 0, ...le24(9999), ...le24(4999)])), { w: 10000, h: 5000 });
  // The bytes decide, not the type the URL claims.
  assert.deepEqual(E.imageSize(pngOf(3, 2).replace('image/png', 'image/jpeg')), { w: 3, h: 2 });
  for (const bad of ['data:image/png;base64,AAAA', 'data:image/png;base64,', 'x', null, pngOf(0, 10), url('jpeg', [0xff, 0xd8, 0xff, 0xda, 0, 2])]) assert.equal(E.imageSize(bad), null, String(bad).slice(0, 40));
  assert.equal(E.imageFits(pngOf(8000, 6000)), true, 'a 48-megapixel photo');
  assert.equal(E.imageFits(pngOf(10000, 10000)), false, '100 megapixels');
  assert.equal(E.imageFits(pngOf(40000, 10)), false, 'too wide');
  assert.equal(E.imageFits('data:image/png;base64,AAAA'), false, 'unknown size');
});

test('pictures: a JPEG\'s markers are read as libjpeg reads them, so a fake size can\'t hide the real one', () => {
  const sof = (m, w, h) => [0xff, m, 0, 11, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 1, 1, 0x11, 0];
  const tail = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34, 0xff, 0xd9];
  // FF 00 is a stuffed byte, not a segment with a length: a reader that took it for one would land on the fake 1x1
  // SOF inside the comment; libjpeg skips it and the comment, and decodes the real 8000x8000.
  const evil = url('jpeg', [0xff, 0xd8, 0xff, 0x00, 0x00, 0x09, 0xff, 0xfe, 0x00, 0x12, ...ascii('pad'), ...sof(0xc0, 1, 1),
    0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xdb, 0, 4, 0, 0, ...sof(0xc1, 8000, 8000), ...tail]);
  assert.deepEqual(E.imageSize(evil), { w: 8000, h: 8000 });
  assert.equal(E.imageFits(evil), false, 'and 64 megapixels are refused');
  // Garbage and fill bytes between markers are skipped, as libjpeg does.
  assert.deepEqual(E.imageSize(url('jpeg', [0xff, 0xd8, 0x12, 0x34, 0xff, 0xff, ...sof(0xc0, 640, 480), ...tail])), { w: 640, h: 480 });
  // Markers libjpeg doesn't skip by a length fail closed: no size, never decoded.
  for (const [name, m] of [['SOS', 0xda], ['EOI', 0xd9], ['a second SOI', 0xd8], ['JPG', 0xc8], ['JPGn', 0xf0], ['reserved', 0x02]]) {
    const bytes = [0xff, 0xd8, 0xff, m, 0, 4, 0, 0, ...sof(0xc0, 640, 480), ...tail];
    assert.equal(E.imageSize(url('jpeg', bytes)), null, name);
    assert.equal(E.imageFits(url('jpeg', bytes)), false, name);
  }
  assert.equal(E.imageSize(url('jpeg', [0xff, 0xd8, 0xff, 0xfe, 0, 1, ...sof(0xc0, 640, 480), ...tail])), null, 'a length under 2');
  assert.equal(E.imageSize(url('jpeg', [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0])), null, 'a SOF cut short');
});

// A canvas context that paints nothing and counts the pictures drawn; a document that makes such canvases.
function fakeCtx(drawn = []) {
  const noop = () => {};
  const t = { measureText: () => ({ width: 10 }), drawImage: (img) => drawn.push(img.src) };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : noop) });
}
const fakeDoc = (drawn) => ({ createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx(drawn), toBlob: (cb) => cb('blob') }) });
const flush = () => new Promise((r) => setTimeout(r, 0));

test('pictures: decodes start only within a hard ceiling, one over 50 MP at a time, and an export decodes one at a time', async () => {
  // A stand-in for the browser's Image whose decodes finish when the test says (or on their own, `auto`).
  const started = [];
  const pending = [];
  let auto = false;
  let inFlight = 0;
  let most = 0;
  globalThis.Image = class {
    decode() {
      started.push(this.src);
      inFlight += 1;
      most = Math.max(most, inFlight);
      return new Promise((res) => {
        const end = () => { inFlight -= 1; res(); };
        if (auto) setTimeout(end, 1);
        else pending.push(end);
      });
    }
  };
  const finish = async () => { while (pending.length) pending.shift()(); await flush(); };
  let clock = 0;
  const realNow = performance.now;
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  const paint = (sc, drawn = []) => paintScene(fakeCtx(drawn), sc, { width: 1e6, height: 1e6 });
  try {
    // Ten 36-megapixel pictures painted at once: only those within the ceiling start (7 × 36 M ≤ 2 × 134 M).
    const many = Array.from({ length: 10 }, (_, i) => pngOf(6000, 6000 + i));
    paint(scene(many));
    assert.equal(started.length, 7, 'a burst stops at the ceiling');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING);
    await finish();
    paint(scene(many));
    assert.equal(started.length, 7, 'all painted just now: the rest wait (grey) while those stay');
    // Tried again on its own, half a second later.
    let told = 0;
    const off = onImageReady(() => { told += 1; });
    await new Promise((r) => setTimeout(r, 600));
    off();
    assert.ok(told >= 1, 'the painter is told to try again');
    // Once the first ones haven't been painted for a while, they go and the rest start.
    clock += 10000;
    paint(scene(many.slice(7)));
    assert.equal(started.length, 10);
    assert.ok(pictureCache().pixels <= PICTURE_CACHE_PIXELS, 'back within the budget');
    await finish();
    forgetPictures(scene(many).files);

    // Pictures over 50 megapixels already in a file still show, decoded one at a time; no size, never decoded.
    const big = [pngOf(8000, 8000), pngOf(8000, 8001)];
    const junk = 'data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const sc = scene([...big, junk]);
    paint(sc);
    assert.deepEqual(started.slice(10), [big[0]], 'one over 50 MP at a time');
    assert.equal(pictureCache().big, true);
    paint(sc);
    assert.equal(started.length, 11, 'not the second while the first decodes');
    await finish();
    paint(sc);
    assert.deepEqual(started.slice(10), big, 'then the second');
    await finish();
    const drawn = [];
    paint(sc, drawn);
    assert.deepEqual(drawn, big, 'both painted; the one without a size is a grey box');
    forgetPictures(sc.files);
    assert.deepEqual(pictureCache(), { count: 0, pixels: 0, big: false });

    // An export: one decode at a time, outside the cache, each let go once painted.
    auto = true;
    most = 0;
    const out = [];
    const all = scene([...many.slice(0, 5), big[0]]);
    assert.equal(await toImageBlob(fakeDoc(out), all), 'blob');
    assert.equal(most, 1, 'never two decodes at once');
    assert.equal(out.length, 6, 'every picture painted');
    assert.deepEqual(pictureCache(), { count: 0, pixels: 0, big: false }, 'nothing kept');
  } finally {
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true });
    delete globalThis.Image;
  }
});

test('a big-picture decode cannot push the cache over the ceiling when it is already near full', async () => {
  const started = [];
  const pend = []; // resolvers, so the decodes can be settled for cleanup
  let clock = 0;
  const realNow = performance.now;
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  globalThis.Image = class {
    decode() { started.push(this.src); return new Promise((res) => pend.push(res)); } // settled by the test
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  const files = {};
  try {
    // Seven recent 36-megapixel pictures fill the cache to 252 M pixels (just under the 268 M ceiling); then a 64
    // M-pixel picture (over 50 MP, the "big" path) would take the total to 316 M. It must be refused, not decoded.
    const normals = Array.from({ length: 7 }, (_, i) => pngOf(6000, 6000 + i));
    const bigPic = pngOf(8000, 8000); // 64 MP, !imageFits → the big path
    const sc = scene([...normals, bigPic]);
    Object.assign(files, sc.files);
    paintScene(fakeCtx(), sc, { width: 1e6, height: 1e6 });
    assert.equal(started.length, 7, 'the seven that fit start; the big one does not');
    assert.ok(!started.includes(bigPic), 'the big decode is refused while the cache is near the ceiling');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING, 'the cache never passes the ceiling');
    assert.equal(pictureCache().big, false, 'no big decode is held');
  } finally {
    for (const r of pend) r();
    await flush();
    forgetPictures(files);
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true });
    delete globalThis.Image;
  }
});

test('an aged, still-decoding big picture is not evicted, so later pictures can\'t push the total over the ceiling', async () => {
  const started = [];
  const pend = []; // the decodes' resolvers, so the test controls when they finish
  let clock = 0;
  const realNow = performance.now;
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  globalThis.Image = class {
    decode() { started.push(this.src); return new Promise((res) => pend.push(res)); } // settles only when told
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  const paint = (sc) => paintScene(fakeCtx(), sc, { width: 1e6, height: 1e6 });
  try {
    // A 256 MP picture (over 50 MP → the big path; within the 268 M ceiling) starts decoding and stays in flight.
    const big = pngOf(16000, 16000); // 256 MP
    paint(scene([big]));
    assert.deepEqual(started, [big], 'the big decode started');
    assert.ok(pictureCache().pixels >= 16000 * 16000, 'its pixels are reserved');
    assert.equal(pictureCache().big, true);
    // Time passes well beyond RECENT_MS while the decode has not resolved.
    clock += 10000;
    // Several smaller pictures are requested. The aged big decode must NOT be evicted (it is still decoding in
    // memory), so the budget is full and none of the smaller ones may start — the real in-flight total stays at
    // ~256 M, never ~508 M.
    const smalls = Array.from({ length: 3 }, (_, i) => pngOf(6000, 6000 + i)); // 36 MP each
    paint(scene([big, ...smalls]));
    assert.deepEqual(started, [big], 'the aged big decode is kept; no smaller decode starts on top of it');
    assert.ok(pictureCache().pixels >= 16000 * 16000, 'the big picture is still reserved, not dropped');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING, 'the reserved total never passes the ceiling');
    // Let the decode finish so bigDecode clears, then forget the pictures (leave the module clean for the next test).
    for (const r of pend) r();
    await flush();
    forgetPictures(scene([big, ...smalls]).files);
    assert.deepEqual(pictureCache(), { count: 0, pixels: 0, big: false }, 'cleaned up');
  } finally {
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true });
    delete globalThis.Image;
  }
});

test('forgetting a scene mid-decode keeps the in-flight reservation until the decode settles (teardown path)', async () => {
  const started = [];
  const pend = [];
  let clock = 0;
  const realNow = performance.now;
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  globalThis.Image = class {
    decode() { started.push(this.src); return new Promise((res) => pend.push(res)); }
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  const paint = (sc) => paintScene(fakeCtx(), sc, { width: 1e6, height: 1e6 });
  try {
    // A 256 MP big decode starts, then the editor is destroyed (forgetPictures) while it is still decoding.
    const big = pngOf(16000, 16000); // 256 MP
    const bigFiles = scene([big]).files;
    paint(scene([big]));
    assert.deepEqual(started, [big], 'the big decode started');
    forgetPictures(bigFiles); // teardown mid-decode: its reservation must NOT be released yet
    assert.ok(pictureCache().pixels >= 16000 * 16000, 'the in-flight reservation is kept after forgetPictures');
    clock += 10000;
    // More pictures are requested (e.g. a new editor mounts). None may start on top of the still-decoding big one.
    const smalls = Array.from({ length: 7 }, (_, i) => pngOf(6000, 6000 + i)); // 36 MP each
    paint(scene(smalls));
    assert.deepEqual(started, [big], 'no new decode starts over the forgotten-but-in-flight big one');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING, 'the real in-flight total never passes the ceiling');
    // The decode finishes: now the forgotten picture is released and removed.
    for (const r of pend) r();
    await flush();
    assert.equal(pictureCache().pixels, 0, 'released once the decode settled');
    assert.equal(pictureCache().big, false);
    forgetPictures(scene(smalls).files);
    assert.deepEqual(pictureCache(), { count: 0, pixels: 0, big: false }, 'cleaned up');
  } finally {
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true });
    delete globalThis.Image;
  }
});

test('an export decode and a forgotten cache decode share one ceiling (export waits, never overlaps past it)', async () => {
  const started = [];
  const resolvers = new Map(); // decode src → resolve(ok)
  globalThis.Image = class {
    decode() { started.push(this.src); return new Promise((res) => resolvers.set(this.src, res)); }
  };
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  const big = pngOf(16000, 16000); // 256 MP, over 50 MP → the big path
  const small = pngOf(6000, 6000); // 36 MP
  try {
    // A 256 MP cache decode starts, then its editor is destroyed (forgotten) while it is still decoding.
    paintScene(fakeCtx(), scene([big]), { width: 1e6, height: 1e6 });
    assert.deepEqual(started, [big], 'the cache decode started');
    forgetPictures(scene([big]).files);
    assert.ok(pictureCache().pixels >= 16000 * 16000, 'the in-flight decode is still reserved');
    // Export a 36 MP picture while the 256 MP decode is pending: 256 + 36 = 292 M > the 268 M ceiling, so the
    // export must wait rather than start a second decode on top of the first.
    const out = [];
    const exportDone = toImageBlob(fakeDoc(out), scene([small]), { padding: 0 });
    await flush();
    assert.ok(!started.includes(small), 'the export does not start a decode while the big one holds the budget');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING, 'the combined reserved total never passes the ceiling');
    // The big decode finishes: the budget frees, the export proceeds.
    resolvers.get(big)(true);
    await flush();
    assert.ok(started.includes(small), 'the export decodes once there is room');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING, 'still within the ceiling');
    resolvers.get(small)(true);
    assert.equal(await exportDone, 'blob');
    assert.equal(pictureCache().pixels, 0, 'the export released its reservation and the big one was disposed');
  } finally {
    for (const r of resolvers.values()) r(false);
    await flush();
    delete globalThis.Image;
  }
});

const exportScene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });

test('a queued export is not starved by a continuously repainted near-ceiling cache', async () => {
  globalThis.Image = class { decode() { return Promise.resolve(); } }; // decodes settle at once
  let clock = 0;
  const realNow = performance.now;
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  const cacheImgs = Array.from({ length: 6 }, (_, i) => pngOf(6000, 6700 + i)); // ~40 MP each → ~241 MP
  try {
    // Fill the cache near the ceiling with settled pictures, all painted "now" so trimPictures (which keeps the
    // recent ones) would never evict them — an animation repainting every frame keeps them recent forever.
    paintScene(fakeCtx(), exportScene(cacheImgs), { width: 1e6, height: 1e6 });
    await flush();
    assert.ok(pictureCache().pixels >= 6 * 6000 * 6700, 'cache near the ceiling, settled');
    paintScene(fakeCtx(), exportScene(cacheImgs), { width: 1e6, height: 1e6 }); // repaint: still all "recent"
    // The export must complete: it evicts settled entries regardless of recency to make room.
    const out = [];
    assert.equal(await toImageBlob(fakeDoc(out), exportScene([pngOf(6000, 6000)]), { padding: 0 }), 'blob', 'the export is not starved');
    assert.equal(out.length, 1, 'it painted its picture');
    assert.ok(pictureCache().pixels <= PICTURE_CEILING);
  } finally {
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true });
    delete globalThis.Image;
    forgetPictures(exportScene(cacheImgs).files);
  }
});

test('a paint exception during an export releases its reservation, and a later export still works', async () => {
  globalThis.Image = class { decode() { return Promise.resolve(); } };
  const throwingDoc = () => {
    const ctx = new Proxy({ measureText: () => ({ width: 10 }), drawImage: () => { throw new Error('paint boom'); } }, { get: (o, k) => (k in o ? o[k] : () => {}) });
    return { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, toBlob: (cb) => cb('blob') }) };
  };
  try {
    await assert.rejects(toImageBlob(throwingDoc(), exportScene([pngOf(6000, 6000)]), { padding: 0 }), /paint boom/);
    assert.equal(pictureCache().pixels, 0, 'the reservation is released even though painting threw');
    const out = [];
    assert.equal(await toImageBlob(fakeDoc(out), exportScene([pngOf(6000, 6000)]), { padding: 0 }), 'blob', 'a later export still works');
    assert.equal(out.length, 1);
    assert.equal(pictureCache().pixels, 0, 'and leaves nothing behind');
  } finally {
    delete globalThis.Image;
  }
});

test('two concurrent big (>50 MP) exports never decode at the same time (one big slot)', async () => {
  const started = [];
  const resolvers = new Map();
  let inFlight = 0;
  let most = 0;
  globalThis.Image = class {
    decode() { started.push(this.src); inFlight += 1; most = Math.max(most, inFlight); const src = this.src; return new Promise((res) => resolvers.set(src, () => { inFlight -= 1; res(); })); }
  };
  const bigA = pngOf(8000, 7600); // ~60 MP, over 50 → big
  const bigB = pngOf(8000, 7700); // ~61 MP, over 50 → big
  try {
    const outA = [];
    const outB = [];
    const expA = toImageBlob(fakeDoc(outA), exportScene([bigA]), { padding: 0 });
    const expB = toImageBlob(fakeDoc(outB), exportScene([bigB]), { padding: 0 });
    await flush();
    assert.deepEqual(started, [bigA], 'only the first big export decodes; the second waits for the slot');
    assert.equal(most, 1, 'at most one big decode active');
    resolvers.get(bigA)(); // finish A's decode → it paints and releases the slot
    await flush();
    assert.ok(started.includes(bigB), 'the second starts once the first released the slot');
    assert.equal(most, 1, 'still never two big decodes at once');
    resolvers.get(bigB)();
    await Promise.all([expA, expB]);
    assert.equal(most, 1);
    assert.equal(pictureCache().pixels, 0, 'both released');
  } finally {
    for (const r of resolvers.values()) r();
    await flush();
    delete globalThis.Image;
  }
});

test('pictures: a size past the ceiling or the side limit is never decoded, on screen or in an export; up to it, it is', async () => {
  const started = [];
  globalThis.Image = class {
    decode() {
      started.push(this.src);
      return Promise.resolve();
    }
  };
  const scene = (list) => ({ ...E.emptyScene(), elements: list.map((_, i) => ({ ...E.createElement('image', i * 10, 0), w: 10, h: 10, fileId: `p${i}` })), files: Object.fromEntries(list.map((d, i) => [`p${i}`, d])) });
  try {
    // A hostile header: a few bytes that claim 30000 × 30000 (900 MP), or a side over 32768.
    const huge = pngOf(30000, 30000);
    const wide = pngOf(40000, 100);
    assert.equal(decodable(E.imageSize(huge)), false);
    assert.equal(decodable(E.imageSize(wide)), false);
    assert.equal(decodable(null), false);
    // A picture over 50 MP but within the ceiling, as a file from before the limit may hold, still decodes.
    const ok = pngOf(16000, 16000); // 256 MP ≤ PICTURE_CEILING
    assert.ok(16000 * 16000 <= PICTURE_CEILING);
    assert.equal(decodable(E.imageSize(ok)), true);
    const sc = scene([huge, wide, ok]);
    const drawn = [];
    paintScene(fakeCtx(drawn), sc, { width: 1e6, height: 1e6 });
    assert.deepEqual(started, [ok], 'only the one within the ceiling starts');
    await flush();
    paintScene(fakeCtx(drawn), sc, { width: 1e6, height: 1e6 });
    assert.deepEqual(drawn, [ok], 'the others are grey boxes');
    forgetPictures(sc.files);
    started.length = 0;
    const out = [];
    assert.equal(await toImageBlob(fakeDoc(out), sc), 'blob');
    assert.deepEqual(started, [ok], 'an export decodes only the one within the ceiling');
    assert.deepEqual(out, [ok]);
  } finally {
    delete globalThis.Image;
  }
});

const SW_SOURCE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

// Loads sw.js in a vm with a fake service-worker environment and returns its registered handlers plus the fake
// cache so a test can drive fetch/install and inspect what was cached.
async function loadSW({ cacheEntries = {}, fetchImpl } = {}) {
  const vm = await import('node:vm');
  const handlers = {};
  const store = new Map(Object.entries(cacheEntries)); // key (string) → response
  const puts = [];
  const asKey = (k) => (typeof k === 'string' ? k : k.url);
  const cache = {
    put: async (key, res) => { const k = asKey(key); puts.push(k); store.set(k, res); },
    match: async (key) => store.get(asKey(key)) ?? null,
    addAll: async (urls) => { for (const u of urls) store.set(u, { ok: true, type: 'basic', generation: 'new', clone() { return this; } }); },
  };
  const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    location: { origin: 'https://example.test' },
    registration: { scope: 'https://example.test/' },
    skipWaiting: () => {}, clients: { claim: () => {} },
  };
  const ctx = vm.createContext({ self, caches: { open: async () => cache, keys: async () => [], delete: async () => {} }, fetch: fetchImpl || (async () => ({ ok: true, type: 'basic', generation: 'network', clone() { return this; } })), URL, setTimeout, clearTimeout, Promise, AbortController });
  vm.runInContext(SW_SOURCE, ctx);
  const fetchReq = (request) => {
    let answer; const waits = [];
    handlers.fetch({ request, respondWith: (p) => { answer = p; }, waitUntil: (p) => { waits.push(p); } });
    return { answer, waits };
  };
  return { handlers, cache, store, puts, fetchReq };
}

test('service worker: the versioned cache is immutable — fetch never writes it (no cross-release mixing)', async () => {
  // A subresource already in the generation is served from cache, and the network is not used or written.
  let networkHits = 0;
  const sw = await loadSW({
    cacheEntries: { 'https://example.test/js/app.js': { ok: true, type: 'basic', generation: 'old', clone() { return this; } } },
    fetchImpl: async () => { networkHits += 1; return { ok: true, type: 'basic', generation: 'network', clone() { return this; } }; },
  });
  const { answer, waits } = sw.fetchReq({ method: 'GET', url: 'https://example.test/js/app.js', mode: 'cors' });
  const res = await answer;
  assert.equal(res.generation, 'old', 'served from the installed generation');
  assert.equal(networkHits, 0, 'cache-first: the network is not touched');
  assert.equal(sw.puts.length, 0, 'the versioned cache is never written from fetch');
  assert.equal(waits.length, 0, 'no background revalidation');
});

test('service worker: install does not skipWaiting, so a new version does not take over a live page', async () => {
  // skipWaiting would activate the new worker while old pages are open and switch their generation mid-page; the
  // new worker must instead wait until the old pages close. install() still precaches the whole shell.
  const sw = await loadSW();
  const waits = [];
  sw.handlers.install({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.ok(SW_SOURCE.includes('addAll'), 'install precaches the shell');
  assert.ok(!/skipWaiting\s*\(/.test(SW_SOURCE), 'sw.js does not call skipWaiting()');
});

test('service worker: a page serves HTML and modules from one generation — the old worker during a deploy', async () => {
  // The old worker still controls the page during a rollout: its generation has old HTML + old modules, while the
  // network already serves the new deploy. Because navigations are cache-first too, the page and its modules both
  // come from the old generation — never new HTML with old modules.
  const res = (gen) => ({ ok: true, type: 'basic', generation: gen, clone() { return this; } });
  let networkHits = 0;
  const sw = await loadSW({
    cacheEntries: {
      'index.html': res('old-html'),
      'https://example.test/js/app.js': res('old-module'),
      'https://example.test/js/scene.js': res('old-module'),
    },
    fetchImpl: async () => { networkHits += 1; return res('new'); }, // the new deploy on the network
  });
  const nav = await sw.fetchReq({ method: 'GET', url: 'https://example.test/', mode: 'navigate' }).answer;
  assert.equal(nav.generation, 'old-html', 'the navigation is served the cached (old) page, not the new deploy');
  const mod = await sw.fetchReq({ method: 'GET', url: 'https://example.test/js/scene.js', mode: 'cors' }).answer;
  assert.equal(mod.generation, 'old-module', 'and the module is the matching old one');
  assert.equal(networkHits, 0, 'cache-first: the old worker never reaches the new deploy on the network');
  assert.equal(sw.puts.length, 0, 'fetch wrote nothing to the versioned cache');
});

test('service worker: the new worker serves HTML and modules both from the new generation', async () => {
  // Once the new worker has activated, its VERSION cache (filled by install\'s addAll) holds the new page and new
  // modules; every request it serves comes from that one generation.
  const res = (gen) => ({ ok: true, type: 'basic', generation: gen, clone() { return this; } });
  const sw = await loadSW({
    cacheEntries: {
      'index.html': res('new-html'),
      'https://example.test/js/app.js': res('new-module'),
    },
    fetchImpl: async () => { throw new Error('offline'); },
  });
  const nav = await sw.fetchReq({ method: 'GET', url: 'https://example.test/', mode: 'navigate' }).answer;
  assert.equal(nav.generation, 'new-html', 'the new worker serves the new page');
  const mod = await sw.fetchReq({ method: 'GET', url: 'https://example.test/js/app.js', mode: 'cors' }).answer;
  assert.equal(mod.generation, 'new-module', 'and the matching new module');
  assert.equal(sw.puts.length, 0);
});

test('service worker: offline, a navigation still serves the installed generation\'s cached page', async () => {
  const res = (gen) => ({ ok: true, type: 'basic', generation: gen, clone() { return this; } });
  const sw = await loadSW({ cacheEntries: { 'index.html': res('cached') }, fetchImpl: async () => { throw new Error('offline'); } });
  const nav = await sw.fetchReq({ method: 'GET', url: 'https://example.test/?again', mode: 'navigate' }).answer;
  assert.equal(nav.generation, 'cached', 'offline navigation served from cache');
});
