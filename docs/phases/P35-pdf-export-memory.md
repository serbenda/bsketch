# P35 — Memory-bounded PDF export (one page at a time, a budget, cancel)

- **Stage:** after 2.0 (fixes and small improvements)
- **Status:** ⏳ in progress
- **Issue:** —
- **Owner approvals:** 2026-12-21 — the owner asked to keep working through the backlog; this is the audit's
  PDF-export memory item ("PDF export accumulates up to 500 full-res JPEG pages then copies the whole buffer;
  large decks can freeze/exhaust the tab").
- **Dates:** 2026-12-21 → 2026-12-21

## Goal
Exporting a large deck to PDF no longer freezes or exhausts the tab: pages are rendered and encoded one at a time
with each page's full-resolution bitmap freed before the next, the export is bounded by a page and a byte budget
with a clear message when exceeded, and it shows cancellable "page N of M" progress — while producing the exact
same PDF bytes for a deck that fits the budget.

## Scope (this is **site** code only — the drawing engine does not change)
**In:**
- `js/pdf.js` (site): keep the pure `makePdf(pages, opts)` writer **byte-identical** for in-budget decks; add a
  defensive optional `maxBytes` (default `Infinity`, so existing output is unchanged) that throws `too_big` before
  building when the images pass it. Add a pure, DOM-free, dependency-injected `encodePdfPages(frames, opts)` that
  encodes slides one at a time: render → decode to read width/height → read the JPEG bytes → **free the
  full-resolution bitmap** (`bmp.close()`) before the next page, accumulating only the (small) JPEG byte arrays;
  it enforces `maxPages`/`maxBytes`, reports progress, is cancellable and yields to the event loop between pages.
  Named constants `MAX_PDF_PAGES` (= the engine's `MAX_SLIDES`, 500) and `MAX_PDF_BYTES` (128 MiB of JPEG bytes).
- `js/app.js` (site): rewire the PDF button to drive `encodePdfPages` with the real browser encoders
  (`toImageBlob` + `createImageBitmap`), show a small modal progress dialog ("Making the PDF…", "Page N of M…", a
  progress bar) with a Cancel button, yield (`requestAnimationFrame`) between pages so the UI stays responsive and
  cancel is handled, free the accumulated pages on failure/cancel, and map the budget/cancel errors to clear
  notices. `makePdf` gets `MAX_PDF_BYTES` as a second line of defence.
- `index.html` + `css/styles.css` (site): the progress dialog, reusing the existing `.td-dialog`/`.td-actions`
  patterns (accessible: `aria-live` progress text, a Cancel button, Esc cancels).
- `js/i18n.js` (site translations; Snowlog passes its own `t`, so this file never reaches the engine): the new
  UI strings in all eight languages.
- Tests: unit for `makePdf` (in-budget output byte-identical; the `maxBytes` rejection path) and for
  `encodePdfPages` (never more than one bitmap alive; each page freed, the last one too; `too_many_pages`,
  `too_big` and `cancelled` paths free the bitmap); e2e for a multi-frame export (valid download) and the cancel
  path.

**Out:**
- A worker-based (off-main-thread) renderer. Would remove the remaining per-page main-thread cost, but needs the
  engine's render path in a worker (OffscreenCanvas) — a larger, engine-touching change; the yield between pages
  keeps the tab responsive in the meantime.
- Changing the PDF format or `makePdf`'s output for in-budget decks (hard constraint), and any engine file
  (`js/scene.js`, `js/editor.js`, `js/render.js`, `js/stroke.js`, `css/sketch.css`) — so Snowlog is untouched.
- The existing export options' behaviour (`transparent`, `only-selection`): PDF already ignores them (it exports
  every frame on a solid background) and that is unchanged.

## Acceptance criteria
- [ ] Pages are rendered/encoded one at a time and each page's full-resolution bitmap is freed before the next
  (peak ≈ one page's pixels + the accumulated JPEG byte arrays, not all full-res bitmaps at once) — unit test on
  `encodePdfPages` asserts at most one bitmap alive and all freed.
- [ ] A page budget (`MAX_PDF_PAGES`) and a byte budget (`MAX_PDF_BYTES`), both named constants; exceeding either
  shows a clear notice instead of freezing — unit tests on the rejection paths.
- [ ] A cancellable modal progress dialog shows "page N of M"; Cancel (or Esc) frees everything and downloads
  nothing — e2e asserts no blob is created and a cancelled notice is shown.
- [ ] `makePdf` output is byte-identical for an in-budget deck (unit test compares the default and the `maxBytes`
  calls); the PDF the menu produces for a normal deck is unchanged.
- [ ] No engine file changed; licence markers intact.
- [ ] `npm test` and `npm run test:e2e` pass; Semgrep p/default clean; record/guard/githooks scripts pass;
  portable build OK.

## Plan
1. `docs: plan P35` (this file).
2. `js/pdf.js`: add `MAX_PDF_PAGES`, `MAX_PDF_BYTES`, the optional `maxBytes` guard in `makePdf` (default
   `Infinity`), and `encodePdfPages` (DI: `renderPage`, `decode`, `onProgress`, `shouldCancel`, `yieldTo`).
3. `js/app.js`: rewire the PDF handler to use `encodePdfPages` + the progress dialog + cancel; `index.html` and
   `css/styles.css` for the dialog; `js/i18n.js` for the strings.
4. Tests (unit + e2e), then verify (`npm test`, `npm run test:e2e`, Semgrep, record/guard/githooks, portable
   build) and `docs: close P35` (STATE, ROADMAP, CHANGELOG, Result).

## Security impact
None new. No new entry point, dependency or network access: PDF export reads the already-validated in-memory
scene and writes a file, as before (THREAT_MODEL "Out" flow, "Denial of service with huge files"). It tightens an
existing control — the "at most 500 slides" cap already bounds page count; this adds a byte budget and frees each
page's pixels as it goes, so an attacker-supplied drawing cannot drive the tab to OOM through the PDF path. No new
THREAT_MODEL entry point; the DoS row's existing "at most 500 slides" bound is reinforced, not changed.

## Risks and open questions
- `MAX_PDF_BYTES` (128 MiB of JPEG bytes) could reject a genuinely huge deck of photo-dense slides. Mitigated by a
  clear message telling the user to export fewer frames or split the drawing; 500 ordinary diagram slides stay
  well within it. The page cap equals the engine's `MAX_SLIDES`, so in practice the byte budget is the binding
  guard; the page cap is kept as a self-contained, independently testable ceiling in `pdf.js`.

---

## Result
<!-- Filled in with /close-phase. -->
- **What was done:**
- **How it was tested:**
- **What was left out and why:**
- **Lessons learned:**
- **PR:** #
