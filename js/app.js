// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// The sketch site: the editor full screen, with opening, saving and exporting files on the computer.
// The drawings are kept in this browser (IndexedDB, see store.js) so they are not lost when the tab closes.

import { createEditor } from './editor.js';
import { emptyScene, parseScene, serializeScene, toExcalidraw, slideFrames, slideElements, bounds, inFrame, MAX_FILE_BYTES } from './scene.js';
import { makePdf, encodePdfPages, MAX_PDF_BYTES } from './pdf.js';
import { toSvgString, toPngBlob, toImageBlob } from './render.js';
import { loadPrefs, savePrefs, BACKGROUNDS } from './prefs.js';
import { pickLang, translator, fill } from './i18n.js';
import { loadIndex, saveIndex, activeOf, createDrawing, openDrawing, renameDrawing, deleteDrawing, touch, nextName, migrate, readActive, recover, refreshIndex, INDEX_KEY } from './drawings.js';
import { openSceneStore } from './store.js';
import { parseText } from './textdiagram.js';
import { TEMPLATES, template } from './templates.js';

const $ = (id) => document.getElementById(id);
const statusLine = $('status');

// The interface's language: the one chosen in the menu, or the browser's (English if it isn't one we have).
const earlyPrefs = (() => { try { return loadPrefs(localStorage); } catch { return loadPrefs(null); } })();
const lang = pickLang(earlyPrefs.lang, navigator.languages || [navigator.language]);
const t = translator(lang);
document.documentElement.lang = lang;
// The page's own text (menu, buttons, labels, titles) in that language; the editor gets t() and does its own.
for (const n of document.querySelectorAll('body *:not(script):not(style)')) {
  if (n.closest('#canvas')) continue;
  for (const a of ['title', 'aria-label']) if (n.hasAttribute(a)) n.setAttribute(a, t(n.getAttribute(a)));
  for (const c of n.childNodes) {
    if (c.nodeType !== 3 || !c.textContent.trim()) continue;
    const s = c.textContent.trim();
    if (t(s) !== s) c.textContent = c.textContent.replace(s, t(s));
  }
}

function notify(text) {
  statusLine.textContent = text;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { statusLine.textContent = ''; }, 3500);
}

// A persistent save-state indicator (unlike the toast, which clears after 3.5 s). It tells the truth about
// whether the open drawing is safely stored: Saving while a write is in flight, Saved once it is, Not saved when
// a save fails (the change stays waiting), Conflict copy when another tab's change made this one a copy, and
// Session only when the browser gives us just in-memory storage. "Session only" is persistent and wins: in that
// case nothing is ever truly kept, so the state must never read "Saved".
const saveStateLine = $('save-state');
let sessionOnly = false; // storage degraded to in-memory (set once the store opens)
const SAVE_TEXT = {
  saving: 'Saving…', saved: 'Saved', unsaved: 'Not saved', conflict: 'Saved as a copy', session: 'Session only',
};
// The save state is tracked per drawing id, not globally, so it never leaks from one drawing to another when the
// user switches, a conflict copy is made, or a drawing is deleted mid-save.
const drawingState = new Map(); // drawing id → 'saving' | 'saved' | 'unsaved' | 'conflict'
function showSave(state) {
  const s = sessionOnly ? 'session' : state;
  saveStateLine.dataset.state = s || '';
  saveStateLine.textContent = s ? t(SAVE_TEXT[s] || '') : '';
}
// Records a drawing's state and, if it is the one on screen, shows it.
function setDrawingState(id, state) {
  if (state == null) drawingState.delete(id);
  else drawingState.set(id, state);
  if (id === drawings.active) showSave(state ?? null);
}
// After showActive(): the active drawing was just loaded from storage (we flush before switching), so its chip
// reflects that truth — Saved if it has a stored scene, blank if it is still empty — overriding any stale state.
function syncSaveChip() {
  const id = drawings.active;
  const state = base !== null ? 'saved' : null;
  if (state == null) drawingState.delete(id);
  else drawingState.set(id, state);
  showSave(state);
}

