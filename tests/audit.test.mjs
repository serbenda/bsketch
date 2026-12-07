// bsketch-7f3a9c2e — © Sergio Santiago Bendaña Quesada. All rights reserved. See LICENSE.
// P30: the fixes from the Codex audit of 2026-12-07, one test (or more) each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/scene.js';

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
