// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// The accessible scene model: the pure function the editor renders to its off-screen elements list for screen
// readers. It needs no DOM, so it is tested directly here (the listbox DOM and keyboard navigation are covered by
// the e2e walkthrough).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneModel, enforceLock } from '../js/editor.js';
import * as E from '../js/scene.js';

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

test('scene model: a locked element is marked locked in its name and flag', () => {
  const els = [rect('a', 0, 0), rect('b', 0, 100, { locked: true })];
  const { items } = sceneModel(els);
  assert.equal(items[0].locked, false);
  assert.equal(items[1].locked, true);
  assert.equal(items[1].name, 'rectangle, locked');
});

test('scene model: a locked element is never shown as selected, even when its group is selected', () => {
  const els = [rect('a', 0, 0, { group: 'g' }), rect('b', 0, 100, { group: 'g', locked: true })];
  // Both ids selected (as happens when picking the group), but the locked member must not read as selected.
  const { items } = sceneModel(els, { selected: ['a', 'b'] });
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  assert.equal(byId.a.selected, true);
  assert.equal(byId.b.selected, false, 'the locked group member is not shown selected');
  assert.equal(byId.b.locked, true);
});

test('scene model: a large selection is O(n), array or Set, with the same result', () => {
  const n = 20000; // the supported maximum
  const els = Array.from({ length: n }, (_, i) => rect(`r${i}`, (i % 200) * 10, Math.floor(i / 200) * 10));
  const ids = els.slice(0, 1000).map((e) => e.id);
  const time = (sel) => { const t0 = performance.now(); const r = sceneModel(els, { selected: sel }); return [performance.now() - t0, r]; };
  const [tSet, rSet] = time(new Set(ids));
  const [tArr, rArr] = time(ids);
  const count = (r) => r.items.filter((it) => it.selected).length;
  assert.equal(rArr.total, n);
  assert.equal(count(rArr), 1000, 'the array selection is reflected');
  assert.equal(count(rSet), 1000, 'the Set selection is reflected');
  assert.deepEqual(rArr.items.map((it) => it.selected), rSet.items.map((it) => it.selected), 'array and Set agree');
  // Normalising the array to a Set keeps it near the Set form; an O(n²) `array.includes` per element would be
  // dozens of times slower. A generous absolute ceiling keeps the test from flaking on a slow machine.
  assert.ok(tArr < Math.max(250, tSet * 8 + 100), `array selection must stay ~O(n) (array ${tArr.toFixed(1)}ms vs Set ${tSet.toFixed(1)}ms)`);
});

// --- The element-lock invariant (enforceLock): the central guard the editor routes every mutation through. ---

test('enforce lock: a locked element proposed for a move keeps its previous object', () => {
  const prev = [rect('a', 0, 0), rect('b', 0, 100, { locked: true })];
  const proposed = prev.map((e) => (e.id === 'b' ? { ...e, x: 999, y: 999 } : e)); // try to move the locked one
  const out = enforceLock(prev, proposed);
  const b = out.find((e) => e.id === 'b');
  assert.equal(b, prev[1], 'the locked element is restored to its exact previous object');
  assert.equal(b.x, 0, 'it did not move');
});

test('enforce lock: a non-locked element stays fully editable', () => {
  const prev = [rect('a', 0, 0), rect('b', 0, 100, { locked: true })];
  const proposed = prev.map((e) => (e.id === 'a' ? { ...e, x: 50 } : e));
  const out = enforceLock(prev, proposed);
  assert.equal(out.find((e) => e.id === 'a').x, 50, 'the unlocked element moved');
});

test('enforce lock: lock and unlock toggles pass through (the flag itself may change)', () => {
  const lock = enforceLock([rect('a', 0, 0)], [rect('a', 0, 0, { locked: true })]);
  assert.equal(lock[0].locked, true, 'locking is allowed');
  const unlock = enforceLock([rect('a', 0, 0, { locked: true })], [rect('a', 0, 0)]);
  assert.equal(unlock[0].locked, undefined, 'unlocking is allowed');
});

