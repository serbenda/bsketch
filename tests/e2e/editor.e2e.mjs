// Editor walkthroughs in a real (headless) Chrome: drawing, attaching arrows, writing inside shapes,
// rotating, grouping, aligning, undoing, opening an .excalidraw file and opening offline.
// They run with `npm run test:e2e` and in CI. Without Chrome, they are skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, findChrome } from './cdp.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const chrome = findChrome();
const skip = chrome ? false : 'No Chrome found (set CHROME_BIN)';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.woff': 'font/woff',
};

let server;
let base;
// Chrome's offline mode cuts the page's network but not the service worker's: to be really offline,
// the test server stops answering.
let serverDown = false;
let browser;

before(async () => {
  if (skip) return;
  server = createServer(async (req, res) => {
    if (serverDown) {
      res.destroy();
      return;
    }
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
  browser = await launch(chrome);
});

after(async () => {
  await browser?.close();
  server?.close();
});

// A drawing's scene as kept in this browser's IndexedDB (written 400 ms after each change); the open one by default.
const stored = (page, id) => page.eval(`new Promise((resolve, reject) => {
  const req = indexedDB.open('bsketch');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const id = ${id ? JSON.stringify(id) : 'JSON.parse(localStorage.getItem("sketch.drawings")).active'};
    const get = req.result.transaction('scenes').objectStore('scenes').get(id);
    get.onsuccess = () => resolve(get.result ?? null);
    get.onerror = () => reject(get.error);
  };
})`);
async function scene(page, id) {
  await new Promise((r) => setTimeout(r, 500));
  return JSON.parse(await stored(page, id));
}

// From drawing coordinates to the screen: an empty canvas at 100%, with 0,0 in the center.
async function screen(page) {
  const r = await page.eval('(() => { const r = document.querySelector(".sk-canvas").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
  return (x, y) => ({ x: r.x + x, y: r.y + y });
}

async function open(page) {
  await page.goto(base);
  await page.waitFor('!!document.querySelector(".sk-canvas") && !document.getElementById("canvas").inert');
  await page.waitFor('document.fonts.check(\'24px "Sketch Hand"\')');
}

test('attached arrows, text inside, rotation, groups and alignment', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.press('r');
    await page.drag(at(-300, -50), at(-150, 50));
    await page.press('o');
    await page.drag(at(150, -50), at(300, 50));
    await page.press('a');
    await page.drag(at(-220, 0), at(220, 0)); // from inside the box to inside the ellipse
    let s = await scene(page);
    const [rect, ell, arrow] = s.elements;
    assert.deepEqual(s.elements.map((e) => e.type), ['rectangle', 'ellipse', 'arrow']);
    assert.equal(arrow.startId, rect.id, 'attached to the box');
    assert.equal(arrow.endId, ell.id, 'attached to the ellipse');
    assert.ok(Math.abs(arrow.x - (-150 + 6)) < 1, `leaves from the box's outline: ${arrow.x}`);

    // Moving the box: the arrow follows it.
    await page.press('v');
    await page.drag(at(-300, 0), at(-300, 150));
    s = await scene(page);
    const moved = s.elements.find((e) => e.type === 'arrow');
    assert.ok(moved.y > 50, `the arrow follows the box: ${moved.y}`);
    assert.equal(moved.startId, rect.id);

    // Double click inside the box: write inside it.
    await page.mouseClick(at(-225, 150), { count: 2 });
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Web server');
    await page.press('Escape');
    s = await scene(page);
    const text = s.elements.find((e) => e.type === 'text');
    assert.equal(text.text, 'Web server');
    assert.equal(text.containerId, rect.id);
    const tc = text.x + text.w / 2;
    assert.ok(Math.abs(tc - -225) < 1, `centered in the box: ${tc}`);

    // Rotate the box with its handle (above the top side).
    await page.mouseClick(at(-300, 150));
    await page.drag(at(-225, 100 - 6 - 22), at(-100, 150), { steps: 12 });
    s = await scene(page);
    const turned = s.elements.find((e) => e.id === rect.id);
    assert.ok(Math.abs(turned.angle - Math.PI / 2) < 0.15, `rotated about 90°: ${turned.angle}`);
    assert.equal(s.elements.find((e) => e.type === 'text').angle, turned.angle, 'the text rotates with it');

    // Undo the rotation.
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === rect.id).angle, undefined);

    // Select all, group, ungroup and align to the top.
    await page.press('a', { ctrl: true });
    await page.press('g', { ctrl: true });
    s = await scene(page);
    const groups = new Set(s.elements.filter((e) => e.type !== 'text').map((e) => e.group));
    assert.equal(groups.size, 1);
    assert.ok([...groups][0]);
    await page.press('g', { ctrl: true, shift: true });
    s = await scene(page);
    assert.ok(s.elements.every((e) => !e.group));
    await page.click('button[aria-label="Align top"]');
    s = await scene(page);
    const r2 = s.elements.find((e) => e.id === rect.id);
    const e2 = s.elements.find((e) => e.id === ell.id);
    assert.ok(Math.abs(r2.y - e2.y) < 1, `both at the top: ${r2.y} ${e2.y}`);
    const a2 = s.elements.find((e) => e.id === arrow.id);
    assert.equal(a2.startId, rect.id, 'aligning keeps the arrow attached to the box');
    assert.equal(a2.endId, ell.id, 'and to the ellipse');

    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('everything with the keyboard', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    assert.match(await page.eval('document.getElementById(document.querySelector(".sk-stage").getAttribute("aria-describedby")).textContent'), /Tab/);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.press('Enter'); // rectangle in the center
    await page.press('ArrowRight', { alt: true }); // 10 px wider
    await page.press(']'); // rotated 15°
    let s = await scene(page);
    assert.equal(s.elements.length, 1);
    assert.equal(s.elements[0].w, 170);
    assert.ok(Math.abs(s.elements[0].angle - Math.PI / 12) < 1e-9);
    await page.press('Enter'); // write inside
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Hello');
    await page.press('Escape');
    await page.press('Escape'); // nothing selected
    await page.press('o');
    await page.press('Enter');
    s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.type), ['rectangle', 'text', 'ellipse']);
    assert.equal(s.elements[1].containerId, s.elements[0].id);
    await page.press('Tab');
    assert.equal(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), 'Selected: rectangle');
    await page.press('Delete');
    s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.type), ['ellipse'], 'deleted together with its text');
    // Enter on a toolbar button presses it instead of acting on the canvas.
    await page.press('Escape');
    await page.eval('document.querySelector(\'.sk-toolbar button[aria-label="Diamond"]\').focus()');
    await page.press('Enter');
    assert.equal(await page.eval('document.querySelector(\'.sk-toolbar button[aria-label="Diamond"]\').getAttribute("aria-pressed")'), 'true');
    s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.type), ['ellipse'], 'Enter on the button creates nothing');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('undo: a colour drag is one step and a change that changed nothing is none', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.press('r');
    await page.drag(at(-100, -50), at(100, 50));
    const color = 'input[aria-label="Other stroke color"]';
    for (const c of ['#ff0000', '#00ff00', '#0000ff']) await page.fill(color, c);
    await page.eval(`${page.sel(color)}.dispatchEvent(new Event('change', { bubbles: true }))`);
    let s = await scene(page);
    assert.equal(s.elements[0].stroke, '#0000ff');
    // Clicking the box again without moving it leaves no step behind.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.mouseClick(at(-100, 0));
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.elements.length, 1);
    assert.equal(s.elements[0].stroke, '#1e1e1e', 'one undo brings back the colour from before the drag');
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.elements.length, 0, 'the next undo removes the box');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a pinch started while drawing zooms and leaves nothing behind', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.press('r');
    const touch = (type, points) => page.send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
    });
    const a = at(-50, 0);
    await touch('touchStart', [a]);
    await touch('touchMove', [at(-40, 10)]);
    await touch('touchStart', [at(-40, 10), at(50, 0)]); // the second finger: now it is a pinch
    for (let i = 1; i <= 5; i++) await touch('touchMove', [at(-40 - i * 20, 10), at(50 + i * 20, 0)]);
    await touch('touchEnd', []);
    // A finished drawing saves the scene: only this ellipse may be in it.
    await page.press('o');
    await page.drag(at(100, 100), at(200, 160));
    const s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.type), ['ellipse'], 'no shape was left behind by the pinch');
    const zoom = await page.eval('document.querySelector(".sk-zoomlabel").textContent');
    assert.notEqual(zoom.replace(/\s/g, ''), '100%', `it zoomed: ${zoom}`);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the side menu: appearance, canvas background and keyboard use', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await open(page);
    const canvasFilter = () => page.eval('getComputedStyle(document.querySelector(".sk-canvas")).filter');
    assert.notEqual(await canvasFilter(), 'none', 'a dark system shows the canvas inverted');

    // Opened with the keyboard; Escape closes it and gives the focus back.
    await page.eval('document.getElementById("menu-button").focus()');
    await page.press('Enter');
    await page.waitFor('document.getElementById("menu").open');
    assert.equal(await page.eval('document.getElementById("menu-button").getAttribute("aria-expanded")'), 'true');
    assert.equal(await page.eval('document.getElementById("background-note").hidden'), false, 'the note about the inverted canvas');
    await page.press('Escape');
    await page.waitFor('!document.getElementById("menu").open');
    // Focus returns to the control that opened the menu (not the canvas).
    assert.equal(await page.eval('document.activeElement.id'), 'menu-button', 'focus returns to the opener');

    // Light, on a dark system: the canvas is not inverted, and it stays so after a reload.
    await page.click('#menu-button');
    await page.click('input[name="appearance"][value="light"]');
    assert.equal(await canvasFilter(), 'none');
    assert.equal(await page.eval('document.getElementById("background-note").hidden'), true);
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas")');
    assert.equal(await page.eval('document.documentElement.dataset.theme'), 'light');
    assert.equal(await canvasFilter(), 'none', 'still light after a reload');

    // Canvas background: saved with the drawing and undoable.
    await page.click('#menu-button');
    await page.click('input[name="background"][value="#e7f5ff"]');
    let s = await scene(page);
    assert.equal(s.background, '#e7f5ff');
    await page.press('Escape');
    await page.waitFor('!document.getElementById("menu").open');
    // Closing the menu no longer forces focus onto the canvas; a keyboard user moves to it to undo.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.background, '#ffffff', 'undone');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the grid: G turns it on, new shapes and moves land on it, and it is remembered', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('g');
    assert.equal(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), 'Grid on');
    await page.press('r');
    await page.drag(at(13, 27), at(118, 92));
    let s = await scene(page);
    const r = s.elements[0];
    assert.deepEqual([r.x, r.y, r.w, r.h], [20, 20, 100, 80], 'the box landed on the grid');

    // Moving it by an odd amount keeps its corner on the grid.
    await page.drag(at(20, 50), at(53, 79));
    s = await scene(page);
    assert.deepEqual([s.elements[0].x, s.elements[0].y], [60, 40]);
    // Arrow keys move one cell; Shift+arrow 1 px.
    await page.press('ArrowRight');
    await page.press('ArrowDown', { shift: true });
    s = await scene(page);
    assert.deepEqual([s.elements[0].x, s.elements[0].y], [80, 41]);
    // An arrow from the box to empty space: attached at its start, its free end on the grid.
    await page.press('a');
    await page.drag(at(130, 80), at(257, 163));
    s = await scene(page);
    const arrow = s.elements.find((e) => e.type === 'arrow');
    assert.equal(arrow.startId, s.elements[0].id, 'attached to the box');
    const end = arrow.points[arrow.points.length - 1];
    assert.deepEqual([arrow.x + end.x, arrow.y + end.y], [260, 160], 'its free end on the grid');

    // Remembered: after a reload the menu's switch is on.
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas")');
    await page.click('#menu-button');
    assert.equal(await page.eval('document.getElementById("grid").checked'), true);
    await page.click('#grid'); // off again from the menu
    await page.press('Escape');
    assert.equal(JSON.parse(await page.eval('localStorage.getItem("sketch.prefs")')).grid, false);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('arrowheads, copy as PNG, Ctrl+S and opening a file as a new drawing', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');

    // Arrowheads: chosen in the panel before drawing, and changed on a selected arrow.
    await page.press('a');
    assert.equal(await page.eval('document.querySelector(\'[aria-label="Arrowheads"]\').closest("div").hidden'), false);
    await page.click('[aria-label="Arrowheads"] button', 'Both');
    await page.drag(at(-100, 0), at(100, 0));
    let s = await scene(page);
    assert.equal(s.elements[0].heads, 'both');
    await page.click('[aria-label="Arrowheads"] button', 'None');
    s = await scene(page);
    assert.equal(s.elements[0].heads, 'none');
    await page.click('[aria-label="Arrowheads"] button', 'End');
    s = await scene(page);
    assert.equal(s.elements[0].heads, undefined, 'the default is not stored');

    // Copy as PNG (Alt+Shift+C): what reaches the clipboard is a real PNG. Headless Chrome cannot read the
    // clipboard back, so the write itself is recorded.
    await page.eval(`navigator.clipboard.write = async (items) => {
      const blob = await items[0].getType('image/png');
      const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      window.__clip = { types: items.flatMap((i) => i.types), size: blob.size, png: head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 };
    }`);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'C', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 1 | 8 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'C', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 1 | 8 });
    await page.waitFor('document.querySelector("#status").textContent.includes("copied as PNG")');
    const clip = await page.eval('window.__clip');
    assert.deepEqual(clip.types, ['image/png']);
    assert.ok(clip.png && clip.size > 1000, `a PNG of ${clip.size} bytes`);

    // Ctrl+S saves: a .sketch file is downloaded.
    await page.eval('window.__downloads = []; HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); }');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('s', { ctrl: true });
    assert.deepEqual(await page.eval('window.__downloads'), ['Drawing 1.sketch'], 'named after the drawing');

    // Opening a file makes a new drawing with it: the one open stays in this browser's list.
    const dir = await mkdtemp(join(tmpdir(), 'sketch-'));
    const file = join(dir, 'other.sketch');
    await writeFile(file, JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: [] }));
    const { root } = await page.send('DOM.getDocument', {});
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await page.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    await page.waitFor('document.querySelector("#status").textContent.includes("other.sketch")');
    s = await scene(page);
    assert.equal(s.elements.length, 0, 'the file is open');
    const idx = JSON.parse(await page.eval('localStorage.getItem("sketch.drawings")'));
    assert.deepEqual(idx.list.map((d) => d.name), ['other', 'Drawing 1']);
    const kept = await scene(page, idx.list[1].id);
    assert.equal(kept.elements.length, 1, 'the drawing that was open is still there');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('fonts: a text written in the code font keeps it, and the font can be changed afterwards', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('t');
    await page.click('[aria-label="Font"] button', 'Code');
    await page.mouseClick(at(0, 0));
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    assert.match(await page.eval('document.querySelector(".sk-textbox").style.fontFamily'), /monospace/, 'the text box writes in it');
    await page.type('let x = 1');
    await page.press('Escape');
    let s = await scene(page);
    assert.equal(s.elements[0].font, 'code');
    // Selected again, the panel shows it and another font can be chosen.
    await page.press('v');
    await page.mouseClick(at(20, 0));
    assert.equal(await page.eval('[...document.querySelectorAll(\'[aria-label="Font"] button\')].find((b) => b.getAttribute("aria-pressed") === "true").textContent'), 'Code');
    await page.click('[aria-label="Font"] button', 'Normal');
    s = await scene(page);
    assert.equal(s.elements[0].font, 'normal');
    await page.click('[aria-label="Font"] button', 'Hand');
    s = await scene(page);
    assert.equal(s.elements[0].font, undefined, 'the handwriting font is the default and is not stored');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('several drawings, elbow arrows, exporting only the selection, resizing on the grid', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-200, -40), at(-100, 40));
    // An elbow arrow, chosen in the panel before drawing it.
    await page.press('a');
    await page.click('[aria-label="Route"] button', 'Elbow');
    await page.drag(at(0, -80), at(150, 60));
    let s = await scene(page);
    assert.equal(s.elements.find((e) => e.type === 'arrow').route, 'elbow');

    // Export only the selection: the SVG holds the box's paths and not the arrow's.
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () {}');
    await page.press('v');
    await page.mouseClick(at(-200, 0));
    await page.click('#menu-button');
    await page.click('#only-selection');
    await page.click('#svg');
    const svg = await page.eval('window.__blobs[0].text()');
    assert.ok(svg.includes('<path'), 'an SVG was made');
    const box = s.elements.find((e) => e.type === 'rectangle');
    assert.ok(svg.includes(`viewBox="${box.x - 20}`), `the SVG frames the box only: ${svg.slice(0, 120)}`);
    await page.press('Escape');

    // Several drawings: a new one, back to the first, rename, delete.
    await page.click('#menu-button');
    await page.click('#new');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2');
    s = await scene(page);
    assert.equal(s.elements.length, 0, 'the new drawing is empty');
    await page.click('#menu-button');
    await page.click('#drawings button', 'Drawing 1');
    s = await scene(page);
    assert.equal(s.elements.length, 2, 'the first drawing is back');
    await page.eval('window.prompt = () => "Architecture"; window.confirm = () => true');
    await page.click('#menu-button');
    await page.click('#rename');
    assert.equal(await page.eval('document.querySelector("#drawings [aria-current=true]").textContent'), 'Architecture');
    await page.click('#delete');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 1 && !document.getElementById("canvas").inert');
    await page.press('Escape');

    // Resizing on the grid: the dragged edge lands on it.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('g');
    await page.press('r');
    await page.drag(at(20, 20), at(100, 80));
    s = await scene(page);
    const r = s.elements[s.elements.length - 1];
    await page.press('v');
    await page.mouseClick(at(r.x + r.w / 2, r.y));
    await page.drag(at(r.x + r.w + 5, r.y + r.h / 2), at(r.x + r.w + 37, r.y + r.h / 2));
    s = await scene(page);
    const r2 = s.elements.find((e) => e.id === r.id);
    assert.equal((r2.x + r2.w) % 20, 0, `the right edge is on the grid: ${r2.x + r2.w}`);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the interface in Spanish, chosen in the menu', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('input[name="lang"][value="es"]');
    await page.waitFor('document.documentElement.lang === "es" && !!document.querySelector(".sk-canvas")');
    await page.waitFor('!!document.querySelector(\'.sk-toolbar button[aria-label="Rectángulo"]\')');
    assert.equal(await page.eval('document.getElementById("new").textContent.trim()'), 'Dibujo nuevo');
    assert.equal(await page.eval('document.querySelector(".sk-panel").getAttribute("aria-label")'), 'Estilo');
    assert.equal(await page.eval('document.getElementById("menu-button").title'), 'Menú');
    assert.equal(JSON.parse(await page.eval('localStorage.getItem("sketch.prefs")')).lang, 'es');
    // Every label, title and button text of the interface is in Spanish (keys and symbols aside).
    const english = await page.eval(`[...document.querySelectorAll('button, label, legend, h2, h3, [aria-label], [title]')]
      .flatMap((n) => [n.getAttribute('aria-label'), n.getAttribute('title'), n.children.length ? '' : n.textContent])
      .map((x) => (x || '').trim()).filter((x) => /\b(the|and|Select|Rectangle|Drawing|Undo|Save|Open|Export|Menu|Grid|Fill|Stroke)\b/.test(x))`);
    assert.deepEqual(english, [], `still in English: ${english.join(' | ')}`);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a drawing with 2,000 elements pans smoothly', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const els = [];
      for (let i = 0; i < 2000; i++) {
        const x = (i % 50) * 120;
        const y = Math.floor(i / 50) * 90;
        const type = ['rectangle', 'ellipse', 'diamond', 'arrow', 'text'][i % 5];
        const e = { id: 'e' + i, type, x, y, w: 100, h: 60, seed: i, stroke: '#1e1e1e', fill: i % 3 ? '#a5d8ff' : 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, fontSize: 20 };
        if (type === 'arrow') e.points = [{ x: 0, y: 0 }, { x: 100, y: 40 }];
        if (type === 'text') e.text = 'Text ' + i;
        els.push(e);
      }
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els }));
    })()`);
    await open(page);
    // At 100% (part of it visible) and fitting it all: average time per frame while panning.
    const frame = (zoomAll) => page.eval(`(async () => {
      const c = document.querySelector('.sk-canvas');
      if (${zoomAll}) document.querySelector('button[aria-label="Fit the whole drawing"]').click();
      else document.querySelector('button[aria-label="Reset to 100%"]').click();
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      await raf(); await raf();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) {
        c.dispatchEvent(new WheelEvent('wheel', { deltaX: 7, deltaY: 5, bubbles: true, cancelable: true }));
        await raf();
      }
      return (performance.now() - t0) / 20;
    })()`);
    const near = await frame(false);
    const all = await frame(true);
    console.log(`2,000 elements: ${near.toFixed(1)} ms per frame at 100%, ${all.toFixed(1)} ms fitting it all`);
    assert.ok(near < 60, `at 100%: ${near} ms`);
    assert.ok(all < 250, `all: ${all} ms`);
  } finally {
    await page.close();
  }
});

test('a drawing saved by an older version is kept', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`localStorage.setItem('sketch.actual', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: [{ id: 'old', type: 'rectangle', x: 0, y: 0, w: 50, h: 50 }] }))`);
    await open(page);
    await page.press('a', { ctrl: true });
    await page.press('ArrowRight');
    const s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.id), ['old']);
    assert.equal(await page.eval('localStorage.getItem("sketch.actual")'), null, 'the old key is removed');
  } finally {
    await page.close();
  }
});

test('opening an .excalidraw file from the computer', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const dir = await mkdtemp(join(tmpdir(), 'sketch-e2e-'));
    const file = join(dir, 'plan.excalidraw');
    await writeFile(file, JSON.stringify({
      type: 'excalidraw',
      elements: [
        { id: 'r', type: 'rectangle', x: 0, y: 0, width: 160, height: 80, strokeColor: '#1971c2', opacity: 100 },
        { id: 't', type: 'text', x: 10, y: 10, width: 60, height: 25, text: 'Database', containerId: 'r', fontSize: 20, opacity: 100 },
      ],
    }));
    const { root } = await page.send('DOM.getDocument', {});
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await page.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    await page.waitFor('document.querySelector("#status").textContent.includes("2 elements")');
    const s = await scene(page);
    assert.equal(s.elements[1].containerId, 'r');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('opens offline once it has loaded', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.eval('navigator.serviceWorker.ready.then(() => true)');
    await page.reload(); // the second load already goes through the service worker
    await page.waitFor('navigator.serviceWorker.controller !== null');
    serverDown = true;
    await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas")');
    assert.ok(await page.eval('document.fonts.check(\'24px "Sketch Hand"\')'), 'the font too');
    // Another page opened in the tab while online does not take the site's place offline.
    serverDown = false;
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.goto(`${base}icon.svg`);
    serverDown = true;
    await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.goto(`${base}?again`); // another address, so it does not come back from the page cache
    await page.waitFor('!!document.querySelector(".sk-canvas")');
  } finally {
    serverDown = false;
    await page.close();
  }
});

test('on a phone the bars stay on screen and the tools are a comfortable size', { skip }, async () => {
  const page = await browser.newPage({ width: 390, height: 844, mobile: true });
  try {
    await open(page);
    // No bar overflows the viewport (the toolbar scrolls inside its own box; it must not spill off the screen).
    const overflow = await page.eval('[...document.querySelectorAll(".sk-toolbar, .header, .sk-bottom")].map((e) => e.getBoundingClientRect()).some((r) => r.right > innerWidth + 1 || r.left < -1)');
    assert.equal(overflow, false, 'nothing spills off the screen');
    // Tool buttons are a comfortable ~40 px touch target (they scroll rather than shrink to fit).
    const size = await page.eval('(() => { const b = document.querySelector(".sk-toolbar .sk-btn"); const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()');
    assert.ok(size.w >= 40 && size.h >= 40, `tool targets are ~40px (got ${size.w}x${size.h})`);
    // The selected tool's name is shown (the toolbar scrolls, so the active tool stays identifiable).
    assert.ok(await page.eval('(() => { const n = document.querySelector(".sk-toolname"); return n && getComputedStyle(n).display !== "none" && n.textContent.length > 0; })()'), 'the selected tool name is visible');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the portable version opens with a double click and works offline', { skip }, async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'bsketch-portable-'));
  const file = join(dir, 'bsketch-portable.html');
  execFileSync(process.execPath, [join(ROOT, 'scripts/build-portable.mjs'), file]);
  const page = await browser.newPage();
  try {
    await page.goto(`file://${file}`);
    await page.waitFor('!!document.querySelector(".sk-canvas")');
    await page.waitFor('document.fonts.check(\'24px "Sketch Hand"\')');
    const at = await screen(page);
    await page.press('r');
    await page.drag(at(-100, -50), at(100, 50));
    await page.mouseClick(at(0, 0), { count: 2 });
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Offline');
    await page.press('Escape');
    const s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.type), ['rectangle', 'text']);
    assert.ok(await page.eval('document.fonts.check(\'24px "Sketch Hand"\')'), 'the font is inside');
    assert.deepEqual(page.requests.filter((u) => !/^(file|data|blob):/.test(u)), [], 'requests nothing outside');
    assert.deepEqual(page.errors, []);
    // Its CSP is the only one the desktop app has ("csp": null in tauri.conf.json): no network, no outside script.
    const csp = await page.eval('document.querySelector(\'meta[http-equiv="Content-Security-Policy"]\').content');
    for (const d of ["default-src 'none'", "connect-src 'none'", "require-trusted-types-for 'script'", "base-uri 'none'", "form-action 'none'"]) {
      assert.ok(csp.includes(d), `CSP has ${d}`);
    }
    assert.match(csp, /script-src 'sha256-[A-Za-z0-9+/=]+'(;|$)/, 'only the script it carries, by hash');
    assert.equal(await page.eval('fetch("https://example.com/").then(() => "sent", () => "blocked")'), 'blocked', 'a request is refused');
  } finally {
    await page.close();
  }
});

