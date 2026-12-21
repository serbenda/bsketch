// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePdf, encodePdfPages, MAX_PDF_PAGES, MAX_PDF_BYTES } from '../js/pdf.js';
import * as E from '../js/scene.js';

const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

test('pdf: one page per image, each the image\'s proportions, with a correct cross-reference table', () => {
  const fakeJpeg = (n) => new Uint8Array(n).map((_, i) => (i * 37) % 256); // any bytes: the writer doesn't decode them
  const pdf = makePdf([{ jpeg: fakeJpeg(1000), width: 1600, height: 900 }, { jpeg: fakeJpeg(500), width: 600, height: 800 }], { title: 'Plan (v2)' });
  const s = latin1(pdf);
  assert.ok(s.startsWith('%PDF-1.4\n'));
  assert.ok(s.endsWith('%%EOF\n'));
  assert.match(s, /\/Type \/Pages \/Count 2 /);
  assert.match(s, /\/MediaBox \[0 0 842 473\.63\]/, 'landscape: the long side is 842 pt');
  assert.match(s, /\/MediaBox \[0 0 631\.5 842\]/, 'portrait too');
  assert.match(s, /\/Title \(Plan \\\(v2\\\)\)/, 'the title is escaped');
  assert.match(s, /\/Width 1600 \/Height 900 .* \/Filter \/DCTDecode \/Length 1000/);
  // Every offset in the xref points at its object.
  const xrefAt = Number(s.match(/startxref\n(\d+)\n/)[1]);
  assert.ok(s.slice(xrefAt).startsWith('xref\n'));
  const rows = s.slice(xrefAt).split('\n').slice(3).filter((l) => / 00000 n $/.test(l));
  assert.equal(rows.length, 9, '3 shared objects + 3 per page');
  rows.forEach((row, i) => assert.ok(s.slice(Number(row.slice(0, 10))).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
  assert.throws(() => makePdf([]), /no_pages/);
});

test('slides: top-level frames in reading order, or the whole drawing', () => {
  const frame = (id, x, y) => ({ ...E.createElement('frame', x, y), id, w: 300, h: 200 });
  const els = [frame('c', 0, 300), frame('b', 400, 0), frame('a', 0, 10), { ...frame('inner', 20, 30), w: 50, h: 50 }];
  assert.deepEqual(E.slideFrames(els).map((f) => f.id), ['a', 'b', 'c'], 'rows first, then left to right; nested frames are part of their slide');
  assert.deepEqual(E.slideFrames([{ ...E.createElement('rectangle', 0, 0), w: 5, h: 5 }]), [null]);
  assert.deepEqual(E.slideElements(els, els[2]).map((e) => e.id), ['a', 'inner']);
});

// A Blob-like the pure writer path can read: only arrayBuffer() is used.
const fakeBlob = (bytes) => ({ arrayBuffer: async () => new Uint8Array(bytes).buffer });

test('pdf: makePdf stays byte-identical within a byte budget and rejects past it', () => {
  const page = () => ({ jpeg: new Uint8Array(100).fill(7), width: 10, height: 10 });
  const unlimited = makePdf([page()], { title: 'x' });
  const inBudget = makePdf([page()], { title: 'x', maxBytes: 1000 });
  assert.deepEqual(inBudget, unlimited, 'an in-budget deck produces the exact same bytes as the unlimited writer');
  const err = (() => { try { makePdf([page(), page()], { maxBytes: 150 }); } catch (e) { return e; } })();
  assert.equal(err.code, 'too_big');
  assert.equal(err.bytes, 200);
  assert.equal(err.max, 150);
  assert.ok(MAX_PDF_PAGES === 500 && MAX_PDF_BYTES === 128 * 1024 * 1024, 'the budget is exported as named constants');
});

test('pdf: encodePdfPages renders one page at a time and frees each page before the next', async () => {
  let alive = 0;
  let maxAlive = 0;
  const order = [];
  const frames = ['a', 'b', 'c'];
  const pages = await encodePdfPages(frames, {
    renderPage: async (f) => { order.push(`render ${f}`); return fakeBlob([f.charCodeAt(0)]); },
    decode: async () => { alive += 1; maxAlive = Math.max(maxAlive, alive); return { width: 11, height: 22, close() { alive -= 1; } }; },
    yieldTo: async () => {},
  });
  assert.equal(maxAlive, 1, 'never more than one full-resolution bitmap alive at once');
  assert.equal(alive, 0, 'every page is freed, the last one too');
  assert.deepEqual(order, ['render a', 'render b', 'render c']);
  assert.deepEqual(pages.map((p) => [p.width, p.height, p.jpeg.length]), [[11, 22, 1], [11, 22, 1], [11, 22, 1]]);
});

test('pdf: encodePdfPages enforces the page and byte budgets', async () => {
  const ok = { renderPage: async () => fakeBlob([1, 2, 3, 4, 5]), decode: async () => ({ width: 1, height: 1, close() {} }), yieldTo: async () => {} };
  await assert.rejects(encodePdfPages([0, 1, 2], { ...ok, maxPages: 2 }), (e) => e.code === 'too_many_pages' && e.pages === 3 && e.max === 2);
  await assert.rejects(encodePdfPages([0, 1], { ...ok, maxBytes: 7 }), (e) => e.code === 'too_big');
  await assert.rejects(encodePdfPages([], ok), /no_pages/);
});

test('pdf: encodePdfPages checks the page budget against the true count, not the already-capped array', async () => {
  let rendered = 0;
  const ok = {
    renderPage: async () => { rendered += 1; return fakeBlob([1]); },
    decode: async () => ({ width: 1, height: 1, close() {} }),
    yieldTo: async () => {},
  };
  // 501 real pages but the frames array was already capped to one: it must error BEFORE rendering anything,
  // not silently export the capped subset.
  await assert.rejects(encodePdfPages([0], { ...ok, totalPages: 501, maxPages: 500 }), (e) => e.code === 'too_many_pages' && e.pages === 501 && e.max === 500);
  assert.equal(rendered, 0, 'an over-budget deck renders nothing');
  // Exactly at the limit: within budget, proceeds.
  rendered = 0;
  const pages = await encodePdfPages([0, 1], { ...ok, totalPages: 500, maxPages: 500 });
  assert.equal(pages.length, 2);
  assert.equal(rendered, 2);
});

test('pdf: encodePdfPages cancels between pages and frees the bitmap', async () => {
  let alive = 0;
  let decoded = 0;
  let checks = 0;
  await assert.rejects(encodePdfPages([0, 1, 2], {
    renderPage: async () => fakeBlob([1]),
    decode: async () => { alive += 1; decoded += 1; return { width: 1, height: 1, close() { alive -= 1; } }; },
    shouldCancel: () => { checks += 1; return checks > 1; }, // cancel once the first page is done
    yieldTo: async () => {},
  }), (e) => e.code === 'cancelled');
  assert.equal(decoded, 1, 'stopped after the first page, before rendering the rest');
  assert.equal(alive, 0, 'no bitmap is left alive after a cancel');
});
