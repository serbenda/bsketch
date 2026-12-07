// bsketch-7f3a9c2e — © Sergio Santiago Bendaña Quesada. All rights reserved. See LICENSE.
// P30: the fixes from the Codex audit of 2026-12-07, one test (or more) each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/scene.js';
import * as D from '../js/drawings.js';
import * as S from '../js/store.js';
import { createHistory, MAX_STEPS, MAX_CHARS } from '../js/history.js';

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

test('undo history: bounded by size as well as by count, oldest first, the last step always kept', () => {
  assert.ok(MAX_STEPS === 200 && MAX_CHARS >= 32 * 1024 * 1024);
  const h = createHistory({ maxSteps: 5, maxChars: 1000 });
  for (let i = 0; i < 8; i++) h.push(`${i}`.padEnd(100, '.'));
  assert.equal(h.steps, 5, 'by count');
  for (let i = 0; i < 20; i++) h.push(`b${i}`.padEnd(300, '.'));
  assert.ok(h.chars <= 1000, `by size: ${h.chars}`);
  assert.equal(h.pop().slice(0, 3), 'b19', 'the newest stays');
  // A single step bigger than the budget is still kept: the last change can always be undone.
  h.clear();
  h.push('x'.repeat(5000));
  assert.equal(h.canUndo, true);
  // Redo steps count too: the farthest ones go when an undo step comes in over the budget.
  h.clear();
  h.push('a'.repeat(400));
  h.pushRedo('r1'.padEnd(400, '.'));
  h.pushRedo('r2'.padEnd(400, '.'));
  assert.ok(h.chars <= 1000);
  assert.equal(h.popRedo().slice(0, 2), 'r2', 'the nearest redo stays');
  // A large drawing edited many times stays within the default budget.
  const big = createHistory();
  const step = 'x'.repeat(4 * 1024 * 1024);
  for (let i = 0; i < 40; i++) big.push(step + i);
  assert.ok(big.chars <= MAX_CHARS, `${big.chars}`);
  assert.ok(big.steps < 40);
});