test('enforce lock: a locked connector keeps its geometry when its unlocked target moves', () => {
  const target = { ...E.createElement('rectangle', 300, 0), id: 't', w: 100, h: 100 };
  const arrow = { ...E.createElement('arrow', 50, 50), id: 'f', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], endId: 't', locked: true };
  const base = E.syncBindings([target, arrow]); // normalise the arrow's bound endpoint once
  const lockedArrow = base.find((e) => e.id === 'f');
  // The unlocked target moves far away; a non-locked connector would follow, a locked one must not.
  const proposed = [E.moveElement(target, 0, 400), lockedArrow];
  const out = enforceLock(base, proposed);
  assert.deepEqual(out.find((e) => e.id === 'f'), lockedArrow, 'the locked connector is frozen, it did not follow the target');
  assert.ok(out.find((e) => e.id === 't').y > 300, 'the unlocked target still moved');
  // Control: the same move on an UNLOCKED connector does follow.
  const freeArrow = (({ locked, ...r }) => r)(lockedArrow);
  const outFree = enforceLock([target, freeArrow], [E.moveElement(target, 0, 400), freeArrow]);
  const fa = outFree.find((e) => e.id === 'f');
  assert.ok(fa.y + fa.points[1].y > 300, 'the unlocked connector followed its moving target');
});

test('enforce lock: deleting a locked connector\'s target keeps the frozen connector, drops the dangling binding', () => {
  const target = { ...E.createElement('rectangle', 300, 0), id: 't', w: 100, h: 100 };
  const arrow = { ...E.createElement('arrow', 50, 50), id: 'f', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], endId: 't', locked: true };
  const base = E.syncBindings([target, arrow]);
  const lockedArrow = base.find((e) => e.id === 'f');
  const out = enforceLock(base, [lockedArrow]); // target deleted from the proposal
  const f = out.find((e) => e.id === 'f');
  assert.ok(f, 'the locked connector survives the deletion of its target');
  assert.equal(f.endId, undefined, 'the dangling binding reference is dropped');
  assert.equal(f.x, lockedArrow.x, 'its geometry is unchanged');
  assert.deepEqual(f.points, lockedArrow.points, 'its points are unchanged');
});

test('enforce lock: a bound text under a locked container is locked with it', () => {
  const box = { ...E.createElement('rectangle', 0, 0), id: 'c', w: 200, h: 120, locked: true };
  const text = { id: 't', type: 'text', containerId: 'c', x: 10, y: 10, fontSize: 20, text: 'Hi' };
  const base = E.syncBindings([box, text]);
  const boundText = base.find((e) => e.id === 't');
  const proposed = base.map((e) => (e.id === 't' ? { ...e, text: 'Hacked', x: 9999 } : e));
  const out = enforceLock(base, proposed);
  assert.deepEqual(out.find((e) => e.id === 't'), boundText, 'the bound text of a locked shape cannot be edited or moved');
});

test('enforce lock: group/ungroup cannot rewrite a locked member pulled in via a group', () => {
  const prev = [rect('a', 0, 0, { group: 'g' }), rect('b', 0, 100, { group: 'g', locked: true })];
  // A buggy groupSelected that rewrote every selected member's group, locked included.
  const proposed = prev.map((e) => ({ ...e, group: 'g2' }));
  const out = enforceLock(prev, proposed);
  assert.equal(out.find((e) => e.id === 'a').group, 'g2', 'the unlocked member is regrouped');
  assert.equal(out.find((e) => e.id === 'b').group, 'g', 'the locked member keeps its group');
});

test('enforce lock: a locked element proposed for deletion is put back, keeping order', () => {
  const prev = [rect('a', 0, 0, { locked: true }), rect('b', 0, 100), rect('c', 0, 200, { locked: true })];
  const out = enforceLock(prev, [prev[1]]); // a proposal that dropped both locked elements
  assert.deepEqual(out.map((e) => e.id), ['a', 'b', 'c'], 'both locked elements are re-inserted at their previous position');
  assert.equal(out[0], prev[0]);
  assert.equal(out[2], prev[2]);
});