test('pictures, frames and the library', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    // A picture from the computer (the toolbar's button opens this input).
    const { root } = await page.send('DOM.getDocument', {});
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.sk-editor input[type=file][accept^="image/"]' });
    await page.send('DOM.setFileInputFiles', { nodeId, files: [join(ROOT, 'docs/images/banner.png')] });
    await page.waitFor('document.querySelector(".sk-sr[aria-live]").textContent.includes("image")');
    let s = await scene(page);
    const img = s.elements.find((e) => e.type === 'image');
    assert.ok(img && s.files[img.fileId].startsWith('data:image/png;base64,'), 'the picture is kept with the drawing');
    assert.ok(Math.abs(img.w / img.h - 2560 / 800) < 0.01, 'with its proportions');
    assert.ok(await page.eval('new Promise((r) => requestAnimationFrame(() => r(true)))'));

    // A frame around a box: moving the frame moves the box.
    await page.press('Escape');
    await page.press('r');
    await page.drag(at(260, 220), at(320, 270));
    await page.press('f');
    await page.drag(at(240, 200), at(380, 320));
    s = await scene(page);
    const frame = s.elements[0];
    assert.equal(frame.type, 'frame', 'frames go behind');
    assert.equal(frame.name, 'Frame 1');
    const box = s.elements.find((e) => e.type === 'rectangle');
    await page.press('v');
    await page.mouseClick(at(-450, 300));
    await page.drag(at(250, 200), at(250, 240)); // by its top border
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === box.id).y, box.y + 40, 'what is inside moves with the frame');
    // Rename it (double click on its border).
    await page.eval('window.prompt = () => "Login"');
    await page.mouseClick(at(240, 280), { count: 2 });
    s = await scene(page);
    assert.equal(s.elements[0].name, 'Login');

    // Exporting only a selected frame: its area, without its border.
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () {}');
    await page.mouseClick(at(240, 290));
    await page.click('#menu-button');
    await page.click('#only-selection');
    await page.click('#svg');
    const svg = await page.eval('window.__blobs[0].text()');
    const f = s.elements[0];
    assert.ok(svg.includes(`viewBox="${f.x} ${f.y} ${f.w} ${f.h}"`), svg.slice(0, 160));
    assert.ok(!svg.includes('Login'), 'without the frame\'s title');
    await page.press('Escape');

    // The library: keep the box, insert it again.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.mouseClick(at(-450, 300));
    await page.mouseClick(at(260, 280));
    await page.press('L', { shift: true });
    await page.waitFor('!document.querySelector(".sk-library").hidden');
    await page.click('.sk-library .sk-textbtn');
    await page.waitFor('document.querySelectorAll(".sk-libitem").length === 1');
    const before = (await scene(page)).elements.length;
    await page.click('.sk-libitem');
    s = await scene(page);
    assert.equal(s.elements.length, before + 1, 'the kept piece goes in as a copy');
    // It is kept in the browser: after a reload it is still there.
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas") && !document.getElementById("canvas").inert');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('L', { shift: true });
    await page.waitFor('document.querySelectorAll(".sk-libitem").length === 1');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('text to diagram: from the menu, by pasting text, and copying between tabs', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // From the menu: an example, the live count, Insert.
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.waitFor('document.getElementById("td-dialog").open');
    assert.equal(await page.eval('document.getElementById("td-insert").disabled'), true, 'nothing to insert yet');
    await page.click('.td-example', 'Mermaid');
    assert.match(await page.eval('document.getElementById("td-count").textContent'), /5 boxes, 4 arrows/);
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open');
    let s = await scene(page);
    assert.equal(s.elements.filter((e) => e.type === 'arrow').length, 4);
    assert.equal(s.elements[0].type, 'frame', 'the subgraph becomes a frame');
    assert.ok(s.elements.filter((e) => e.type === 'arrow').every((a) => a.startId && a.endId), 'attached');
    assert.ok(s.elements.some((e) => e.type === 'diamond'));

    // Pasting text on the canvas.
    const paste = (text) => page.eval(`(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', ${JSON.stringify(text)});
      document.querySelector('.sk-stage').focus();
      document.querySelector('.sk-editor').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return true;
    })()`);
    const before = s.elements.length;
    await paste('Home\n  Docs\n  Blog\n    Post');
    s = await scene(page);
    assert.equal(s.elements.length, before + 4 * 2 + 3, 'four boxes with their texts and three arrows');
    await paste('just a note');
    s = await scene(page);
    assert.ok(s.elements.some((e) => e.type === 'text' && e.text === 'just a note' && !e.containerId), 'one line stays text');

    // Copying a selection puts it on the clipboard; another tab pastes it.
    const copied = await page.eval(`(() => {
      const dt = new DataTransfer();
      document.querySelector('.sk-editor').dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
      return dt.getData('text/plain');
    })()`);
    assert.match(copied, /"bsketch-clipboard"/);
    const other = await browser.newPage();
    try {
      await open(other);
      await other.eval(`(() => {
        const dt = new DataTransfer();
        dt.setData('text/plain', ${JSON.stringify(copied)});
        document.querySelector('.sk-stage').focus();
        document.querySelector('.sk-editor').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        return true;
      })()`);
      const s2 = await scene(other);
      assert.ok(s2.elements.some((e) => e.type === 'text' && e.text === 'just a note'), 'pasted in the other tab');
      assert.deepEqual(other.errors, []);
    } finally {
      await other.close();
    }
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('quick diagrams: Ctrl+arrow keys chain the next shape; a template opens as a new drawing', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-300, -40), at(-160, 30));
    // Ctrl+→: the next box on the right, joined by an arrow, its text open.
    await page.press('ArrowRight', { ctrl: true });
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Second');
    await page.press('Escape');
    await page.press('ArrowDown', { ctrl: true });
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Third');
    await page.press('Escape');
    let s = await scene(page);
    const boxes = s.elements.filter((e) => e.type === 'rectangle');
    const arrows = s.elements.filter((e) => e.type === 'arrow');
    assert.equal(boxes.length, 3);
    assert.equal(arrows.length, 2);
    assert.ok(arrows.every((a) => a.startId && a.endId), 'attached at both ends');
    assert.ok(boxes[1].x > boxes[0].x + boxes[0].w && Math.abs(boxes[1].y - boxes[0].y) < 1, 'to the right');
    assert.ok(boxes[2].y > boxes[1].y + boxes[1].h && Math.abs(boxes[2].x - boxes[1].x) < 1, 'below');
    assert.deepEqual(s.elements.filter((e) => e.containerId).map((e) => e.text), ['Second', 'Third']);
    // From the first box again to the right: that place is taken, so it slides beside it.
    await page.press('v');
    await page.mouseClick(at(-230, -40));
    await page.press('ArrowRight', { ctrl: true });
    await page.press('Escape');
    s = await scene(page);
    const all = s.elements.filter((e) => e.type === 'rectangle');
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), 'no box on top of another');
    }
    // One undo removes the box and its arrow together.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.elements.filter((e) => e.type === 'rectangle').length, 3);
    assert.equal(s.elements.filter((e) => e.type === 'arrow').length, 2);

    // A template: a new drawing named after it.
    await page.click('#menu-button');
    await page.click('#templates button', 'Org chart');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2');
    s = await scene(page);
    assert.ok(s.elements.filter((e) => e.type === 'rectangle').length >= 8);
    const idx = JSON.parse(await page.eval('localStorage.getItem("sketch.drawings")'));
    assert.equal(idx.list.find((d) => d.id === idx.active).name, 'Org chart');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('animated arrows: chosen in the panel, moving on screen, still with reduced motion', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a');
    await page.click('[aria-label="Flow"] button', 'Animated');
    await page.drag(at(-150, 0), at(150, 0));
    let s = await scene(page);
    assert.equal(s.elements[0].animated, true, 'drawn animated');
    // The canvas changes on its own while it flows.
    const pixels = () => page.eval('(() => { const c = document.querySelector(".sk-canvas"); return c.toDataURL().length + ":" + c.toDataURL().slice(-200); })()');
    const a = await pixels();
    await new Promise((r) => setTimeout(r, 250));
    assert.notEqual(await pixels(), a, 'the dashes move');
    // With reduced motion, it stays still.
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.eval('window.dispatchEvent(new Event("resize")); true');
    await new Promise((r) => setTimeout(r, 200));
    const b = await pixels();
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(await pixels(), b, 'still for reduced motion');
    // Still: the property goes.
    await page.press('v');
    await page.mouseClick(at(0, 0));
    await page.click('[aria-label="Flow"] button', 'Still');
    s = await scene(page);
    assert.equal(s.elements[0].animated, undefined);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('export to .excalidraw from the menu, and open it again', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#templates button', 'Flowchart');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2');
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }');
    await page.click('#menu-button');
    await page.click('#excalidraw');
    const text = await page.eval('window.__blobs[0].text()');
    const data = JSON.parse(text);
    assert.equal(data.type, 'excalidraw');
    assert.equal(await page.eval('window.__name'), 'Flowchart.excalidraw');
    const arrows = data.elements.filter((e) => e.type === 'arrow');
    assert.ok(arrows.length >= 6 && arrows.every((a) => a.startBinding && a.endBinding), 'attached arrows');
    assert.ok(data.elements.some((e) => e.type === 'diamond'));
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('lock, search and more styles', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[Acción] --> B[Plan]\nB --> C[Acción final]');
    await page.click('#td-insert');
    // The diagram goes in on the dialog's close event, a moment after it closes: the text box empties then.
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('document.querySelector(".sk-stage").focus()');
    // Search: accents and case don't matter; Enter goes to the next match.
    await page.press('f', { ctrl: true });
    await page.waitFor('!document.querySelector(".sk-search").hidden');
    await page.fill('.sk-searchinput', 'ACCION');
    assert.equal(await page.eval('document.querySelector(".sk-searchcount").textContent'), '1 of 2');
    await page.eval('document.querySelector(".sk-searchinput").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); true');
    assert.equal(await page.eval('document.querySelector(".sk-searchcount").textContent'), '2 of 2');
    let s = await scene(page);
    const second = s.elements.find((e) => e.text === 'Acción final').containerId;
    assert.match(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), /rectangle/);
    await page.eval('document.querySelector(".sk-searchinput").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
    assert.equal(await page.eval('document.querySelector(".sk-search").hidden'), true);
    // Styles on the selected box: dotted, cross-hatch, round corners.
    await page.click('[aria-label="Line style"] button', 'Dotted');
    await page.click('[aria-label="Fill style"] button', 'Cross-hatch');
    await page.click('[aria-label="Corners"] button', 'Round');
    s = await scene(page);
    const box = s.elements.find((e) => e.id === second);
    assert.deepEqual([box.dotted, box.dashed, box.fillStyle, box.rounded], [true, true, 'cross-hatch', true]);
    // Lock it: it can't be selected any more, Ctrl+A skips it; Unlock all brings it back.
    await page.press('L', { ctrl: true, shift: true });
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === second).locked, true);
    await page.press('a', { ctrl: true });
    assert.match(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), /Selected: 4 elements/, 'two boxes and two arrows, not the locked one');
    assert.equal(await page.eval('document.querySelector("[aria-label=\\"Unlock all\\"]").hidden'), false);
    await page.click('[aria-label="Unlock all"]');
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === second).locked, undefined);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('frames clip what lies on them, on screen', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('f');
    await page.drag(at(-200, -120), at(100, 120));
    // A solid box whose right part sticks out of the frame.
    await page.press('r');
    await page.click('.sk-row[data-prop="fill"] .sk-swatch[data-color="#a5d8ff"]');
    await page.click('[aria-label="Fill style"] button', 'Solid');
    await page.drag(at(0, -30), at(180, 30));
    await page.press('Escape');
    await page.press('v');
    await page.mouseClick(at(-400, 300));
    await new Promise((r) => setTimeout(r, 300));
    // A pixel of the box inside the frame is blue; one outside the frame's border is the background.
    const px = (x, y) => page.eval(`(() => { const c = document.querySelector('.sk-canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const p = c.getContext('2d').getImageData(Math.round((r.width / 2 + ${x}) * k), Math.round((r.height / 2 + ${y}) * k), 1, 1).data; return [p[0], p[1], p[2]]; })()`);
    const inside = await px(60, 0);
    const outside = await px(150, 0);
    assert.ok(inside[2] > 200 && inside[0] < 200, `inside the frame the box shows: ${inside}`);
    assert.deepEqual(outside, [255, 255, 255], `outside the frame it is cut: ${outside}`);
    // Moving the frame carries the box.
    const before = (await scene(page)).elements.find((e) => e.type === 'rectangle').x;
    await page.drag(at(-200, -60), at(-150, -60));
    const after = (await scene(page)).elements.find((e) => e.type === 'rectangle').x;
    assert.equal(after, before + 50);
    // (Reading pixels back makes Chrome suggest willReadFrequently: that note comes from this test, not the page.)
    assert.deepEqual(page.errors.filter((e) => !e.includes('willReadFrequently')), []);
  } finally {
    await page.close();
  }
});

