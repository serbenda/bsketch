// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// The accessible scene model: the pure function the editor renders to its off-screen elements list for screen
// readers. It needs no DOM, so it is tested directly here (the listbox DOM and keyboard navigation are covered by
// the e2e walkthrough).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneModel } from '../js/editor.js';

const rect = (id, x, y, extra = {}) => ({ id, type: 'rectangle', x, y, w: 100, h: 60, ...extra });

test('scene model: a meaningful name per element — type, text and frame/group membership', () => {
  const els = [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, name: 'Login' },
    rect('r1', 20, 40),                                             // inside the frame, with bound text
    { id: 't1', type: 'text', containerId: 'r1', text: 'Submit', x: 30, y: 50 },
    { id: 'tx', type: 'text', x: 20, y: 500, text: 'A note' },      // a free text, below the frame
    { id: 'e1', type: 'ellipse', x: 0, y: 600, w: 80, h: 80, group: 'g1' },
    { id: 'e2', type: 'ellipse', x: 120, y: 600, w: 80, h: 80, group: 'g1' },
  ];
  const { items, total } = sceneModel(els);
  assert.equal(total, 5, 'the bound text is folded into its shape, not listed on its own');
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  assert.equal(byId.f1.name, 'frame: Login');
  assert.equal(byId.r1.name, 'rectangle: Submit, in frame Login', 'type + its bound text + its frame');
  assert.equal(byId.tx.name, 'text: A note');
  assert.equal(byId.e1.name, 'ellipse, grouped');
  assert.equal(byId.e2.name, 'ellipse, grouped');
  assert.ok(!items.some((it) => it.id === 't1'), 'the bound text is not its own entry');
});

test('scene model: reading order (top to bottom, then left to right)', () => {
  const els = [rect('b', 10, 200), rect('a', 300, 10), rect('c', 10, 10)];
  const ids = sceneModel(els).items.map((it) => it.id);
  assert.deepEqual(ids, ['c', 'a', 'b'], 'top row left-to-right, then the lower one');
});

test('scene model: the selection is reflected (Set or array of ids)', () => {
  const els = [rect('a', 0, 0), rect('b', 0, 100)];
  const set = sceneModel(els, { selected: new Set(['b']) }).items;
  assert.deepEqual(set.map((it) => it.selected), [false, true]);
  const arr = sceneModel(els, { selected: ['a'] }).items;
  assert.deepEqual(arr.map((it) => it.selected), [true, false]);
  const none = sceneModel(els).items;
  assert.deepEqual(none.map((it) => it.selected), [false, false]);
});

test('scene model: it follows the scene after a mutation (add, delete)', () => {
  let els = [rect('a', 0, 0)];
  assert.deepEqual(sceneModel(els).items.map((it) => it.id), ['a']);
  els = [...els, rect('b', 0, 100)];                          // add
  assert.deepEqual(sceneModel(els).items.map((it) => it.id), ['a', 'b']);
  els = els.filter((e) => e.id !== 'a');                      // delete
  const after = sceneModel(els).items;
  assert.deepEqual(after.map((it) => it.id), ['b']);
  // an edit to the text shows in the name
  els = els.map((e) => (e.id === 'b' ? { ...e, type: 'text', text: 'hi' } : e));
  assert.equal(sceneModel(els).items[0].name, 'text: hi');
});

test('scene model: it is capped, and reports the full total for an overflow note', () => {
  const els = Array.from({ length: 10 }, (_, i) => rect(`r${i}`, 0, i * 70));
  const { items, total } = sceneModel(els, { limit: 4 });
  assert.equal(total, 10);
  assert.equal(items.length, 4, 'only the first few get a composed name');
});

test('scene model: every name goes through the i18n t seam (function or map)', () => {
  const els = [rect('r1', 0, 0, { group: 'g' }), rect('r2', 0, 100, { group: 'g' })];
  const map = { rectangle: 'rectángulo', grouped: 'agrupado' };
  const byMap = sceneModel(els, { t: map }).items;
  assert.equal(byMap[0].name, 'rectángulo, agrupado', 'a string map translates the pieces');
  const byFn = sceneModel(els, { t: (s) => s.toUpperCase() }).items;
  assert.equal(byFn[0].name, 'RECTANGLE, GROUPED', 'a translator function is used too');
  assert.equal(sceneModel(els).items[0].name, 'rectangle, grouped', 'English by default');
});