test('enforce lock: a brand-new unlocked element is kept even alongside a restored locked one', () => {
  const prev = [rect('a', 0, 0, { locked: true })];
  const out = enforceLock(prev, [{ ...prev[0], x: 5 }, rect('new', 0, 100)]);
  assert.equal(out.find((e) => e.id === 'a').x, 0, 'the locked one is restored');
  assert.ok(out.some((e) => e.id === 'new'), 'the new element is added');
});

// Counterexamples from the adversarial pass: binding sync must run on the FINAL membership (not the untrusted
// proposal), and a locked element's z-order must be anchored.

test('enforce lock: an unlocked arrow bound to a locked container follows the FROZEN container, not its proposed move', () => {
  const C = { ...E.createElement('rectangle', 200, 0), id: 'C', w: 100, h: 100, locked: true };
  const A = { ...E.createElement('arrow', -100, 0), id: 'A', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], endId: 'C' };
  const base = E.syncBindings([C, A]);
  // The arrow is dragged far away (x≈600) but keeps its binding; the container is locked and unchanged.
  const movedA = { ...base.find((e) => e.id === 'A'), x: 600, y: 300 };
  const out = enforceLock(base, [base.find((e) => e.id === 'C'), movedA]);
  const a = out.find((e) => e.id === 'A');
  assert.equal(out.find((e) => e.id === 'C').x, 200, 'the locked container did not move');
  assert.equal(a.endId, 'C', 'the binding is kept');
  const endX = a.x + a.points[a.points.length - 1].x;
  assert.ok(endX > 250 && endX < 420, `the bound endpoint snaps to the frozen container (~x300), not the proposed x=600: ${endX}`);
});

test('enforce lock: deleting a locked container re-inserts it and keeps its bound text and locked connector attached', () => {
  const C = { ...E.createElement('rectangle', 0, 0), id: 'C', w: 200, h: 120, locked: true };
  const T = { id: 'T', type: 'text', containerId: 'C', x: 10, y: 10, fontSize: 20, text: 'Hi' };
  const K = { ...E.createElement('arrow', 400, 60), id: 'K', points: [{ x: 0, y: 0 }, { x: -200, y: 0 }], endId: 'C', locked: true };
  const base = E.syncBindings([C, T, K]);
  const out = enforceLock(base, base.filter((e) => e.id !== 'C')); // the proposal drops the locked container
  assert.ok(out.find((e) => e.id === 'C'), 'the locked container is re-inserted (never deleted)');
  assert.equal(out.find((e) => e.id === 'T').containerId, 'C', 'the bound text is not orphaned');
  assert.equal(out.find((e) => e.id === 'K').endId, 'C', 'the locked connector keeps its binding');
});

test('enforce lock: a locked element keeps its z-order when an unlocked element is sent behind it', () => {
  const L = rect('L', 0, 0, { locked: true });
  const U = rect('U', 0, 100);
  const out = enforceLock([L, U], [U, L]); // "send U to back" would flip L without the anchor
  assert.deepEqual(out.map((e) => e.id), ['L', 'U'], 'the locked element keeps its stacking');
  assert.equal(out.find((e) => e.id === 'L'), L, 'and its previous object');
});

test('enforce lock: unlocked elements reorder around a locked anchor that keeps its index', () => {
  const A = rect('A', 0, 0);
  const L = rect('L', 0, 100, { locked: true });
  const B = rect('B', 0, 200);
  // Bring A to the front: the reorder sink keeps the locked L in `rest` → proposed [L, B, A].
  const out = enforceLock([A, L, B], [L, B, A]);
  assert.deepEqual(out.map((e) => e.id), ['B', 'L', 'A'], 'L stays at its index; A and B reorder around it');
  assert.equal(out.find((e) => e.id === 'L'), L);
});