test('presentation mode: frames one by one, the laser changes nothing, Escape puts things back', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // Two frames side by side, each with a box; the second one written first, so reading order matters.
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nB[Two] --> A[One]\nsubgraph S2 [Second]\nA\nend\nsubgraph S1 [First]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('Escape');
    const before = await scene(page);
    const zoom0 = await page.eval('document.querySelector(".sk-zoomlabel").textContent');
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    assert.equal(await page.eval('document.querySelector(".sk-slidecount").textContent'), '1 / 2');
    assert.equal(await page.eval('getComputedStyle(document.querySelector(".sk-toolbar")).display'), 'none', 'the toolbar is hidden');
    // The laser: dragging over the slide draws and changes nothing.
    const at = await screen(page);
    await page.drag(at(-100, 0), at(100, 40));
    assert.deepEqual((await scene(page)).elements, before.elements, 'nothing changed');
    await page.press('ArrowRight');
    assert.equal(await page.eval('document.querySelector(".sk-slidecount").textContent'), '2 / 2');
    await page.press('ArrowRight');
    assert.equal(await page.eval('document.querySelector(".sk-slidecount").textContent'), '2 / 2', 'it stops at the last');
    await page.press('ArrowLeft');
    assert.equal(await page.eval('document.querySelector(".sk-slidecount").textContent'), '1 / 2');
    await page.press('Escape');
    assert.equal(await page.eval('document.querySelector(".sk-editor").classList.contains("sk-presenting")'), false);
    assert.equal(await page.eval('document.querySelector(".sk-zoomlabel").textContent'), zoom0, 'the view is put back');
    // Without frames, the whole drawing is one slide.
    await page.press('a', { ctrl: true });
    await page.press('Delete');
    await page.press('r');
    await page.drag(at(-50, -20), at(50, 20));
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    assert.equal(await page.eval('document.querySelector(".sk-slidecount").textContent'), '1 / 1');
    await page.click('.sk-present [aria-label="End the presentation"]');
    assert.equal(await page.eval('document.querySelector(".sk-editor").classList.contains("sk-presenting")'), false);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('presenting with the pen: ink stays on the slide until cleared, and never goes into the drawing', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.press('r');
    await page.drag(at(-60, -60), at(60, -20));
    await page.press('Escape');
    const before = await scene(page);
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    const pressed = (label) => page.eval(`document.querySelector('.sk-present [aria-label^="${label}"]').getAttribute('aria-pressed')`);
    assert.equal(await pressed('Laser pointer'), 'true', 'the laser by default');
    // The canvas is painted on the next frame: wait for two before reading it.
    const px = (x, y) => page.eval(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { const c = document.querySelector('.sk-canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const p = c.getContext('2d').getImageData(Math.round((r.width / 2 + ${x}) * k), Math.round((r.height / 2 + ${y}) * k), 1, 1).data; done([p[0], p[1], p[2]]); })))`);
    const red = ([r, g, b]) => r > 180 && g < 110 && b < 110;
    // P: the pen. A stroke stays (the laser would fade).
    await page.press('p');
    assert.equal(await pressed('Pen'), 'true');
    const at2 = await screen(page);
    await page.drag(at2(-80, 80), at2(80, 80));
    await new Promise((r) => setTimeout(r, 1200)); // longer than the laser lasts
    assert.ok(red(await px(0, 80)), `the ink is still there: ${await px(0, 80)}`);
    assert.deepEqual((await scene(page)).elements, before.elements, 'the drawing did not change');
    // C clears it; the button does too.
    await page.press('c');
    assert.ok(!red(await px(0, 80)), 'cleared');
    await page.drag(at2(-80, 80), at2(80, 80));
    assert.ok(red(await px(0, 80)));
    await page.click('.sk-present [aria-label="Clear the drawing on this slide"]');
    assert.ok(!red(await px(0, 80)), 'cleared with the button');
    // Ink left on the slide goes when the presentation ends.
    await page.drag(at2(-80, 80), at2(80, 80));
    await page.press('l');
    assert.equal(await pressed('Laser pointer'), 'true');
    await page.press('Escape');
    assert.deepEqual((await scene(page)).elements, before.elements, 'nothing went into the drawing');
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    assert.ok(!red(await px(0, 80)), 'a new presentation starts clean');
    await page.press('Escape');
    assert.deepEqual(page.errors.filter((e) => !e.includes('willReadFrequently')), []);
  } finally {
    await page.close();
  }
});

test('bend an arrow by dragging its middle; back near the line it is straight again', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a');
    await page.drag(at(-150, 0), at(150, 0));
    // The arrow is selected: drag the handle in its middle down.
    await page.drag(at(0, 0), at(0, 80));
    let s = await scene(page);
    let arrow = s.elements[0];
    assert.equal(arrow.route, 'curve');
    const ends = [arrow.x + arrow.points[0].x, arrow.x + arrow.points[1].x];
    const mid = { x: (ends[0] + ends[1]) / 2, y: arrow.y };
    // The curve's middle sits where it was dropped (80 px below, at 100%).
    const zoom = parseFloat(await page.eval('document.querySelector(".sk-zoomlabel").textContent')) / 100;
    const k = arrow.bend ?? 0.25;
    const len = Math.abs(ends[1] - ends[0]);
    assert.ok(Math.abs(k * len / 2 - 80 / zoom) < 3, `bent through the pointer: ${k * len / 2} vs ${80 / zoom}`);
    // Undo puts it straight; redo bends it again.
    await page.press('z', { ctrl: true });
    s = await scene(page);
    assert.equal(s.elements[0].route, undefined);
    await page.press('y', { ctrl: true });
    // Dragging the middle back onto the line makes it straight.
    await page.press('a', { ctrl: true });
    await page.drag(at(0, 80), at(0, 1));
    s = await scene(page);
    arrow = s.elements[0];
    assert.equal(arrow.route, undefined, `straight again: ${JSON.stringify({ route: arrow.route, bend: arrow.bend })}`);
    assert.equal(mid.y, arrow.y);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

for (const [lang, newDrawing, style] of [['fr', 'Nouveau dessin', 'Style'], ['pt', 'Novo desenho', 'Estilo'], ['de', 'Neue Zeichnung', 'Stil'], ['it', 'Nuovo disegno', 'Stile'], ['zh', '新建绘图', '样式'], ['ja', '新しい図', 'スタイル']]) {
  test(`the interface in ${lang}, chosen in the menu`, { skip }, async () => {
    const page = await browser.newPage();
    try {
      await open(page);
      await page.click('#menu-button');
      await page.click(`input[name="lang"][value="${lang}"]`);
      await page.waitFor(`document.documentElement.lang === "${lang}" && !!document.querySelector(".sk-canvas")`);
      assert.equal(await page.eval('document.getElementById("new").textContent.trim()'), newDrawing);
      assert.equal(await page.eval('document.querySelector(".sk-panel").getAttribute("aria-label")'), style);
      // No English left (words that are the same in these languages, like "Rectangle" or "Menu", aside).
      // (Drawing names are the user's, not the interface's.)
      const english = await page.eval(`[...document.querySelectorAll('button, label, legend, h2, h3, [aria-label], [title]')].filter((n) => !n.closest('#drawings'))
        .flatMap((n) => [n.getAttribute('aria-label'), n.getAttribute('title'), n.children.length ? '' : n.textContent])
        .map((x) => (x || '').trim()).filter((x) => /\\b(the|and|Select|Drawing|Undo|Save|Open|Export|Grid|Fill|Stroke)\\b/.test(x))`);
      assert.deepEqual(english, [], `still in English: ${english.join(' | ')}`);
      // A template comes in the same language.
      await page.click('#menu-button');
      await page.waitFor('document.getElementById("menu").open');
      const names = await page.eval('[...document.querySelectorAll("#templates button")].map((b) => b.textContent).join("|")');
      assert.ok(!/Flowchart|Org chart|Mind map/.test(names), `templates translated: ${names}`);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  });
}

test('speaker notes: written in the frame panel, shown with N while presenting; a timer runs', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('f');
    await page.drag(at(-200, -120), at(200, 120));
    // The new frame is selected: its panel shows; write notes and leave the field.
    await page.waitFor('!document.querySelector(".sk-framepanel").hidden');
    await page.fill('.sk-framenotes', 'Welcome everyone.\nThen the plan.');
    await page.eval('document.querySelector(".sk-framenotes").dispatchEvent(new Event("change")); true');
    let s = await scene(page);
    assert.equal(s.elements[0].notes, 'Welcome everyone.\nThen the plan.');
    // Undo takes them away in one step; redo brings them back.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('z', { ctrl: true });
    assert.equal((await scene(page)).elements[0].notes, undefined);
    await page.press('y', { ctrl: true });
    // Presenting: the notes are hidden until N.
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    assert.equal(await page.eval('document.querySelector(".sk-notesview").hidden'), true);
    await page.press('n');
    assert.equal(await page.eval('document.querySelector(".sk-notesview").hidden'), false);
    assert.equal(await page.eval('document.querySelector(".sk-notesview").textContent'), 'Welcome everyone.\nThen the plan.');
    assert.equal(await page.eval('getComputedStyle(document.querySelector(".sk-notesview")).display'), 'block');
    await new Promise((r) => setTimeout(r, 1200));
    assert.match(await page.eval('document.querySelector(".sk-timer").textContent'), /^0:0[1-9]$/, 'the timer runs');
    await page.press('Escape');
    assert.equal(await page.eval('document.querySelector(".sk-notesview").hidden'), true, 'hidden again after');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('PDF from the menu: one page per frame, in reading order', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[One] --> B[Two]\nsubgraph S1 [First]\nA\nend\nsubgraph S2 [Second]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('window.__blobs.length === 1', 20000);
    const b64 = await page.eval('window.__blobs[0].arrayBuffer().then((a) => { let s = ""; const u = new Uint8Array(a); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); })');
    const pdf = Buffer.from(b64, 'base64');
    const s = pdf.toString('latin1');
    assert.ok(s.startsWith('%PDF-1.4'));
    assert.match(s, /\/Count 2 /, 'two frames, two pages');
    assert.equal((s.match(/\/Subtype \/Image/g) || []).length, 2);
    assert.match(await page.eval('window.__name'), /\.pdf$/);
    if (process.env.PDF_OUT) (await import('node:fs')).writeFileSync(process.env.PDF_OUT, pdf);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('PDF export: the progress dialog can be cancelled, and nothing is downloaded', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[One] --> B[Two]\nsubgraph S1 [First]\nA\nend\nsubgraph S2 [Second]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    // Capture any download, and slow the per-page yield so there is time to click Cancel between pages.
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => raf(() => setTimeout(cb, 200));');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('document.getElementById("pdf-dialog").open');
    await page.click('#pdf-cancel');
    await page.waitFor('!document.getElementById("pdf-dialog").open', 20000);
    assert.equal(await page.eval('window.__blobs.length'), 0, 'a cancelled export downloads nothing');
    assert.match(await page.eval('document.getElementById("status").textContent'), /cancel/i);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('PDF export: Esc keeps the modal up until the in-flight render settles, then a new export works', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[One] --> B[Two]\nsubgraph S1 [First]\nA\nend\nsubgraph S2 [Second]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => raf(() => setTimeout(cb, 200));');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('document.getElementById("pdf-dialog").open');
    await page.press('Escape');
    // preventDefault on the dialog's cancel keeps the modal open while a render is still awaiting, so Esc can't
    // close it out from under the run (which is why no second export can slip in and reset the cancellation).
    assert.equal(await page.eval('document.getElementById("pdf-dialog").open'), true, 'Esc does not close the modal mid-render');
    await page.waitFor('!document.getElementById("pdf-dialog").open', 20000);
    assert.equal(await page.eval('window.__blobs.length'), 0, 'the cancelled run downloaded nothing');
    assert.match(await page.eval('document.getElementById("status").textContent'), /cancel/i);
    // The run cleared its in-flight guard, so a fresh export works and downloads (no stuck state, no double-close).
    await page.eval('window.__blobs = [];');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('window.__blobs.length === 1', 20000);
    await page.waitFor('!document.getElementById("pdf-dialog").open', 20000);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('PDF export: a throw during setup leaves no stuck in-flight guard, so a later export works', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[One] --> B[Two]\nsubgraph S1 [First]\nA\nend\nsubgraph S2 [Second]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; };');
    // Make showModal throw synchronously during setup; the re-entry guard must still clear so a later export works.
    await page.eval('window.__realShowModal = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { if (this.id === "pdf-dialog") throw new Error("boom"); return window.__realShowModal.apply(this, arguments); };');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('/could not make the PDF/.test(document.getElementById("status").textContent)', 20000);
    assert.equal(await page.eval('window.__blobs.length'), 0, 'the failed setup downloaded nothing');
    assert.equal(await page.eval('document.getElementById("pdf-dialog").open'), false, 'no dialog was left open');
    // Restore showModal: a fresh export must succeed (the guard was not left stuck).
    await page.eval('HTMLDialogElement.prototype.showModal = window.__realShowModal;');
    await page.click('#menu-button');
    await page.click('#pdf');
    await page.waitFor('window.__blobs.length === 1', 20000);
    await page.waitFor('!document.getElementById("pdf-dialog").open', 20000);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('elbow arrows go around the shapes in the way, and follow when they move', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-300, -30), at(-200, 30));
    await page.press('r');
    await page.drag(at(200, -30), at(300, 30));
    await page.press('r');
    await page.drag(at(-30, -150), at(30, 150)); // a wall between them
    await page.press('a');
    await page.click('[aria-label="Route"] button', 'Elbow');
    await page.drag(at(-250, 0), at(250, 0));
    const s = await scene(page);
    const arrow = s.elements.find((e) => e.type === 'arrow');
    assert.ok(arrow.startId && arrow.endId, 'bound at both ends');
    const pts = await page.eval(`import('./js/scene.js').then((E) => {
      const els = E.syncBindings(${JSON.stringify(s.elements)});
      return E.routePoints(els.find((e) => e.type === 'arrow'));
    })`);
    assert.ok(pts.length > 2, `it bends: ${JSON.stringify(pts)}`);
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, 'right angles only');
    assert.ok(pts.every((p, i) => !i || Math.max(p.y, pts[i - 1].y) < -150 || Math.min(p.y, pts[i - 1].y) > 150
      || Math.max(p.x, pts[i - 1].x) < -30 || Math.min(p.x, pts[i - 1].x) > 30), 'not through the wall');
    if (process.env.SHOT_OUT) {
      const png = await page.eval('new Promise((r) => document.querySelector(".sk-canvas").toBlob((b) => b.arrayBuffer().then((a) => { let s = ""; const u = new Uint8Array(a); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); r(btoa(s)); })))');
      (await import('node:fs')).writeFileSync(process.env.SHOT_OUT, Buffer.from(png, 'base64'));
    }
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('help: from the menu or with "?", every shortcut, in the chosen language', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.click('#menu-button');
    await page.click('#help');
    await page.waitFor('document.getElementById("help-dialog").open');
    assert.ok(await page.eval('document.querySelectorAll("#help-dialog tbody tr").length') >= 40, 'every shortcut');
    assert.equal(await page.eval('document.activeElement.className'), 'drawer-close');
    await page.press('Escape');
    await page.waitFor('!document.getElementById("help-dialog").open');
    // "?" opens it, but not while typing.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('?', { shift: true });
    await page.waitFor('document.getElementById("help-dialog").open');
    await page.press('Escape');
    await page.waitFor('!document.getElementById("help-dialog").open');
    // In Spanish, nothing of it is left in English (key letters and symbols aside).
    await page.click('#menu-button');
    await page.click('input[name="lang"][value="es"]');
    await page.waitFor('document.documentElement.lang === "es" && !!document.querySelector(".sk-canvas")');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('?', { shift: true });
    await page.waitFor('document.getElementById("help-dialog").open');
    assert.equal(await page.eval('document.getElementById("help-title").textContent'), 'Ayuda');
    const english = await page.eval(`[...document.querySelectorAll('#help-dialog li, #help-dialog td, #help-dialog caption, #help-dialog h3, #help-dialog kbd')]
      .map((n) => n.textContent.trim()).filter((x) => /\\b(the|and|Select|Undo|Save|Shift|Space|Enter|Del|Help|Copy|Paste)\\b/.test(x))`);
    assert.deepEqual(english, [], `still in English: ${english.join(' | ')}`);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P25: a big drawing (10,000 elements and 20 big pictures) stays usable. The budgets are generous (CI machines are
// slow); the times are printed so a change can be compared.
test('10,000 elements and big pictures: open, pan, select, move, undo, export', { skip, timeout: 240000 }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const ms = {};
    const t0 = Date.now();
    // The file: shapes, arrows and texts in a grid, and 20 photos of 2560×1920.
    const size = await page.eval(`(async () => {
      const els = [];
      const files = {};
      const c = document.createElement('canvas');
      c.width = 2560; c.height = 1920;
      const g = c.getContext('2d');
      for (let p = 0; p < 20; p++) {
        const img = g.createImageData(2560, 1920);
        for (let i = 0; i < img.data.length; i += 4) { const x = (i >> 2) % 2560; const y = (i >> 2) / 2560; img.data[i] = (x / 10 + p * 31) & 255; img.data[i + 1] = (y / 8) & 255; img.data[i + 2] = 128 + Math.sin(x / 40 + y / 60) * 60 + Math.random() * 40; img.data[i + 3] = 255; }
        g.putImageData(img, 0, 0);
        files['pic' + p] = c.toDataURL('image/jpeg', 0.85);
        els.push({ id: 'img' + p, type: 'image', x: (p % 5) * 700, y: -2000 + Math.floor(p / 5) * 500, w: 640, h: 480, seed: p, fileId: 'pic' + p });
      }
      for (let i = 0; els.length < 10000; i++) {
        const x = (i % 100) * 120;
        const y = Math.floor(i / 100) * 90;
        const type = ['rectangle', 'ellipse', 'diamond', 'arrow', 'text', 'draw', 'line'][i % 7];
        const e = { id: 'e' + i, type, x, y, w: 100, h: 60, seed: i, fill: i % 3 ? '#a5d8ff' : 'transparent' };
        if (type === 'arrow' || type === 'line') e.points = [{ x: 0, y: 0 }, { x: 100, y: 40 }];
        if (type === 'draw') e.points = Array.from({ length: 30 }, (_, k) => ({ x: k * 3, y: Math.sin(k / 3) * 20 }));
        if (type === 'text') e.text = 'Text ' + i;
        if (type === 'arrow' && i % 2) { e.startId = 'e' + (i - 3); e.endId = 'e' + (i + 1); e.route = 'elbow'; }
        els.push(e);
      }
      window.__file = new File([JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els, files })], 'big.sketch');
      return window.__file.size;
    })()`);
    ms.make = Date.now() - t0;
    // Open it.
    let t = Date.now();
    await page.eval('(() => { const dt = new DataTransfer(); dt.items.add(window.__file); const f = document.getElementById("file"); f.files = dt.files; f.dispatchEvent(new Event("change")); })()');
    await page.waitFor('/big\\.sketch/.test(document.getElementById("status").textContent) && !document.getElementById("canvas").inert', 120000);
    assert.match(await page.eval('document.getElementById("status").textContent'), /10,?000 elements/);
    ms.open = Date.now() - t;
    // Panning: average time per frame at 100% and with all of it in view.
    const frame = (zoomAll) => page.eval(`(async () => {
      const c = document.querySelector('.sk-canvas');
      document.querySelector(${zoomAll} ? 'button[aria-label="Fit the whole drawing"]' : 'button[aria-label="Reset to 100%"]').click();
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      await raf(); await raf();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) {
        c.dispatchEvent(new WheelEvent('wheel', { deltaX: 7, deltaY: 5, bubbles: true, cancelable: true }));
        await raf();
      }
      return (performance.now() - t0) / 20;
    })()`);
    ms.pan100 = await frame(false);
    ms.panAll = await frame(true);
    // Select everything, move it with an arrow key, undo.
    await page.eval('document.querySelector(".sk-stage").focus()');
    const timed = (expr) => page.eval(`(async () => { const t0 = performance.now(); ${expr}; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t0; })()`);
    // Key presses through a helper defined in the page, called with fixed text (no code built from values).
    await page.eval('window.__key = (key, mods = {}) => document.querySelector(".sk-editor").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods }))');
    ms.selectAll = await timed('__key("a", { ctrlKey: true })');
    ms.move = await timed('__key("ArrowRight")');
    ms.undo = await timed('__key("z", { ctrlKey: true })');
    // Exports.
    await page.eval('window.__blobs = []; URL.createObjectURL = (b) => { window.__blobs.push(b); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () {}');
    await page.eval('__key("Escape")');
    for (const [name, id] of [['svg', 'svg'], ['png', 'png']]) {
      t = Date.now();
      const n = await page.eval('window.__blobs.length');
      await page.eval(id === 'svg' ? 'document.getElementById("svg").click()' : 'document.getElementById("png").click()');
      await page.waitFor(`window.__blobs.length > ${Number(n)}`, 120000);
      ms[name] = Date.now() - t;
    }
    const out = Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, Math.round(v)]));
    console.log(`10,000 elements, ${(size / 1e6).toFixed(1)} MB file: ${JSON.stringify(out)}`);
    if (process.env.PERF_OUT) await writeFile(process.env.PERF_OUT, JSON.stringify(out));
    assert.ok(ms.open < 30000, `open: ${ms.open} ms`);
    assert.ok(ms.pan100 < 100, `pan at 100%: ${ms.pan100} ms`);
    assert.ok(ms.panAll < 1000, `pan all: ${ms.panAll} ms`);
    assert.ok(ms.move < 2000 && ms.undo < 2000 && ms.selectAll < 2000, 'editing');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a drawing that stopped the page while being shown is not opened again on the next start', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // As if the page had crashed while painting the open drawing: its id is still marked as being shown. (Set from
    // another page of the site, since leaving bsketch normally takes the mark away.)
    const before = await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).active');
    await page.goto(`${base}icon.svg`);
    await page.eval(`localStorage.setItem("sketch.showing", ${JSON.stringify(before)})`);
    await page.goto(base);
    await page.waitFor('!!document.querySelector(".sk-canvas") && !document.getElementById("canvas").inert');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2');
    assert.notEqual(await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).active'), before, 'a new drawing is open');
    assert.match(await page.eval('document.getElementById("status").textContent'), /could not be shown/);
    await page.waitFor('localStorage.getItem("sketch.showing") === null', 5000);
    // An ordinary start leaves nothing behind: a reload does not spawn another drawing.
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas") && !document.getElementById("canvas").inert');
    assert.equal(await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).list.length'), 2, 'a reload adds no drawing');
    // Reloading before the first paint is not a crash either: pagehide clears the "showing" mark on any reload, so
    // a drawing marked as being shown, then reloaded, is not reopened as a crash. (Set the mark from this page, so
    // this page's pagehide is the one that clears it — unlike the crash case above, set from another page.)
    await page.eval('localStorage.setItem("sketch.showing", JSON.parse(localStorage.getItem("sketch.drawings")).active)');
    await page.reload();
    await page.waitFor('!!document.querySelector(".sk-canvas") && !document.getElementById("canvas").inert');
    assert.equal(await page.eval('localStorage.getItem("sketch.showing")'), null, 'the reload cleared the showing mark (pagehide)');
    assert.equal(await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).list.length'), 2, 'still no extra drawing');
    // (The picture page's favicon.ico isn't there: that 404 isn't bsketch's.)
    assert.deepEqual(page.errors.filter((e) => !/status of 404/.test(e)), []);
  } finally {
    await page.close();
  }
});

// --- P30: fixes from the Codex audit (2026-12-07) ---

// Opens a drawing made in the page (a .sketch file with these elements) as a new drawing.
async function openMade(page, elementsJs, name = 'made.sketch') {
  await page.eval(`(() => {
    const elements = ${elementsJs};
    const file = new File([JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements })], ${JSON.stringify(name)});
    const dt = new DataTransfer(); dt.items.add(file);
    const f = document.getElementById('file'); f.files = dt.files; f.dispatchEvent(new Event('change'));
  })()`);
  await page.waitFor(`document.getElementById("status").textContent.includes(${JSON.stringify(name)}) && !document.getElementById("canvas").inert`, 60000);
}
const statusText = (page) => page.eval('document.getElementById("status").textContent');

test('the format\'s limits: a change that would pass them is not done, with a notice', { skip, timeout: 120000 }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // 19,999 elements: one more fits, two don't; duplicating them all doesn't.
    await openMade(page, `Array.from({ length: 19999 }, (_, i) => ({ id: 'e' + i, type: 'rectangle', x: (i % 200) * 20, y: Math.floor(i / 200) * 20, w: 10, h: 10, seed: i }))`);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a', { ctrl: true });
    await page.press('d', { ctrl: true });
    assert.match(await statusText(page), /go past what a drawing can hold/);
    assert.equal((await scene(page)).elements.length, 19999, 'duplicating everything was not done');
    await page.press('Escape');
    await page.press('r');
    await page.drag(at(-300, -300), at(-250, -250));
    assert.equal((await scene(page)).elements.length, 20000, 'the 20,000th fits');
    await page.eval('document.getElementById("status").textContent = ""');
    await page.press('r');
    await page.drag(at(-300, -200), at(-250, -150));
    assert.match(await statusText(page), /go past what a drawing can hold/);
    assert.equal((await scene(page)).elements.length, 20000, 'the 20,001st is not');
    await page.press('z', { ctrl: true });
    assert.equal((await scene(page)).elements.length, 19999, 'undo still goes back one step');

    // A pencil stroke stops at 5,000 points.
    await page.click('#menu-button');
    await page.click('#new');
    await page.waitFor('!document.getElementById("canvas").inert && JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 3');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('p');
    // 5,200 moves sent by the page itself (through the DevTools protocol each one waits for a frame).
    const a = at(-200, 0);
    await page.eval(`(() => {
      const c = document.querySelector('.sk-canvas');
      const ev = (type, i, buttons) => c.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, clientX: ${a.x} + (i % 400), clientY: ${a.y} + Math.floor(i / 400), bubbles: true, cancelable: true }));
      ev('pointerdown', 0, 1);
      for (let i = 1; i <= 5200; i++) ev('pointermove', i, 1);
      ev('pointerup', 5200, 0);
      return true;
    })()`);
    assert.match(await statusText(page), /go past what a drawing can hold/, 'the stroke says it is full');
    const stroke = (await scene(page)).elements.find((e) => e.type === 'draw');
    assert.ok(stroke, 'the stroke is kept');
    assert.ok(stroke.points.length <= 5000 && stroke.points.length > 4000, `points: ${stroke.points.length}`);

    // A text holds at most 10,000 characters.
    await page.press('t');
    await page.mouseClick(at(0, 150));
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.send('Input.insertText', { text: 'x'.repeat(10050) });
    await page.press('Escape');
    const text = (await scene(page)).elements.find((e) => e.type === 'text');
    assert.equal(text.text.length, 10000);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a save that fails keeps the change, says so and stays on the drawing until it is saved', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.click('#menu-button');
    await page.click('#new');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2 && !document.getElementById("menu").open && !document.getElementById("canvas").inert');
    const second = await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).active');
    // From now on the browser's storage refuses every write (a full disk, say).
    await page.eval(`(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); }; return true; })()`);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-50, -50), at(50, 50));
    await page.waitFor('document.getElementById("status").textContent.includes("Could not save")', 5000);
    // Going to the other drawing: not done, the change would be lost.
    await page.click('#menu-button');
    await page.eval('document.getElementById("status").textContent = ""');
    await page.click('.drawing-item', 'Drawing 1');
    await page.waitFor('document.getElementById("status").textContent.includes("Could not save")', 5000);
    assert.equal(await page.eval('JSON.parse(localStorage.getItem("sketch.drawings")).active'), second, 'still on the drawing that is not saved');
    assert.equal(await page.eval('!!document.querySelector(\'.drawing-item[aria-current="true"]\')?.textContent.includes("Drawing 2")'), true);
    assert.equal(JSON.parse(await stored(page, second)).elements.length, 0, 'nothing stored yet');
    // The storage works again: the change is saved, then the other drawing opens.
    await page.eval('(() => { IDBObjectStore.prototype.put = window.__put; return true; })()');
    await page.click('.drawing-item', 'Drawing 1');
    await page.waitFor(`JSON.parse(localStorage.getItem("sketch.drawings")).active !== ${JSON.stringify(second)}`);
    assert.deepEqual(JSON.parse(await stored(page, second)).elements.map((e) => e.type), ['rectangle'], 'the change was kept');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('two tabs on the same drawing: neither overwrites the other, the later change is kept as a conflict copy', { skip }, async () => {
  const a = await browser.newPage();
  let b = null;
  try {
    await open(a);
    b = await a.newTab();
    await open(b);
    const id = await a.eval('JSON.parse(localStorage.getItem("sketch.drawings")).active');
    const atA = await screen(a);
    const atB = await screen(b);
    // A background tab gets no frames and slow timers: each tab is brought to the front before it is used.
    const front = async (p) => { await p.send('Page.bringToFront'); await p.eval('document.querySelector(".sk-stage").focus()'); };
    const types = async (p, drawing) => JSON.parse(await stored(p, drawing)).elements.map((e) => e.type).join();
    // B draws a box and saves it.
    await front(b);
    await b.eval('document.querySelector(".sk-stage").focus()');
    await b.press('r');
    await b.drag(atB(-200, -50), atB(-100, 50));
    await new Promise((r) => setTimeout(r, 600));
    assert.deepEqual(JSON.parse(await stored(b, id)).elements.map((e) => e.type), ['rectangle']);
    // A, still showing the drawing as it was, draws an ellipse: B's box is not overwritten.
    await front(a);
    await a.eval('document.querySelector(".sk-stage").focus()');
    await a.press('o');
    await a.drag(atA(100, -50), atA(200, 50));
    // What is stored, not the notice: it goes after 3.5 s, and a slow runner can take longer than that to save.
    await a.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 2', 15000);
    assert.deepEqual(JSON.parse(await stored(a, id)).elements.map((e) => e.type), ['rectangle'], 'B\'s version is where it was');
    const list = await a.eval('JSON.parse(localStorage.getItem("sketch.drawings")).list');
    assert.equal(list.length, 2);
    const copy = list.find((d) => d.id !== id);
    assert.match(copy.name, /conflict copy/);
    assert.deepEqual(JSON.parse(await stored(a, copy.id)).elements.map((e) => e.type), ['ellipse'], 'A\'s version is the copy');
    // The persistent save-state indicator shows the conflict, and the copy is marked in the drawings list.
    assert.equal(await a.eval('document.getElementById("save-state").dataset.state'), 'conflict');
    assert.match(await a.eval(`(() => { const el = document.querySelector('.drawing-conflict'); return el ? el.textContent : ''; })()`), /conflict copy/);
    // Save state is per drawing, not global: opening the original (not the copy) must not keep reading "conflict".
    await a.eval(`[...document.querySelectorAll('#drawings button')].find((btn) => !btn.classList.contains('drawing-conflict') && btn.getAttribute('aria-current') !== 'true').click()`);
    assert.equal(await a.waitFor('document.getElementById("save-state").dataset.state === "saved" ? "saved" : false', 10000), 'saved', 'the original shows Saved, not the copy\'s conflict');
    // Back to the copy to continue the rest of the test.
    await a.eval(`[...document.querySelectorAll('#drawings button.drawing-conflict')][0].click()`);
    await a.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).active !== ' + JSON.stringify(id));
    await a.eval('document.querySelector(".sk-stage").focus()');
    // A goes on in its copy, B in the original: no more copies.
    await a.press('r');
    await a.drag(atA(100, 100), atA(200, 150));
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(await types(a, copy.id), 'ellipse,rectangle');
    await front(b);
    await b.press('r');
    await b.drag(atB(-200, 100), atB(-100, 150));
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(await types(b, id), 'rectangle,rectangle');
    assert.equal((await a.eval('JSON.parse(localStorage.getItem("sketch.drawings")).list')).length, 2);
    // The same change saved by both: a save in every store this browser has (IndexedDB, and localStorage under its
    // Web Lock), not a conflict.
    const same = await a.eval(`(async () => {
      const S = await import('./js/store.js');
      const out = {};
      for (const store of [await S.openSceneStore(indexedDB, null), S.webStore(localStorage)]) {
        const r = [];
        r.push(await store.swap('e2e-same', null, 'base'));
        r.push(await store.swap('e2e-same', 'base', 'same'));
        r.push(await store.swap('e2e-same', 'base', 'same'));
        r.push(await store.swap('e2e-same', 'base', 'other'));
        r.push(await store.get('e2e-same'));
        await store.remove('e2e-same');
        out[store.kind] = r;
      }
      out.locks = typeof navigator.locks?.request;
      return out;
    })()`);
    assert.deepEqual(same, { indexeddb: [true, true, true, false, 'same'], localstorage: [true, true, true, false, 'same'], locks: 'function' });
    assert.deepEqual(a.errors, []);
    assert.deepEqual(b.errors, []);
  } finally {
    await b?.close();
    await a.close();
  }
});