// The drawings kept in this browser (see drawings.js and store.js). Storage that can't be read (blocked site data)
// leaves just the one drawing open, until the tab closes.
const ls = (() => { try { return localStorage; } catch { return null; } })();
const memory = new Map();
const storage = ls || { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) };
const drawings = loadIndex(storage, `${t('Drawing')} 1`);
try { saveIndex(storage, drawings); } catch { /* full storage: the open drawing still works */ }
let scenes = null; // the scene store, once open
const LIBRARY_ID = '_library';

// The open drawing's text as this tab last read or wrote it: a save writes only if the stored one is still this
// (see store.js, swap), so two tabs on the same drawing never overwrite each other's work.
let base = null;

// The open drawing as stored, or null.
async function saved() {
  base = null;
  try {
    const raw = await readActive(scenes, drawings);
    base = raw;
    return raw ? parseScene(raw) : null;
  } catch {
    return null;
  }
}

// Saves the open drawing; true once it is safely stored. If another tab changed this drawing since this tab read
// it, this tab's version is kept as a new drawing (a conflict copy), which this tab goes on with; the other tab's
// version stays where it was. A failure says so and leaves the change waiting (see flush).
// Conflict copies made in this session, so the drawings list can mark them.
const conflictIds = new Set();
// Stores the scene; returns 'saved', 'conflict' (another tab changed it, so this version became a copy) or false
// (a failure, the change stays waiting). The caller (saveNow) records the state against the right drawing id.
async function store(scene) {
  let text;
  try {
    text = serializeScene(scene);
  } catch {
    notify(t('This drawing passes what a file can hold, so it could not be saved.'));
    return false;
  }
  try {
    if (await scenes.swap(drawings.active, base, text)) {
      base = text;
      return 'saved';
    }
    const name = `${activeOf(drawings)?.name || t('Drawing')} (${t('conflict copy')})`;
    const id = await createDrawing(storage, scenes, drawings, name, scene);
    conflictIds.add(id);
    base = text;
    renderDrawings();
    notify(fill(t('This drawing was changed in another tab. Your version was kept as "{name}".'), { name: activeOf(drawings)?.name || name }));
    return 'conflict';
  } catch {
    notify(t('Could not save in this browser. Use "Save" so you do not lose the drawing.'));
    return false;
  }
}
// The file name for Save and exports: the open drawing's name.
const fileName = () => (activeOf(drawings)?.name || 'drawing').replace(/[\\/:*?"<>|]+/g, '-');

let timer = 0;
let pending = null; // the scene waiting to be saved
// The canvas ignores input until the stored drawing is in place (a few milliseconds), so nothing drawn is lost.
$('canvas').inert = true;
const editor = createEditor($('canvas'), {
  scene: emptyScene(),
  onChange: (scene) => {
    clearTimeout(timer);
    pending = scene;
    setDrawingState(drawings.active, 'saving');
    timer = setTimeout(flush, 400);
  },
  // The G key: remembered like the menu's switch.
  onGridChange: (on) => setGridPref(on),
  // The library lives with the drawings (in IndexedDB), under an id no drawing can have.
  library: {
    load: async () => (scenes ? scenes.get(LIBRARY_ID) : null),
    save: async (text) => { if (scenes) await scenes.set(LIBRARY_ID, text); },
  },
  onNotice: (text) => notify(text),
  t,
});
editor.focus();
// The site's editor fills the viewport, so it opts into the engine's safe-area insets (notch, home indicator).
// An embedded editor (Snowlog) does not add this class and keeps its plain offsets.
editor.root.classList.add('sk-safe-area');

// Returning focus after a dialog closes. Native <dialog> returns focus to the control that opened it, but the
// menu/help/text-to-diagram handlers used to force it onto the canvas, which a keyboard or screen-reader user
// loses track of. The opener is kept per dialog (a WeakMap), not in one shared variable: opening Help or
// Text-to-diagram from the menu used to overwrite the single opener, and the menu's later async close handler
// then cleared it, so closing the second dialog fell back to the canvas instead of the menu button.
const openerOf = new WeakMap();
function rememberOpener(dialog) {
  openerOf.set(dialog, document.activeElement instanceof HTMLElement ? document.activeElement : null);
}
function restoreOpener(dialog) {
  const o = openerOf.get(dialog);
  openerOf.delete(dialog);
  // A focusable, still-visible opener (not one hidden inside a closed dialog); otherwise the canvas.
  if (o && o.isConnected && o.offsetParent !== null && o !== document.body) o.focus();
  else editor.focus();
}
// Opens a dialog from the menu, waiting for the menu to finish closing first, so the opener recorded for the new
// dialog is the menu button (which the menu's close handler focuses), not a control inside the vanishing menu.
function openFromMenu(open) {
  if (menu.open) {
    menu.addEventListener('close', open, { once: true });
    closeMenu();
  } else {
    open();
  }
}

function download(data, name, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Saves the open drawing now (not 400 ms later), before another one takes its place. Resolves true when nothing
// is left unsaved. The change stays waiting until it is safely stored: if saving fails, the caller stays on this
// drawing (the notice offers "Save"), and the next change or flush tries again. Saves run one after another.
let saving = Promise.resolve(true);
function flush() {
  clearTimeout(timer);
  saving = saving.then(saveNow, saveNow);
  return saving;
}
async function saveNow() {
  if (!pending) return true;
  if (!scenes) return false;
  const scene = pending;
  const id = drawings.active; // the drawing being saved (store() may switch to a conflict copy)
  const outcome = await store(scene);
  if (!outcome) {
    setDrawingState(id, 'unsaved');
    return false;
  }
  if (pending === scene) pending = null; // a change made while saving is still waiting
  try { touch(storage, drawings); } catch { /* the list's dates only */ }
  // Record against the drawing now active: on a conflict that is the copy; otherwise the one we saved. Only mark it
  // done when nothing is still waiting (a change made during the save already set it back to "Saving").
  if (!pending) setDrawingState(drawings.active, outcome === 'conflict' ? 'conflict' : 'saved');
  return !pending;
}
// Shows the drawing that is open now (after creating, opening or deleting one).
// While the next drawing loads (a few milliseconds) the canvas ignores input, so nothing drawn then is lost.
// While a drawing is being shown for the first time its id is kept here, and taken away once it has been painted:
// a drawing that makes the page crash (a hostile file) isn't opened again on the next start.
const SHOWING_KEY = 'sketch.showing';
async function showActive() {
  $('canvas').inert = true;
  try {
    const scene = (await saved()) || emptyScene();
    try { storage.setItem(SHOWING_KEY, drawings.active); } catch { /* storage blocked: no guard */ }
    editor.setScene(scene);
    requestAnimationFrame(() => requestAnimationFrame(() => { try { storage.removeItem(SHOWING_KEY); } catch { /* as above */ } }));
  } finally {
    $('canvas').inert = false;
  }
  renderDrawings();
  editor.focus();
  syncSaveChip(); // show THIS drawing's state, not the one we came from
}

// Opens the scene store, moves what older versions kept in localStorage into it, and shows the open drawing.
(async () => {
  scenes = await openSceneStore((() => { try { return globalThis.indexedDB; } catch { return null; } })(), ls);
  // No real storage (IndexedDB and localStorage both blocked): warn, persistently, that work lives only in this
  // tab. `ls` being null means even the drawings list is in a memory map.
  sessionOnly = scenes.kind === 'memory' || !ls;
  if (sessionOnly) {
    $('memory-banner').hidden = false;
    showSave('session');
  }
  try { await migrate(storage, scenes, drawings); } catch { /* left for next time; the old copy stays */ }
  try { await recover(storage, scenes, drawings, t('Recovered')); } catch { /* nothing to add */ }
  let stuck = null;
  try { stuck = storage.getItem(SHOWING_KEY); } catch { /* no guard */ }
  if (stuck && stuck === drawings.active) {
    try {
      await createDrawing(storage, scenes, drawings, nextName(drawings, t('Drawing')));
      notify(t('The last drawing could not be shown, so a new one was opened. The other one is still in the menu.'));
    } catch { /* full storage: show it anyway */ }
  }
  await showActive();
})();
// Another tab added, renamed or deleted drawings: this tab's list follows, so its next save doesn't undo them.
addEventListener('storage', (ev) => {
  if (ev.key !== INDEX_KEY) return;
  refreshIndex(storage, drawings);
  renderDrawings();
});
// Leaving the page (or hiding it) saves at once.
addEventListener('pagehide', () => {
  flush();
  // Leaving normally (a reload before the first paint, too) isn't a crash: a crash never gets here.
  try { storage.removeItem(SHOWING_KEY); } catch { /* storage blocked */ }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

// Opening a file makes a new drawing with it: the one open stays in the list.
async function openFile(file) {
  let scene;
  if (file.size > MAX_FILE_BYTES) return notify(t('That file is too big to open (more than 100 MB).'));
  try {
    scene = parseScene(await file.text());
  } catch {
    return notify(t('That file is not a sketch or Excalidraw drawing.'));
  }
  $('canvas').inert = true;
  if (!(await flush())) {
    $('canvas').inert = false;
    return;
  }
  try {
    await createDrawing(storage, scenes, drawings, file.name.replace(/\.(sketch|excalidraw|json)$/i, ''), scene);
    await showActive();
    notify(fill(t('Opened "{name}": {n} elements.'), { name: file.name, n: scene.elements.length }));
  } catch {
    $('canvas').inert = false;
    notify(t('Could not keep another drawing in this browser (its storage is full): delete some first.'));
  }
}

$('new').addEventListener('click', async () => {
  $('canvas').inert = true;
  if (!(await flush())) {
    $('canvas').inert = false;
    return;
  }
  try {
    await createDrawing(storage, scenes, drawings, nextName(drawings, t('Drawing')));
    await showActive();
  } catch {
    $('canvas').inert = false;
    notify(t('Could not keep another drawing in this browser (its storage is full): delete some first.'));
  }
});

// --- The list of drawings in the menu ---
const drawingList = $('drawings');
function renderDrawings() {
  drawingList.replaceChildren(...drawings.list.map((d) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'drawer-item drawing-item';
    b.textContent = d.name;
    if (d.id === drawings.active) b.setAttribute('aria-current', 'true');
    if (conflictIds.has(d.id)) {
      b.classList.add('drawing-conflict');
      b.title = t('Kept as a conflict copy because another tab changed the original.');
    }
    b.addEventListener('click', async () => {
      if (d.id === drawings.active) return closeMenu();
      $('canvas').inert = true;
      // A drawing that couldn't be saved stays open (its notice offers "Save"), and so it does if the list can't
      // be written.
      let moved = false;
      if (await flush()) {
        try {
          moved = openDrawing(storage, drawings, d.id);
        } catch {
          notify(t('Could not save in this browser. Use "Save" so you do not lose the drawing.'));
        }
      }
      if (!moved) {
        $('canvas').inert = false;
        return;
      }
      // Close first, then show: closing returns focus to the opener, and showActive() then focuses the canvas.
      closeMenu();
      await showActive();
    });
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
}
$('rename').addEventListener('click', () => {
  const d = activeOf(drawings);
  const name = window.prompt(t('Name of this drawing:'), d?.name || '');
  if (name === null || !d) return;
  renameDrawing(storage, drawings, d.id, name);
  renderDrawings();
});
$('delete').addEventListener('click', async () => {
  const d = activeOf(drawings);
  if (!d || !window.confirm(fill(t('Delete "{name}" from this browser? It can\'t be undone (Save it first if you want to keep a copy).'), { name: d.name }))) return;
  clearTimeout(timer);
  pending = null;
  drawingState.delete(d.id); // no stale "Saving…"/state from the drawing being deleted
  $('canvas').inert = true;
  await saving; // a save under way finishes first, so it can't bring the drawing back
  try {
    await deleteDrawing(storage, scenes, drawings, d.id, `${t('Drawing')} 1`);
  } catch { /* the index already moved on; a scene left behind is harmless */ }
  await showActive();
});
$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (ev) => {
  const [file] = ev.target.files;
  ev.target.value = '';
  if (file) openFile(file);
});
$('save').addEventListener('click', () => {
  let text;
  try {
    text = serializeScene(editor.getScene());
  } catch {
    return notify(t('This drawing passes what a file can hold, so it could not be saved.'));
  }
  download(text, `${fileName()}.sketch`, 'application/json');
  notify(t('Downloaded. You can open it again with "Open…".'));
});
// What PNG and SVG export: the whole drawing, or only the selection when that box is ticked. A selected frame
// exports what is inside it, cut to the frame (without its border and title).
function exportScene() {
  const scene = editor.getScene();
  if (!$('only-selection').checked) return { scene };
  const sel = editor.getSelectionWithFrames();
  const frames = sel.filter((e) => e.type === 'frame');
  const elements = sel.filter((e) => e.type !== 'frame');
  if (frames.length === 1) {
    const f = frames[0];
    return { scene: { ...scene, elements }, box: { x: f.x, y: f.y, w: f.w, h: f.h }, padding: 0 };
  }
  return { scene: { ...scene, elements: frames.length ? elements : sel } };
}
$('png').addEventListener('click', async () => {
  const { scene, box, padding } = exportScene();
  if (!scene.elements.length && !box) return notify(t($('only-selection').checked ? 'Nothing is selected.' : 'The drawing is empty.'));
  const png = await toPngBlob(document, scene, { background: !$('transparent').checked, box, padding });
  if (!png) return notify(t('This browser could not make the PNG. Try SVG instead.'));
  download(png, `${fileName()}.png`, 'image/png');
});
// Copy as PNG: the selection if there is one, otherwise the whole drawing, ready to paste in a chat or a document.
async function copyPng() {
  const sel = editor.getSelection();
  const scene = { ...editor.getScene(), ...(sel.length ? { elements: sel } : {}) };
  if (!scene.elements.length) return notify(t('The drawing is empty.'));
  const transparent = $('transparent').checked;
  if (!navigator.clipboard?.write || !globalThis.ClipboardItem) return notify(t('This browser cannot copy images. Use "PNG" instead.'));
  try {
    // The PNG goes in as a promise so the copy still counts as part of the click (Safari asks for that).
    const blob = toPngBlob(document, scene, { background: !transparent }).then((b) => b || Promise.reject(new Error('png')));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    notify(t(sel.length ? 'Selection copied as PNG.' : 'Drawing copied as PNG.'));
  } catch {
    notify(t('Could not copy the image. Use "PNG" instead.'));
  }
}
$('copy-png').addEventListener('click', copyPng);

$('excalidraw').addEventListener('click', () => {
  const { scene } = exportScene();
  if (!scene.elements.length) return notify(t($('only-selection').checked ? 'Nothing is selected.' : 'The drawing is empty.'));
  download(`${JSON.stringify(toExcalidraw(scene))}\n`, `${fileName()}.excalidraw`, 'application/json');
  notify(t('Downloaded. You can open it in Excalidraw, or again here with "Open…".'));
});

// PDF: one page per frame (as in presentation mode), or the whole drawing on one page. Pages are rendered and
// encoded one at a time (encodePdfPages), each page's full-resolution bitmap freed before the next, so a large
// deck can't freeze or exhaust the tab; a modal dialog shows "page N of M" and lets the user cancel.
const pdfDialog = $('pdf-dialog');
const pdfProgress = $('pdf-progress');
const pdfBar = $('pdf-bar');
// Per-run cancellation, not a shared boolean: each export gets its own token, so a later export can never undo an
// earlier run's cancellation and a run only ever closes its own dialog. `pdfRun` also guards against re-entry.
let pdfRun = null; // the active run's token, or null when idle
$('pdf-cancel').addEventListener('click', () => { if (pdfRun) pdfRun.cancelled = true; });
// Esc on the modal: keep it open (preventDefault) and cancel this run, so the dialog never closes out from under a
// render still in flight — the run itself closes it once the in-flight page settles, and no second export can start
// meanwhile (the modal stays up and pdfRun stays set).
pdfDialog.addEventListener('cancel', (ev) => { ev.preventDefault(); if (pdfRun) pdfRun.cancelled = true; });
pdfDialog.addEventListener('close', () => restoreOpener(pdfDialog));
// Yield between pages so the dialog repaints and the Cancel/Esc is handled before the next page is rendered.
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
// The drawing's TRUE number of PDF pages — one per top-level frame (a frame not inside another), or the whole
// drawing (1) when there are none — computed BEFORE the engine's slideFrames() caps it at MAX_SLIDES. Mirrors
// slideFrames' definition of a slide, so a drawing with more pages than the budget is reported rather than
// silently truncated to the first MAX_PDF_PAGES.
function pdfPageCount(elements) {
  const frames = elements.filter((e) => e.type === 'frame');
  if (!frames.length) return 1;
  const top = frames.filter((f) => !frames.some((g) => g !== f && inFrame([f], g).length));
  return top.length || 1;
}

$('pdf').addEventListener('click', async () => {
  if (pdfRun) return; // an export is already in flight: don't start a second one (re-entry guard)
  const scene = editor.getScene();
  if (!scene.elements.length) return notify(t('The drawing is empty.'));
  const run = { cancelled: false };
  pdfRun = run;
  const frames = slideFrames(scene.elements); // the pages to render (already capped at MAX_SLIDES by the engine)
  const realPages = pdfPageCount(scene.elements); // the true count, for the budget check (may exceed the cap)
  pdfProgress.textContent = fill(t('Page {n} of {m}…'), { n: 1, m: frames.length });
  pdfBar.max = frames.length;
  pdfBar.value = 0;
  rememberOpener(pdfDialog);
  pdfDialog.showModal();
  let pages = null;
  try {
    pages = await encodePdfPages(frames, {
      totalPages: realPages, // check the budget against the real page count, not the already-capped frames array
      renderPage: (frame) => toImageBlob(document, { ...scene, elements: slideElements(scene.elements, frame) }, {
        type: 'image/jpeg', quality: 0.9, scale: 2, hideFrames: true, background: true,
        ...(frame ? { box: bounds(frame), padding: 0 } : {}),
      }),
      decode: (blob) => createImageBitmap(blob),
      onProgress: (done, total) => {
        pdfProgress.textContent = fill(t('Page {n} of {m}…'), { n: done, m: total });
        pdfBar.value = done;
      },
      shouldCancel: () => run.cancelled,
      yieldTo: nextFrame,
    });
    download(makePdf(pages, { title: fileName(), maxBytes: MAX_PDF_BYTES }), `${fileName()}.pdf`, 'application/pdf');
    notify(fill(t('PDF made: {n} pages.'), { n: pages.length }));
  } catch (e) {
    const code = e && e.code;
    if (code === 'cancelled') notify(t('PDF export cancelled.'));
    else if (code === 'too_many_pages') notify(fill(t('This drawing has more frames than a PDF export can hold ({max}). Export fewer frames or split the drawing.'), { max: e.max }));
    else if (code === 'too_big') notify(t('This drawing is too large to export as a PDF. Export fewer frames or split the drawing.'));
    else notify(t('This browser could not make the PDF.'));
  } finally {
    pages = null; // free the accumulated JPEG pages at once, whatever happened
    pdfRun = null; // this run is done: a new export may start
    if (pdfDialog.open) pdfDialog.close();
  }
});

$('svg').addEventListener('click', () => {
  const { scene, box, padding } = exportScene();
  if (!scene.elements.length && !box) return notify(t($('only-selection').checked ? 'Nothing is selected.' : 'The drawing is empty.'));
  download(toSvgString(scene, { background: !$('transparent').checked, box, padding }), `${fileName()}.svg`, 'image/svg+xml');
});

// --- Text to diagram: a dialog to write or paste the text, with examples and a live count ---
const EXAMPLES = {
  list: 'Product\n  Web\n    Editor\n    Side menu\n  Desktop\n    Windows\n    macOS\n  Portable file',
  mermaid: 'graph LR\n  A[Idea] --> B{Worth it?}\n  B -->|Yes| C[Sketch it]\n  B -- No --> D([Drop it])\n  C --> E[Build it]\n  subgraph Work\n    C\n    E\n  end',
  arrows: 'Browser -> DNS: lookup\nDNS -> Browser: address\nBrowser -> Server: request\nServer -> Browser: page',
};
const tdDialog = $('td-dialog');
const tdText = $('td-text');
function tdCount() {
  const g = tdText.value.trim() ? parseText(tdText.value) : null;
  $('td-insert').disabled = !g;
  $('td-count').textContent = g ? fill(t('{n} boxes, {e} arrows'), { n: g.nodes.length, e: g.edges.length }) : tdText.value.trim() ? t('Not a diagram yet: write two lines or more.') : '';
}
tdText.addEventListener('input', tdCount);
for (const b of document.querySelectorAll('.td-example')) {
  b.addEventListener('click', () => {
    tdText.value = EXAMPLES[b.dataset.example] || '';
    tdCount();
    tdText.focus();
  });
}
function openTextDiagram() {
  tdCount();
  rememberOpener(tdDialog);
  tdDialog.showModal();
  tdText.focus();
}
$('text-diagram').addEventListener('click', () => openFromMenu(openTextDiagram));
tdDialog.addEventListener('close', () => {
  if (tdDialog.returnValue !== 'insert') return restoreOpener(tdDialog);
  const r = editor.insertText(tdText.value, { direction: $('td-direction').value || undefined });
  if (r) {
    notify(fill(t('Drawn: {n} boxes, {e} arrows.'), { n: r.nodes, e: r.edges }));
    tdText.value = '';
  }
  editor.focus();
});

// --- Help: a short guide and every shortcut, from the menu or with "?" ---
const helpDialog = $('help-dialog');
function openHelp() {
  if (helpDialog.open || document.fullscreenElement || document.querySelector('dialog[open]')) return;
  rememberOpener(helpDialog);
  helpDialog.showModal();
  helpDialog.querySelector('.drawer-close').focus();
}
$('help').addEventListener('click', () => openFromMenu(openHelp));
helpDialog.addEventListener('close', () => restoreOpener(helpDialog));
document.addEventListener('keydown', (ev) => {
  if (ev.key !== '?' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const el = ev.target;
  if (el instanceof Element && (el.closest('input, textarea, select') || el.isContentEditable)) return;
  ev.preventDefault();
  openHelp();
});

// --- Templates: each opens as a new drawing, drawn from its text ---
for (const id of Object.keys(TEMPLATES)) {
  const tpl = template(id, lang);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'drawer-item';
  b.dataset.template = id;
  b.textContent = tpl.name;
  b.addEventListener('click', async () => {
    closeMenu();
    $('canvas').inert = true;
    if (!(await flush())) {
      $('canvas').inert = false;
      return;
    }
    try {
      await createDrawing(storage, scenes, drawings, tpl.name);
      await showActive();
      editor.insertText(tpl.text, { direction: tpl.direction, keepSelected: false });
      editor.zoomToFit();
    } catch {
      $('canvas').inert = false;
      notify(t('Could not keep another drawing in this browser (its storage is full): delete some first.'));
    }
  });
  $('templates').append(b);
}

// --- The side menu: file actions and options ---
const menu = $('menu');
const menuButton = $('menu-button');
function openMenu() {
  syncMenu();
  rememberOpener(menu);
  menu.showModal();
  menuButton.setAttribute('aria-expanded', 'true');
}
function closeMenu() {
  if (menu.open) menu.close();
}
menu.addEventListener('close', () => {
  menuButton.setAttribute('aria-expanded', 'false');
  restoreOpener(menu);
});
menuButton.addEventListener('click', openMenu);
$('menu-close').addEventListener('click', closeMenu);
// A click on the backdrop (outside the panel) closes it.
menu.addEventListener('click', (ev) => {
  if (ev.target !== menu) return;
  const r = menu.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) closeMenu();
});
// The file actions close the menu once done.
for (const id of ['new', 'save', 'png', 'svg', 'excalidraw', 'pdf', 'copy-png']) $(id).addEventListener('click', () => setTimeout(closeMenu, 0));
$('file').addEventListener('change', closeMenu);

// Appearance: system, light or dark, remembered in this browser.
// Reading localStorage itself can throw (blocked site data): the preferences then last until the tab closes.
const prefsStorage = (() => { try { return localStorage; } catch { return null; } })();
let prefs = loadPrefs(prefsStorage);
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyAppearance() {
  const a = prefs.appearance;
  if (a === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = a;
  editor.setTheme(a);
  const dark = a === 'dark' || (a === 'system' && darkQuery.matches);
  $('background-note').hidden = !dark;
}
for (const input of document.querySelectorAll('input[name="appearance"]')) {
  input.addEventListener('change', () => {
    prefs = { ...prefs, appearance: input.value };
    savePrefs(prefsStorage, prefs);
    applyAppearance();
  });
}
darkQuery.addEventListener('change', applyAppearance);

// Language: the interface is built once in it, so a change reloads the page (the drawing is already saved).
for (const input of document.querySelectorAll('input[name="lang"]')) {
  input.addEventListener('change', () => {
    prefs = { ...prefs, lang: input.value };
    savePrefs(prefsStorage, prefs);
    flush().then((ok) => { if (ok) location.reload(); });
  });
}

// Grid: shown on screen only, remembered in this browser.
function setGridPref(on) {
  prefs = { ...prefs, grid: on };
  savePrefs(prefsStorage, prefs);
  $('grid').checked = on;
}
$('grid').addEventListener('change', () => {
  editor.setGrid($('grid').checked);
  setGridPref($('grid').checked);
});
editor.setGrid(prefs.grid);

// Canvas background: saved with the drawing and undoable.
const swatches = $('backgrounds');
for (const [color, label] of BACKGROUNDS) {
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'background';
  input.value = color;
  const chip = document.createElement('span');
  chip.className = 'drawer-swatch';
  chip.style.backgroundColor = color;
  const name = document.createElement('span');
  name.className = 'visually-hidden';
  name.textContent = t(label);
  const wrap = document.createElement('label');
  wrap.title = t(label);
  wrap.append(input, chip, name);
  input.addEventListener('change', () => editor.setBackground(color));
  swatches.append(wrap);
}

// The menu shows the current choices each time it opens.
function syncMenu() {
  renderDrawings();
  for (const input of document.querySelectorAll('input[name="lang"]')) input.checked = input.value === prefs.lang;
  for (const input of document.querySelectorAll('input[name="appearance"]')) input.checked = input.value === prefs.appearance;
  $('grid').checked = prefs.grid;
  const bg = editor.getScene().background;
  for (const input of swatches.querySelectorAll('input')) input.checked = input.value === bg;
}
applyAppearance();

// Shortcuts for the file actions: Ctrl+S saves, Ctrl+O opens (Cmd on a Mac), Alt+Shift+C copies as PNG
// (Ctrl/Cmd+Shift+C belongs to the browser's inspector). By key position, so other layouts work too.
document.addEventListener('keydown', (ev) => {
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && !ev.altKey && !ev.shiftKey && ev.code === 'KeyS') {
    ev.preventDefault();
    $('save').click();
  } else if (mod && !ev.altKey && !ev.shiftKey && ev.code === 'KeyO') {
    ev.preventDefault();
    $('file').click();
  } else if (!mod && ev.altKey && ev.shiftKey && ev.code === 'KeyC') {
    ev.preventDefault();
    copyPng();
  }
});

// Dropping a file on the page opens it.
window.addEventListener('dragover', (ev) => {
  if (ev.dataTransfer?.types.includes('Files')) ev.preventDefault();
});
window.addEventListener('drop', (ev) => {
  const [file] = ev.dataTransfer?.files || [];
  if (!file) return;
  ev.preventDefault();
  // A picture goes into the drawing; anything else is opened as a drawing.
  if (file.type.startsWith('image/')) editor.insertImage(file);
  else openFile(file);
});

// Offline: the site is kept in the browser (service worker). Trusted Types: only sw.js is allowed.
const TT = globalThis.trustedTypes?.createPolicy('sketch', {
  createScriptURL: (u) => {
    if (u !== 'sw.js') throw new Error('script_not_allowed');
    return u;
  },
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register(TT ? TT.createScriptURL('sw.js') : 'sw.js').catch(() => {});
}