test('enforce lock: deletion safety keeps the legitimate unlocked reorder and a new element at its slot', () => {
  const L = rect('L', 0, 0, { locked: true });
  const B = rect('B', 0, 100);
  const C = rect('C', 0, 200);
  const N = rect('N', 0, 300);
  // The proposal drops the locked L, reorders C before B, and adds N.
  const out = enforceLock([L, B, C], [C, B, N]);
  assert.deepEqual(out.map((e) => e.id), ['L', 'C', 'B', 'N'], 'L re-inserted at its anchor; C-before-B reorder and the new N kept at their proposed slots');
});

test('enforce lock: a wholly-unlocked reorder is unchanged', () => {
  const out = enforceLock([rect('a', 0, 0), rect('b', 0, 100), rect('c', 0, 200)], [rect('c', 0, 200), rect('a', 0, 0), rect('b', 0, 100)]);
  assert.deepEqual(out.map((e) => e.id), ['c', 'a', 'b'], 'no locked element → the proposed order stands');
});

// Confirmation pass: a membership change (delete/insert) must not reorder untouched survivors around an anchor,
// and "Unlock all" must clear a directly-locked bound text.

test('enforce lock: deleting an element before a locked anchor keeps the survivors in order (no pull across)', () => {
  const prev = [rect('A', 0, 0), rect('L', 0, 100, { locked: true }), rect('B', 0, 200)];
  const out = enforceLock(prev, [prev[1], prev[2]]); // A deleted, L and B kept in order
  assert.deepEqual(out.map((e) => e.id), ['L', 'B'], 'B is not pulled below the locked L when A is deleted');
});

test('enforce lock: a prepended frame lands before a locked anchor at an early index', () => {
  const L = rect('L', 0, 0, { locked: true });
  const X = rect('X', 0, 100);
  const F = { id: 'F', type: 'frame', x: 0, y: 0, w: 400, h: 300, name: 'f' };
  const out = enforceLock([L, X], [F, L, X]); // addElement prepends a frame
  assert.deepEqual(out.map((e) => e.id), ['F', 'L', 'X'], 'the frame is placed behind, before the locked anchor');
});

test('enforce lock: a locked anchor keeps its index on a trailing insert, new element after it', () => {
  const L = rect('L', 0, 0, { locked: true });
  const X = rect('X', 0, 100);
  const N = rect('N', 0, 200);
  const out = enforceLock([L, X], [L, X, N]); // append a new element
  assert.deepEqual(out.map((e) => e.id), ['L', 'X', 'N'], 'the new element keeps its proposed slot after the anchor');
});

test('enforce lock: Unlock all clears a directly-locked bound text (container also locked)', () => {
  const box = { ...E.createElement('rectangle', 0, 0), id: 'box', w: 200, h: 120, locked: true };
  const txt = { id: 't', type: 'text', containerId: 'box', x: 10, y: 10, fontSize: 20, text: 'Hi', locked: true };
  const base = E.syncBindings([box, txt]);
  const out = enforceLock(base, base.map((e) => { const { locked, ...rest } = e; return rest; }));
  assert.ok(!out.find((e) => e.id === 'box').locked, 'the container unlocks');
  assert.ok(!out.find((e) => e.id === 't').locked, 'the directly-locked bound text unlocks too (not silently stuck)');
});

test('enforce lock: Unlock all clears a directly-locked bound text whose container is unlocked', () => {
  const box = { ...E.createElement('rectangle', 0, 0), id: 'box', w: 200, h: 120 };
  const txt = { id: 't', type: 'text', containerId: 'box', x: 10, y: 10, fontSize: 20, text: 'Hi', locked: true };
  const base = E.syncBindings([box, txt]);
  const out = enforceLock(base, base.map((e) => { const { locked, ...rest } = e; return rest; }));
  assert.ok(!out.find((e) => e.id === 't').locked, 'the directly-locked bound text unlocks');
});