test('pictures: sizes read from the headers the browser writes, and a picture too big is refused before decoding', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // PNG, JPEG and WebP as this browser encodes them: the header gives the same size as decoding.
    const sizes = await page.eval(`(async () => {
      const E = await import('./js/scene.js');
      const c = document.createElement('canvas');
      c.width = 1234; c.height = 567;
      c.getContext('2d').fillRect(0, 0, 10, 10);
      return ['image/png', 'image/jpeg', 'image/webp'].map((t) => E.imageSize(c.toDataURL(t)));
    })()`);
    assert.deepEqual(sizes, [{ w: 1234, h: 567 }, { w: 1234, h: 567 }, { w: 1234, h: 567 }]);
    // A PNG that says it is 20,000 × 20,000: refused with its own notice, never decoded.
    await page.eval(`(() => {
      const bytes = new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20, 8, 6, 0, 0, 0, 0, 0, 0, 0]);
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'huge.png', { type: 'image/png' }));
      const input = document.querySelector('.sk-editor input[type=file][accept^="image"]');
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
      return true;
    })()`);
    await page.waitFor('document.getElementById("status").textContent.includes("too big to use")', 5000);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(JSON.parse(await stored(page) || '{"elements":[]}').elements.length, 0, 'nothing went in');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a picture over 50 megapixels already in a drawing still shows, on screen and in an export', { skip, timeout: 120000 }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const r = await page.eval(`(async () => {
      const E = await import('./js/scene.js');
      const R = await import('./js/render.js');
      const c = document.createElement('canvas');
      c.width = 7200; c.height = 7200;
      const g = c.getContext('2d');
      g.fillStyle = '#ff0000';
      g.fillRect(0, 0, c.width, c.height);
      const data = c.toDataURL('image/png');
      c.width = 1; c.height = 1;
      const scene = { ...E.emptyScene(), elements: [{ ...E.createElement('image', 0, 0), w: 100, h: 100, fileId: 'big' }], files: { big: data } };
      const out = { fits: E.imageFits(data) };
      const view = document.createElement('canvas');
      view.width = 100; view.height = 100;
      const ctx = view.getContext('2d', { willReadFrequently: true });
      const red = (cx) => { const p = cx.getImageData(50, 50, 1, 1).data; return p[0] > 200 && p[1] < 50 && p[2] < 50; };
      const until = Date.now() + 60000;
      do {
        ctx.clearRect(0, 0, 100, 100);
        R.paintScene(ctx, scene, { width: 100, height: 100, background: false });
        if (red(ctx)) break;
        await new Promise((done) => setTimeout(done, 100));
      } while (Date.now() < until);
      out.shown = red(ctx);
      R.forgetPictures(scene.files);
      const blob = await R.toImageBlob(document, scene, { padding: 0, scale: 1 });
      const bmp = await createImageBitmap(blob);
      const ex = document.createElement('canvas');
      ex.width = bmp.width; ex.height = bmp.height;
      ex.getContext('2d').drawImage(bmp, 0, 0);
      out.exported = red(ex.getContext('2d'));
      return out;
    })()`);
    assert.deepEqual(r, { fits: false, shown: true, exported: true });
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('an editor that is destroyed leaves no listener on the document', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const fullscreenListeners = async () => {
      const { result } = await page.send('Runtime.evaluate', { expression: 'document' });
      const { listeners } = await page.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      return listeners.filter((l) => l.type === 'fullscreenchange').length;
    };
    const before = await fullscreenListeners();
    assert.ok(before >= 1, 'the site\'s editor listens');
    // An embedder (Snowlog) mounts and destroys editors as notes open and close.
    await page.eval(`(async () => {
      const { createEditor } = await import('./js/editor.js');
      for (let i = 0; i < 3; i++) {
        const box = document.createElement('div');
        document.body.append(box);
        createEditor(box).destroy();
        box.remove();
      }
      return true;
    })()`);
    assert.equal(await fullscreenListeners(), before);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: the tools toolbar is one tab stop with arrow-key roving, and the undo/redo buttons disable at the ends of
// history.
test('toolbar roving tabindex, and undo/redo disable at the ends of history', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // Exactly one toolbar button is in the tab order; the rest are reached with the arrow keys.
    const tabstops = () => page.eval('[...document.querySelectorAll(".sk-toolbar button")].filter((b) => b.tabIndex === 0).length');
    assert.equal(await tabstops(), 1, 'one tab stop');
    const order = await page.eval('[...document.querySelectorAll(".sk-toolbar button")].map((b) => b.getAttribute("aria-label"))');
    // Focus the current tab stop and move right: focus and the single tab stop follow.
    await page.eval('document.querySelector(".sk-toolbar button[tabindex=\\"0\\"]").focus()');
    const start = await page.eval('document.activeElement.getAttribute("aria-label")');
    await page.press('ArrowRight');
    const afterRight = await page.eval('document.activeElement.getAttribute("aria-label")');
    assert.equal(afterRight, order[(order.indexOf(start) + 1) % order.length], 'Right moves to the next tool');
    assert.equal(await tabstops(), 1, 'still one tab stop after moving');
    assert.equal(await page.eval('document.activeElement.tabIndex'), 0, 'the focused tool is the tab stop');
    await page.press('Home');
    assert.equal(await page.eval('document.activeElement.getAttribute("aria-label")'), order[0], 'Home goes to the first');
    await page.press('End');
    assert.equal(await page.eval('document.activeElement.getAttribute("aria-label")'), order[order.length - 1], 'End goes to the last');

    // Undo/redo disabled state tracks history depth.
    const state = () => page.eval('(() => { const b = (l) => document.querySelector(`.sk-bottom button[aria-label="${l}"]`); return { undo: b("Undo").disabled, redo: b("Redo").disabled }; })()');
    assert.deepEqual(await state(), { undo: true, redo: true }, 'nothing to undo or redo at the start');
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-40, -40), at(40, 40));
    assert.deepEqual(await state(), { undo: false, redo: true }, 'a drawn shape can be undone');
    await page.press('z', { ctrl: true });
    assert.deepEqual(await state(), { undo: true, redo: false }, 'undone: nothing left to undo, something to redo');
    await page.press('y', { ctrl: true });
    assert.deepEqual(await state(), { undo: false, redo: true }, 'redone');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: the engine i18n seam. An embedder (Snowlog) can pass createEditor a translator function or a string map to
// localise the editor's UI strings; with nothing passed the UI stays English.
test('the editor i18n seam: a translator function or a string map, English by default', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const r = await page.eval(`(async () => {
      const { createEditor } = await import('./js/editor.js');
      const label = (ed, name) => ed.root.querySelector('.sk-toolbar button[aria-label=' + JSON.stringify(name) + ']');
      const make = (opts) => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px';
        document.body.append(box);
        const ed = createEditor(box, opts);
        return { ed, box };
      };
      const out = {};
      // Default: English.
      let m = make({});
      out.defaultAria = label(m.ed, 'Rectangle').getAttribute('aria-label');
      out.defaultTitle = label(m.ed, 'Rectangle').title;
      m.ed.destroy(); m.box.remove();
      // A string map.
      m = make({ t: { Rectangle: 'Rechteck', Ellipse: 'Ellipse-DE' } });
      out.mapAria = label(m.ed, 'Rechteck') ? label(m.ed, 'Rechteck').getAttribute('aria-label') : null;
      out.mapTitle = label(m.ed, 'Rechteck') ? label(m.ed, 'Rechteck').title : null;
      // A string the map does not list falls back to English.
      out.mapFallback = !!label(m.ed, 'Diamond');
      m.ed.destroy(); m.box.remove();
      // A translator function.
      m = make({ t: (s) => (s === 'Rectangle' ? 'FN-Rect' : s) });
      out.fnAria = label(m.ed, 'FN-Rect') ? label(m.ed, 'FN-Rect').getAttribute('aria-label') : null;
      m.ed.destroy(); m.box.remove();
      return out;
    })()`);
    assert.equal(r.defaultAria, 'Rectangle', 'English by default');
    assert.match(r.defaultTitle, /^Rectangle \(R\)$/, 'the English title with its shortcut');
    assert.equal(r.mapAria, 'Rechteck', 'a string map translates the aria-label');
    assert.match(r.mapTitle, /^Rechteck \(R\)$/, 'and the title');
    assert.ok(r.mapFallback, 'a string not in the map stays English (Diamond)');
    assert.equal(r.fnAria, 'FN-Rect', 'a translator function translates too');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: removing a library item asks first (it used to vanish on one click of the small ✕).
test('removing a library item asks for confirmation', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-60, -40), at(60, 40)); // a shape, left selected
    await page.press('L', { shift: true });
    await page.waitFor('!document.querySelector(".sk-library").hidden');
    await page.click('.sk-library .sk-textbtn'); // Add
    await page.waitFor('document.querySelectorAll(".sk-libitem").length === 1');
    // Declining the confirm keeps the item.
    await page.eval('window.confirm = () => false');
    await page.click('.sk-libdel');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await page.eval('document.querySelectorAll(".sk-libitem").length'), 1, 'still there after declining');
    // Accepting removes it.
    await page.eval('window.confirm = () => true');
    await page.click('.sk-libdel');
    await page.waitFor('document.querySelectorAll(".sk-libitem").length === 0');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: Clear on a presentation slide is recoverable (one more C brings the ink back), and the pen disables and
// announces at the 20,000-point cap.
test('presentation ink: Clear is recoverable, and the pen disables at the cap', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const atDraw = await screen(page);
    // A shape, so the slide has bounds to fit.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(atDraw(-200, -120), atDraw(200, 120));
    await page.press('Escape');
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    await page.press('p'); // the pen
    const at = await screen(page); // the canvas may have resized entering presentation
    const red = async (x, y) => {
      const [r, g, b] = await page.eval(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { const c = document.querySelector('.sk-canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const p = c.getContext('2d').getImageData(Math.round((r.width/2 + ${x}) * k), Math.round((r.height/2 + ${y}) * k), 1, 1).data; done([p[0], p[1], p[2]]); })))`);
      return r > 180 && g < 110 && b < 110;
    };
    await page.drag(at(-150, 0), at(150, 0)); // a pen stroke across the middle
    assert.ok(await red(0, 0), 'the pen draws');
    await page.press('c');
    assert.ok(!(await red(0, 0)), 'C clears the slide');
    await page.press('c');
    assert.ok(await red(0, 0), 'C again brings the drawing back');

    // The cap: a coalesced batch of 20,000 points fills the slide; the pen button disables and says so.
    await page.eval(`(() => { document.querySelector('.sk-canvas').addEventListener('pointerdown', (e) => { window.__pid = e.pointerId; }, true); return true; })()`);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at(-150, -60).x, y: at(-150, -60).y });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at(-150, -60).x, y: at(-150, -60).y, button: 'left', buttons: 1, clickCount: 1 });
    await page.eval(`(() => {
      const c = document.querySelector('.sk-canvas');
      const batch = [];
      for (let i = 0; i < 20010; i++) batch.push(new PointerEvent('pointermove', { pointerId: window.__pid, clientX: ${at(-150, -60).x} + i / 200, clientY: ${at(-150, -60).y}, buttons: 1 }));
      c.dispatchEvent(new PointerEvent('pointermove', { pointerId: window.__pid, clientX: ${at(150, -60).x}, clientY: ${at(-150, -60).y}, buttons: 1, bubbles: true, coalescedEvents: batch }));
      return true;
    })()`);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at(150, -60).x, y: at(-150, -60).y, button: 'left', buttons: 0, clickCount: 1 });
    assert.equal(await page.eval(`document.querySelector('.sk-present button[aria-label="Pen: draw on the slide"]').disabled`), true, 'the pen disables at the cap');
    assert.match(await page.eval('document.querySelector(".sk-editor .sk-sr[aria-live]").textContent'), /full/i, 'and it says the slide is full');
    await page.press('c'); // clear frees room
    assert.equal(await page.eval(`document.querySelector('.sk-present button[aria-label="Pen: draw on the slide"]').disabled`), false, 'clearing re-enables the pen');
    await page.press('Escape');
    assert.deepEqual(page.errors.filter((e) => !e.includes('willReadFrequently')), []);
  } finally {
    await page.close();
  }
});

test('the presentation pen with a stylus: touches ignored after it, the cap inside a coalesced batch, pointercancel, slides', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    // Two frames, so two slides.
    await page.click('#menu-button');
    await page.click('#text-diagram');
    await page.fill('#td-text', 'graph LR\nA[One] --> B[Two]\nsubgraph S1 [First]\nA\nend\nsubgraph S2 [Second]\nB\nend');
    await page.click('#td-insert');
    await page.waitFor('!document.getElementById("td-dialog").open && document.getElementById("td-text").value === ""');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('Escape');
    const before = await scene(page);
    await page.press('P', { shift: true });
    await page.waitFor('document.querySelector(".sk-editor").classList.contains("sk-presenting")');
    await page.press('p');
    await page.eval(`(() => { document.querySelector('.sk-canvas').addEventListener('pointerdown', (e) => { window.__pointer = e.pointerId; }, true); return true; })()`);
    const at = await screen(page);
    const px = (x, y) => page.eval(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { const c = document.querySelector('.sk-canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const p = c.getContext('2d').getImageData(Math.round((r.width / 2 + ${x}) * k), Math.round((r.height / 2 + ${y}) * k), 1, 1).data; done([p[0], p[1], p[2]]); })))`);
    const red = async (x, y) => { const [r, g, b] = await px(x, y); return r > 180 && g < 110 && b < 110; };
    const mouse = (type, p, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, pointerType: 'pen', ...extra });
    // A stylus stroke: pressed, moved, lifted.
    async function pen(a, b, { lift = true } = {}) {
      await mouse('mouseMoved', a);
      await mouse('mousePressed', a, { button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 8; i++) await mouse('mouseMoved', { x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }, { button: 'left', buttons: 1 });
      if (lift) await mouse('mouseReleased', b, { button: 'left', buttons: 0, clickCount: 1 });
    }
    async function finger(a, b) {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
      for (let i = 1; i <= 8; i++) await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }] });
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    // Before any stylus, a finger draws.
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await finger(at(-150, -100), at(150, -100));
    assert.ok(await red(0, -100), 'a finger draws while no stylus has');
    await page.press('c');
    // The stylus draws (pointerType "pen")…
    await pen(at(-150, 60), at(150, 60));
    assert.ok(await red(0, 60), 'the stylus draws');
    // …and from then on a touch is the hand resting on the screen.
    await finger(at(-150, 120), at(150, 120));
    assert.ok(!(await red(0, 120)), 'touches are ignored after a stylus');

    // pointercancel (the system took the pointer): the stroke ends, later moves of that pointer draw nothing.
    await page.press('c');
    await pen(at(-150, 0), at(-50, 0), { lift: false });
    assert.ok(await red(-100, 0));
    await page.eval(`(() => {
      const c = document.querySelector('.sk-canvas');
      const ev = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: window.__pointer, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointercancel' ? 0 : 1, bubbles: true, cancelable: true }));
      ev('pointercancel', ${at(-50, 0).x}, ${at(-50, 0).y});
      for (let i = 1; i <= 10; i++) ev('pointermove', ${at(-50, 0).x} + i * 20, ${at(-50, 0).y});
      return true;
    })()`);
    await mouse('mouseReleased', at(-50, 0), { button: 'left', buttons: 0, clickCount: 1 });
    assert.ok(!(await red(100, 0)), 'nothing after pointercancel');

    // The cap (20,000 points per slide) is checked for every point of a coalesced batch: a batch of 19,999 points
    // in one place and then a sweep to the right stops before the sweep.
    await page.press('c');
    await pen(at(-100, 80), at(-100, 80), { lift: false });
    const fit = await page.eval(`(() => {
      const c = document.querySelector('.sk-canvas');
      const P = (x, y) => new PointerEvent('pointermove', { pointerId: window.__pointer, pointerType: 'pen', clientX: x, clientY: y, buttons: 1 });
      const batch = [];
      for (let i = 0; i < 19990; i++) batch.push(P(${at(-100, 80).x}, ${at(-100, 80).y}));
      for (let i = 1; i <= 2000; i++) batch.push(P(${at(-100, 80).x} + i / 10, ${at(-100, 80).y}));
      const last = batch[batch.length - 1];
      const ev = new PointerEvent('pointermove', { pointerId: window.__pointer, pointerType: 'pen', clientX: last.clientX, clientY: last.clientY, buttons: 1, bubbles: true, coalescedEvents: batch });
      c.dispatchEvent(ev);
      return ev.getCoalescedEvents().length;
    })()`);
    assert.equal(fit, 21990, 'the browser kept the batch');
    await mouse('mouseReleased', at(100, 80), { button: 'left', buttons: 0, clickCount: 1 });
    assert.ok(await red(-100, 80), 'the first points are drawn');
    assert.ok(!(await red(60, 80)), 'past the cap, nothing');
    // Full: a new stroke on this slide draws nothing until it is cleared.
    await pen(at(-150, -60), at(150, -60));
    assert.ok(!(await red(0, -60)), 'the slide is full');

    // Each slide keeps its own ink; a slide that was cleared draws again.
    await page.press('ArrowRight');
    assert.ok(!(await red(-100, 80)), 'the next slide has none');
    await pen(at(-150, -60), at(150, -60));
    assert.ok(await red(0, -60), 'the next slide has room');
    await page.press('ArrowLeft');
    assert.ok(await red(-100, 80), 'back: the first slide\'s ink is still there');
    await page.press('c');
    await pen(at(-150, -60), at(150, -60));
    assert.ok(await red(0, -60), 'cleared: it draws again');
    await page.press('Escape');
    assert.deepEqual((await scene(page)).elements, before.elements, 'nothing went into the drawing');
    assert.deepEqual(page.errors.filter((e) => !e.includes('willReadFrequently')), []);
  } finally {
    await page.close();
  }
});

test('a picture taken out by undo, or refused, is not kept in the drawing; redo brings it back', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const r = await page.eval(`(async () => {
      const { createEditor } = await import('./js/editor.js');
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px';
      document.body.append(box);
      const ed = createEditor(box);
      const c = document.createElement('canvas');
      c.width = 40; c.height = 30;
      c.getContext('2d').fillRect(0, 0, 20, 20);
      const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
      const files = () => Object.keys(ed.getScene().files || {}).length;
      const key = (k, shift = false) => ed.root.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
      const out = {};
      await ed.insertImage(new File([blob], 'a.png', { type: 'image/png' }));
      out.inserted = files();
      key('z');
      out.undone = files();
      key('y');
      out.redone = files();
      // A drawing at the limit: the next picture is refused, and its data doesn't stay behind.
      ed.setScene({ type: 'sketch', version: 1, background: '#ffffff', elements: Array.from({ length: 20000 }, (_, i) => ({ id: 'e' + i, type: 'rectangle', x: i, y: 0, w: 5, h: 5, seed: i, stroke: '#000', fill: 'transparent', fillStyle: 'hachure', width: 1, dashed: false, roughness: 1, opacity: 1, fontSize: 20 })) });
      out.refused = await ed.insertImage(new File([blob], 'b.png', { type: 'image/png' }));
      out.afterRefused = files();
      out.count = ed.getScene().elements.length;
      ed.destroy();
      box.remove();
      return out;
    })()`);
    assert.deepEqual(r, { inserted: 1, undone: 0, redone: 1, refused: false, afterRefused: 0, count: 20000 });
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31 (adversarial): an editor's destroy() (and setScene()) must forget every picture the editor still holds — the
// current scene's AND the undo history's — so a picture that was deleted (moved to history) or that belonged to a
// drawing switched away from is released from the global picture cache instead of retained for the document's life.
test('destroy and setScene forget the pictures the editor holds, releasing the cache', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const r = await page.eval(`(async () => {
      const { createEditor } = await import('./js/editor.js');
      const R = await import('./js/render.js');
      const c = document.createElement('canvas');
      c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 20, 20);
      const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
      const raf = () => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d)));
      const sleep = (ms) => new Promise((d) => setTimeout(d, ms));
      const waitDecoded = async () => { for (let i = 0; i < 50; i++) { if (R.pictureCache().pixels > 0) return true; await sleep(20); } return false; };
      async function run(removeIt) {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px';
        document.body.append(box);
        const ed = createEditor(box);
        await ed.insertImage(new File([blob], 'a.png', { type: 'image/png' }));
        await raf();
        const decoded = await waitDecoded(); // the picture is now decoded in the global cache
        removeIt(ed);
        ed.destroy();
        box.remove();
        await raf();
        return { decoded, after: R.pictureCache().pixels };
      }
      const out = {};
      // Deleted (Ctrl+A, Delete): the picture moves into the undo history, not the current scene.
      out.deleted = await run((ed) => {
        ed.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
        ed.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      });
      // Replaced via setScene(): the old scene and its history (with the picture) are gone.
      out.replaced = await run((ed) => ed.setScene({ type: 'sketch', version: 1, background: '#ffffff', elements: [] }));
      return out;
    })()`);
    assert.equal(r.deleted.decoded, true, 'the inserted picture was decoded into the cache');
    assert.equal(r.deleted.after, 0, 'delete + destroy releases it (not retained for the document lifetime)');
    assert.equal(r.replaced.decoded, true, 'decoded again in the second round');
    assert.equal(r.replaced.after, 0, 'setScene + destroy releases it');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: the save-state indicator and the memory-fallback banner. When the browser blocks both IndexedDB and
// localStorage the app keeps drawings only in memory; it must say so, persistently, instead of pretending saves
// worked. The indicator must also move Saving → Saved on a normal save.
test('the save-state indicator, and a persistent banner when storage is only in memory', { skip }, async () => {
  // A normal load: Saving while a change is in flight, Saved once it is stored.
  const ok = await browser.newPage();
  try {
    await open(ok);
    assert.equal(await ok.eval('document.getElementById("memory-banner").hidden'), true, 'no banner with real storage');
    const at = await screen(ok);
    await ok.eval('document.querySelector(".sk-stage").focus()');
    await ok.press('r');
    await ok.drag(at(-40, -40), at(40, 40));
    assert.equal(await ok.waitFor('document.getElementById("save-state").dataset.state === "saved" ? "saved" : false', 15000), 'saved');
    assert.deepEqual(ok.errors, []);
  } finally {
    await ok.close();
  }
  // No storage at all: indexedDB and localStorage both throw on access, so the app uses an in-memory store.
  const mem = await browser.newPage({ initScript: `
    Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new Error('blocked'); } });
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  ` });
  try {
    await mem.goto(base);
    await mem.waitFor('!!document.querySelector(".sk-canvas")');
    await mem.waitFor('!document.getElementById("memory-banner").hidden');
    assert.equal(await mem.eval('document.getElementById("save-state").dataset.state'), 'session');
    // Drawing still works, and the state never flips to "saved" (nothing is truly kept).
    const at = await screen(mem);
    await mem.eval('document.querySelector(".sk-stage").focus()');
    await mem.press('r');
    await mem.drag(at(-40, -40), at(40, 40));
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(await mem.eval('document.getElementById("save-state").dataset.state'), 'session', 'still session-only after a change');
    assert.deepEqual(mem.errors, []);
  } finally {
    await mem.close();
  }
});

// P31 (adversarial): the save state is per drawing, so deleting a drawing while its save is still pending must not
// strand the indicator at "Saving…" on the replacement drawing.
test('deleting a drawing mid-edit does not strand the save indicator at "Saving…"', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.eval('window.confirm = () => true');
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-40, -40), at(40, 40)); // a change → the chip reads "Saving…"
    assert.equal(await page.eval('document.getElementById("save-state").dataset.state'), 'saving');
    // Delete the drawing before the 400 ms debounce flush completes.
    await page.click('#menu-button');
    await page.click('#delete');
    await page.waitFor('JSON.parse(localStorage.getItem("sketch.drawings")).list.length === 1 && !document.getElementById("canvas").inert');
    // The replacement drawing is empty and freshly loaded: the indicator reflects it, not the deleted one.
    const state = await page.eval('document.getElementById("save-state").dataset.state');
    assert.notEqual(state, 'saving', `the replacement is not stranded at "Saving…" (got "${state}")`);
    assert.equal((await scene(page) || { elements: [] }).elements.length, 0, 'the replacement is empty');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31 (adversarial): all dialogs shared one opener variable, so Help / Text-to-diagram opened from the menu lost
// their opener (the menu's async close handler cleared it) and closing them fell back to the canvas. Each dialog
// must return focus to the menu button it was opened from.
test('Help and Text-to-diagram opened from the menu return focus to the menu button', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    for (const [trigger, dialogId] of [['#help', 'help-dialog'], ['#text-diagram', 'td-dialog']]) {
      // A real opener: focus the menu button and open the menu with the keyboard.
      await page.eval('document.getElementById("menu-button").focus()');
      await page.press('Enter');
      await page.waitFor('document.getElementById("menu").open');
      await page.click(trigger);
      await page.waitFor(`document.getElementById("${dialogId}").open`);
      await page.press('Escape');
      await page.waitFor(`!document.getElementById("${dialogId}").open`);
      assert.equal(await page.eval('document.activeElement.id'), 'menu-button', `${dialogId} returns focus to the menu button`);
    }
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

// P31: the language menu grew to nine options; before this phase five were clipped behind overflow:hidden and
// could not be reached. Each option's label must be laid out (a non-zero box) and inside the drawer at every
// viewport, so a user can switch to any language.
test('every language in the menu is reachable at phone, tablet and desktop widths', { skip }, async () => {
  for (const [width, height, mobile] of [[375, 812, true], [768, 1024, false], [1280, 800, false]]) {
    const page = await browser.newPage({ width, height, mobile });
    try {
      await open(page);
      await page.click('#menu-button');
      await page.waitFor('document.getElementById("menu").open');
      // The drawer scrolls, so each label is scrolled into view before the clickability check (the bug being
      // tested was horizontal clipping of the labels, not scroll position).
      const report = await page.eval(`(() => {
        const seg = document.querySelector('.drawer-seg-wrap');
        const segBox = seg.getBoundingClientRect();
        return [...document.querySelectorAll('input[name="lang"]')].map((input) => {
          const label = input.closest('label');
          label.scrollIntoView({ block: 'center' });
          const r = label.getBoundingClientRect();
          const cx = (r.left + r.right) / 2;
          const cy = (r.top + r.bottom) / 2;
          return {
            value: input.value,
            sized: r.width > 0 && r.height > 0,
            // Not clipped horizontally: the label stays within the language segment's own box.
            inside: r.left >= segBox.left - 0.5 && r.right <= segBox.right + 0.5,
            // The point the user would click lands on this label (or its radio), not under a sibling.
            onTop: label.contains(document.elementFromPoint(cx, cy)),
          };
        });
      })()`);
      assert.equal(report.length, 9, `${width}: nine languages`);
      for (const l of report) {
        assert.ok(l.sized, `${width}: "${l.value}" has a box`);
        assert.ok(l.inside, `${width}: "${l.value}" is inside the drawer`);
        assert.ok(l.onTop, `${width}: "${l.value}" is clickable (on top at its center)`);
      }
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  }
});

test('the accessible elements list: the AX tree exposes the drawing, and the keyboard navigates it and moves selection', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    // A rectangle with text, and an ellipse, made with the keyboard.
    await page.press('r');
    await page.press('Enter');          // a rectangle in the centre
    await page.press('Enter');          // write inside it
    await page.waitFor('!document.querySelector(".sk-textbox").hidden');
    await page.type('Hello');
    await page.press('Escape');
    await page.press('Escape');         // nothing selected
    await page.press('o');
    await page.press('Enter');          // an ellipse
    await page.press('Escape');

    // role="application" is scoped to the drawing surface; the editor root is a navigable group.
    assert.equal(await page.eval('document.querySelector(".sk-stage").getAttribute("role")'), 'application');
    assert.equal(await page.eval('document.querySelector(".sk-editor").getAttribute("role")'), 'group');
    assert.equal(await page.eval('document.querySelector(".sk-canvas").getAttribute("aria-hidden")'), 'true');
    assert.equal(await page.eval('document.querySelector(".sk-scene-list").getAttribute("role")'), 'listbox');

    // The real accessibility tree exposes the list with its options named by type and text.
    await page.send('Accessibility.enable');
    const { nodes } = await page.send('Accessibility.getFullAXTree');
    const live = nodes.filter((n) => !n.ignored).map((n) => ({ role: n.role?.value, name: n.name?.value || '' }));
    const listbox = live.find((n) => n.role === 'listbox' && /Drawing elements/.test(n.name));
    assert.ok(listbox, `a listbox named "Drawing elements" is in the AX tree (roles seen: ${[...new Set(live.map((n) => n.role))].join(', ')})`);
    const optionNames = live.filter((n) => n.role === 'option').map((n) => n.name);
    assert.ok(optionNames.some((n) => /Hello/.test(n)), `an option carries the rectangle's text (options: ${optionNames.join(' | ')})`);
    assert.ok(optionNames.some((n) => /ellipse/i.test(n)), `an option names the ellipse (options: ${optionNames.join(' | ')})`);
    // The application surface has an accessible description (the keyboard help).
    assert.match(await page.eval('document.getElementById(document.querySelector(".sk-stage").getAttribute("aria-describedby")).textContent'), /Tab/);

    // Keyboard: clicking an option selects its element; the arrow keys move through the list and move the
    // selection with them, without touching the canvas.
    await page.eval('document.querySelector(".sk-scene-list [role=option]").click()');
    assert.match(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), /Selected:/, 'reaching an option selects it');
    assert.equal(await page.eval('document.querySelectorAll(".sk-scene-list [role=option]")[0].getAttribute("aria-selected")'), 'true');
    await page.eval('document.querySelectorAll(".sk-scene-list [role=option]")[0].focus()');
    await page.press('ArrowDown');
    const selectedIndex = await page.eval('[...document.querySelectorAll(".sk-scene-list [role=option]")].findIndex((li) => li.getAttribute("aria-selected") === "true")');
    assert.equal(selectedIndex, 1, 'the arrow key moved the selection to the next element in the list');
    // The list stays in sync: delete the selected element and it leaves the list.
    const before = await page.eval('document.querySelectorAll(".sk-scene-list [role=option]").length');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('Delete');
    const after = await page.eval('document.querySelectorAll(".sk-scene-list [role=option]").length');
    assert.equal(after, before - 1, 'deleting an element removes its option');

    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the accessible list syncs on group, lock and undo; a locked item is read-only in the list', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-160, -40), at(-60, 40));
    await page.press('r');
    await page.drag(at(60, -40), at(160, 40));
    const names = () => page.eval('[...document.querySelectorAll(".sk-scene-list [role=option]")].map((li) => li.textContent)');
    let ns = await names();
    assert.equal(ns.filter((n) => /rectangle/.test(n)).length, 2, `two rectangles listed: ${ns.join(' | ')}`);

    // Grouping changes the options' names without changing their ids or order: the id-only cache signature used
    // to skip this rebuild, leaving the list stale. Now it rebuilds.
    await page.press('a', { ctrl: true });
    await page.press('g', { ctrl: true });
    ns = await names();
    assert.equal(ns.filter((n) => /grouped/.test(n)).length, 2, `grouping shows in the list: ${ns.join(' | ')}`);

    // Undo (same ids, changed content) brings the list back.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('z', { ctrl: true });
    ns = await names();
    assert.ok(!ns.some((n) => /grouped/.test(n)), `undo removed the grouping from the list: ${ns.join(' | ')}`);

    // Locking: the items stay in the list to be inspected, but are marked disabled and locked.
    await page.press('a', { ctrl: true });
    await page.press('l', { ctrl: true, shift: true });
    const locked = await page.eval('[...document.querySelectorAll(".sk-scene-list [role=option]")].map((li) => `${li.getAttribute("aria-disabled")}|${li.textContent}`)');
    assert.ok(locked.length === 2 && locked.every((s) => /^true\|.*locked/.test(s)), `locked items are aria-disabled and say locked: ${locked.join(' | ')}`);

    // The list must not be a way around the lock: reaching a locked option does not make it the selection, so a
    // following Delete on the canvas can't remove it.
    await page.eval('document.querySelector(".sk-scene-list [role=option]").click()');
    assert.equal(await page.eval('document.querySelector(".sk-scene-list [role=option]").getAttribute("aria-selected")'), 'false', 'a locked item is not selected from the list');
    const before = await page.eval('document.querySelectorAll(".sk-scene-list [role=option]").length');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('Delete');
    assert.equal(await page.eval('document.querySelectorAll(".sk-scene-list [role=option]").length'), before, 'a locked element is not deleted through the list');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('the list selection clears with the canvas: tool change, blank click and marquee', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-160, -40), at(-60, 40));
    await page.press('r');
    await page.drag(at(60, -40), at(160, 40));
    const selectedCount = () => page.eval('[...document.querySelectorAll(".sk-scene-list [role=option]")].filter((li) => li.getAttribute("aria-selected") === "true").length');

    // Select one through the list, then a drawing-tool shortcut clears the canvas selection — the list follows.
    await page.eval('document.querySelector(".sk-scene-list [role=option]").click()');
    assert.ok(await selectedCount() >= 1, 'an option is selected');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('o');
    assert.equal(await selectedCount(), 0, 'changing tool cleared the list selection');

    // Select again, then a click on empty canvas clears it.
    await page.press('v');
    await page.eval('document.querySelector(".sk-scene-list [role=option]").click()');
    assert.ok(await selectedCount() >= 1);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.mouseClick(at(0, 180));
    assert.equal(await selectedCount(), 0, 'a blank click cleared the list selection');

    // A marquee over both is reflected in the list.
    await page.drag(at(-220, -120), at(220, 120));
    assert.equal(await selectedCount(), 2, 'a marquee selection is reflected in the list');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a locked member of a selected group is never deleted, moved or restyled', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const base = { type: 'rectangle', w: 100, h: 60, stroke: '#1e1e1e', fill: 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, fontSize: 20, group: 'g' };
      const els = [
        { ...base, id: 'a', x: -160, y: -40, seed: 1 },
        { ...base, id: 'b', x: 80, y: -40, seed: 2, locked: true },
      ];
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els }));
    })()`);
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    const bOpt = '.sk-scene-list [role=option][data-id="b"]';

    // Ctrl+A is a canvas selection path: free() leaves the locked element out, but selecting its unlocked group-
    // mate pulls it into `selected` through the group. The list shows it locked/disabled and NOT selected.
    await page.press('a', { ctrl: true });
    assert.equal(await page.eval(`document.querySelector('${bOpt}').getAttribute('aria-disabled')`), 'true', 'the locked member is disabled in the list');
    assert.equal(await page.eval(`document.querySelector('${bOpt}').getAttribute('aria-selected')`), 'false', 'the locked member is not shown selected');

    // Move: an arrow key moves the unlocked member only.
    await page.press('ArrowRight');
    let s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === 'b').x, 80, 'the locked member did not move');
    assert.equal(s.elements.find((e) => e.id === 'a').x, -159, 'the unlocked member moved');

    // Restyle: the locked member keeps its stroke.
    await page.press('a', { ctrl: true });
    const color = 'input[aria-label="Other stroke color"]';
    await page.fill(color, '#ff0000');
    await page.eval(`${page.sel(color)}.dispatchEvent(new Event('change', { bubbles: true }))`);
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === 'b').stroke, '#1e1e1e', 'the locked member kept its stroke');
    assert.equal(s.elements.find((e) => e.id === 'a').stroke, '#ff0000', 'the unlocked member was restyled');

    // Delete: the locked member survives; the unlocked one goes. (Refocus the surface: the colour input held focus.)
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a', { ctrl: true });
    await page.press('Delete');
    s = await scene(page);
    assert.ok(s.elements.some((e) => e.id === 'b'), 'the locked member was not deleted');
    assert.ok(!s.elements.some((e) => e.id === 'a'), 'the unlocked member was deleted');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a locked connector keeps its geometry when its unlocked target moves and when it is deleted', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const rect = { id: 'r', type: 'rectangle', x: 200, y: -50, w: 100, h: 100, stroke: '#1e1e1e', fill: 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, seed: 1 };
      const arrow = { id: 'f', type: 'arrow', x: -120, y: 0, points: [{ x: 0, y: 0 }, { x: 320, y: 0 }], endId: 'r', locked: true, stroke: '#1e1e1e', width: 2, dashed: false, roughness: 1, opacity: 1, seed: 2 };
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: [rect, arrow] }));
    })()`);
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');

    // Select the unlocked target through the accessible list, then move it with the keyboard (no screen
    // coordinates, which an auto-fit view would shift). A non-locked connector would follow; the locked one
    // must not. Compare across two moves so the baseline is the in-memory (not the stale injected) geometry.
    await page.eval('document.querySelector(\'.sk-scene-list [role=option][data-id="r"]\').click()');
    await page.eval('document.querySelector(".sk-stage").focus()');
    for (let i = 0; i < 5; i++) await page.press('ArrowDown', { shift: true }); // 50 px down
    let s = await scene(page);
    const f1 = s.elements.find((e) => e.id === 'f');
    const r1y = s.elements.find((e) => e.id === 'r').y;
    for (let i = 0; i < 5; i++) await page.press('ArrowDown', { shift: true }); // another 50 px
    s = await scene(page);
    const f2 = s.elements.find((e) => e.id === 'f');
    assert.ok(s.elements.find((e) => e.id === 'r').y > r1y, 'the unlocked target still moved');
    assert.deepEqual({ x: f2.x, y: f2.y, points: f2.points }, { x: f1.x, y: f1.y, points: f1.points }, 'the locked connector did not follow its moving target');

    // Delete the target (it is still selected): the locked connector survives, losing only its binding.
    await page.press('Delete');
    s = await scene(page);
    const f = s.elements.find((e) => e.id === 'f');
    assert.ok(f, 'the locked connector survives the deletion of its target');
    assert.ok(!s.elements.some((e) => e.id === 'r'), 'the target was deleted');
    assert.equal(f.endId, undefined, 'its dangling binding reference is dropped');
    assert.deepEqual(f.points, f1.points, 'its geometry is unchanged');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a locked text leftover cannot be edited with Enter, stays highlighted, and unlocks cleanly', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const base = { stroke: '#1e1e1e', fill: 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, fontSize: 20, group: 'g' };
      const els = [
        { ...base, id: 'u', type: 'rectangle', x: -260, y: -60, w: 120, h: 120, seed: 1 },
        { ...base, id: 'T', type: 'text', x: -40, y: 20, text: 'Note', locked: true, seed: 3 },
      ];
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els }));
    })()`);
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');

    // Ctrl+A selects the unlocked member and expands the group: the locked text rides into the highlighted
    // selection (the live region counts both), but the list marks it disabled and not selected.
    await page.press('a', { ctrl: true });
    assert.match(await page.eval('document.querySelector(".sk-sr[aria-live]").textContent'), /Selected: 2 elements/, 'the highlight includes the locked text');
    const opt = '.sk-scene-list [role=option][data-id="T"]';
    assert.equal(await page.eval(`document.querySelector('${opt}').getAttribute('aria-disabled')`), 'true', 'the locked text is disabled in the list');
    assert.equal(await page.eval(`document.querySelector('${opt}').getAttribute('aria-selected')`), 'false', 'the locked text is not shown selected');

    // Delete the unlocked member: the locked text is the single leftover (editable primary would be none).
    await page.press('Delete');
    let s = await scene(page);
    assert.ok(!s.elements.some((e) => e.id === 'u'), 'the unlocked member was deleted');
    assert.ok(s.elements.some((e) => e.id === 'T'), 'the locked text survives');

    // Enter must NOT open the text editor on the locked leftover.
    await page.press('Enter');
    assert.equal(await page.eval('document.querySelector(".sk-textbox").hidden'), true, 'Enter does not open an editor on the locked text');
    assert.equal(s.elements.find((e) => e.id === 'T').text, 'Note', 'its text is unchanged');

    // Not bricked: Unlock all makes it editable again — an arrow key now moves it.
    await page.click('[aria-label="Unlock all"]');
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a', { ctrl: true });
    const xBefore = s.elements.find((e) => e.id === 'T').x;
    await page.press('ArrowRight');
    s = await scene(page);
    assert.notEqual(s.elements.find((e) => e.id === 'T').x, xBefore, 'after Unlock all the text is editable again');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a locked line leftover cannot be resized or rotated through its handle paths', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const base = { stroke: '#1e1e1e', fill: 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, fontSize: 20, group: 'g' };
      const els = [
        { ...base, id: 'u', type: 'rectangle', x: -260, y: -60, w: 120, h: 120, seed: 1 },
        { ...base, id: 'L', type: 'line', x: -100, y: 150, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], locked: true, seed: 2 },
      ];
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els }));
    })()`);
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');

    // Select the group, then delete the unlocked member: the locked line is the single leftover. It is the
    // editable primary of nothing, so its handle frame is empty.
    await page.press('a', { ctrl: true });
    await page.press('Delete');
    let s = await scene(page);
    const Lbefore = s.elements.find((e) => e.id === 'L');
    assert.ok(Lbefore, 'the locked line survives the delete');

    // Rotate ("]") finds no editable frame, so it rotates nothing and does not throw; resize (Alt+Arrow) skips a
    // locked primary. These are the keyboard entries to the same handle logic the pointer uses.
    await page.press(']');
    await page.press('ArrowRight', { alt: true });
    s = await scene(page);
    const L = s.elements.find((e) => e.id === 'L');
    assert.equal(L.angle, Lbefore.angle, 'the locked line was not rotated');
    assert.deepEqual(L.points, Lbefore.points, 'the locked line was not resized or reshaped');
    assert.equal(L.x, Lbefore.x, 'it did not move');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('ungroup and reorder spare a locked member pulled in through an unlocked group-mate', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.eval(`(() => {
      const base = { stroke: '#1e1e1e', fill: 'transparent', fillStyle: 'hachure', width: 2, dashed: false, roughness: 1, opacity: 1, fontSize: 20, group: 'g' };
      const els = [
        { ...base, id: 'L', type: 'line', x: -100, y: 120, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], locked: true, seed: 2 },
        { ...base, id: 'u', type: 'rectangle', x: -260, y: -60, w: 120, h: 120, seed: 1 },
      ];
      localStorage.setItem('sketch.current', JSON.stringify({ type: 'sketch', version: 1, background: '#ffffff', elements: els }));
    })()`);
    await open(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a', { ctrl: true });

    // Send to back: the locked line is at the bottom (index 0), so the unlocked member cannot be pushed behind it
    // — the locked element's z-order is an anchor and does not flip. The order and the locked object are kept.
    await page.click('[aria-label="Send to back"]');
    let s = await scene(page);
    assert.deepEqual(s.elements.map((e) => e.id), ['L', 'u'], 'the unlocked member cannot cross the locked one; the locked stacking is unchanged');
    const Lafter = s.elements.find((e) => e.id === 'L');
    assert.deepEqual(Lafter.points, [{ x: 0, y: 0 }, { x: 200, y: 0 }], 'the locked line is unchanged by reorder');

    // Ungroup: the unlocked member loses its group; the locked member keeps its group field.
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('a', { ctrl: true });
    await page.press('g', { ctrl: true, shift: true });
    s = await scene(page);
    assert.equal(s.elements.find((e) => e.id === 'u').group, undefined, 'the unlocked member is ungrouped');
    assert.equal(s.elements.find((e) => e.id === 'L').group, 'g', 'the locked member keeps its group');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});

test('a marquee that becomes a pinch still syncs the selection to the live region and the list', { skip }, async () => {
  const page = await browser.newPage();
  try {
    await open(page);
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const at = await screen(page);
    await page.eval('document.querySelector(".sk-stage").focus()');
    await page.press('r');
    await page.drag(at(-160, -40), at(-60, 40));
    await page.press('r');
    await page.drag(at(60, -40), at(160, 40));
    await page.press('v');
    const selCount = () => page.eval('[...document.querySelectorAll(".sk-scene-list [role=option]")].filter((li) => li.getAttribute("aria-selected") === "true").length');
    const live = () => page.eval('document.querySelector(".sk-sr[aria-live]").textContent');

    // Select one through the list, so there is a selection for the marquee to clear.
    await page.eval('document.querySelector(".sk-scene-list [role=option]").click()');
    assert.ok(await selCount() >= 1, 'an option is selected to start');

    // A first touch on blank canvas starts a marquee that clears the selection; a second touch turns it into a
    // pinch. The clear must be flushed to the live region and the list despite the pinch.
    const blank = at(0, 240);
    const p2 = at(80, 240);
    await page.touch('touchStart', [{ x: blank.x, y: blank.y, id: 0 }]);
    await page.touch('touchStart', [{ x: blank.x, y: blank.y, id: 0 }, { x: p2.x, y: p2.y, id: 1 }]);
    await page.touch('touchEnd', []);
    assert.equal(await selCount(), 0, 'the blank-clear marquee is reflected after the pinch');
    assert.equal(await live(), '', 'the live region cleared too');

    // A partially-dragged marquee that selects the left rectangle, then a pinch: the selection survives.
    const corner = at(-260, -120);
    const over = at(0, 120);
    await page.touch('touchStart', [{ x: corner.x, y: corner.y, id: 0 }]);
    await page.touch('touchMove', [{ x: over.x, y: over.y, id: 0 }]);
    await page.touch('touchStart', [{ x: over.x, y: over.y, id: 0 }, { x: p2.x, y: p2.y, id: 1 }]);
    await page.touch('touchEnd', []);
    assert.ok(await selCount() >= 1, 'the marquee selection survived the pinch conversion');
    assert.match(await live(), /Selected:/, 'and the live region names the selection');
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
});
