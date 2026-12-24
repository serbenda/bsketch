# Worklog

> The **context** of each change: what, why, what was rejected, commits, how it was tested and what is pending.
> Maintained by the agent with the `record-changes` skill. New entries **on top**.
> In full mode, user-visible changes go once per phase in [CHANGELOG.md](../CHANGELOG.md); the current status is in [STATE.md](STATE.md).

<!--
## YYYY-MM-DD — Short title of the change
- **Phase / issue:** P03 · #12 (or "—")
- **What:**
- **Why:**
- **Rejected:**
- **Files:**
- **Commits:**
- **Tested:**
- **Pending:**
-->

## 2026-12-21 — P35 review 2: revert the site-side page count, keep the byte budget, harden the guard
- **Phase / issue:** P35
- **What:** (site only — no engine file changed) Course-correction after a second Codex pass showed the
  `pdfPageCount`/`totalPages` approach (review 1) made things worse.
  1. Reverted the site-side page-count path entirely: removed `pdfPageCount` (and its `inFrame` import) from
     `js/app.js`, the `totalPages`/`maxPages` options and the `MAX_PDF_PAGES` constant from `js/pdf.js`, and the
     `too_many_pages` error and notice. Correctly erroring on ">500 pages" needs the engine's `slideFrames` to
     report that it truncated (it scans the first 2000 frames, then caps at 500); recomputing it site-side is
     either O(n²) (an ~11.5 s freeze on 20k frames — reintroducing the DoS) or divergent from what the renderer
     actually produces. So PDF export now renders exactly the frames `slideFrames()` returns (≤500); the engine's
     500-slide cap is pre-existing, app-wide behaviour (presentation mode caps identically), not a P35 error.
  2. Kept the real, site-computable memory guard: `MAX_PDF_BYTES` (128 MiB) accumulated-JPEG budget →
     `too_big` with the clear notice. Kept one-page-at-a-time sequential rendering and the per-run cancel token.
  3. Hardened the re-entry guard: the `try/finally` now starts immediately after `pdfRun = run`, so every setup
     step (slide discovery, progress setup, `rememberOpener`, `showModal`) is covered; an `opened` flag tracks
     whether `showModal` actually opened the dialog (only then is it closed); and `finally` clears the guard only
     when `pdfRun === run`. A synchronous throw in setup (e.g. a `showModal` `InvalidStateError`) no longer leaves
     `pdfRun` stuck, so a later export still works.
- **Why:** the reviewers passed P35 but the second Codex pass flagged that review 1's page-count error was a
  regression — a DoS (O(n²)) or a divergence from the renderer — and that a setup throw could strand the in-flight
  guard. Reverting to the engine's existing cap and keeping only the byte budget removes both without touching the
  engine.
- **Rejected:** keeping any site-side slide-count recomputation (O(n²) DoS or renderer divergence — the honest fix
  needs the engine to expose a truncated flag from `slideFrames`, recorded as a deferred engine follow-up);
  erroring on >500 slides at all (it is pre-existing app-wide behaviour, identical to presentation mode, not a P35
  concern).
- **Files:** js/pdf.js (drop `MAX_PDF_PAGES`/`maxPages`/`totalPages`/`too_many_pages`), js/app.js (drop
  `pdfPageCount`/`inFrame`, guard moved to cover setup, `opened` flag, conditional guard clear), js/i18n.js
  (remove the now-unused "more frames…" string in all 8 languages), tests/pdf.test.mjs, tests/e2e/editor.e2e.mjs,
  docs/phases/P35-pdf-export-memory.md, docs/STATE.md, CHANGELOG.md
- **Commits:** this one (the course-correction).
- **Tested:** `npm test` 141 (removed the page-count/`totalPages` tests; kept `makePdf` byte-identical within a
  byte budget and rejects past it; `encodePdfPages` one page at a time with each freed; the byte-budget + no_pages
  rejections; cancel between pages frees the bitmap). `npm run test:e2e` 67 in Chrome (cancel downloads nothing;
  Esc keeps the modal up until the in-flight render settles then a fresh export works; a setup throw — `showModal`
  stubbed to throw for `#pdf-dialog` — leaves no stuck guard so a later export succeeds; the existing "PDF from the
  menu" stays green). Semgrep p/default clean on js/pdf.js, js/app.js (0 findings); check-records (STATE 146/150)
  and the check-records/guard/githooks self-tests pass; portable build OK (544 KB, 12 modules). No engine file
  changed; licence markers intact; `makePdf` output byte-identical for in-budget decks.
- **Pending:** the owner reviews and pushes; a proper "refuse/notify when the drawing has more slides than fit"
  needs the engine to expose a truncated flag from `slideFrames` — a deferred bsketch engine follow-up; so is
  explicit disposal of render.js's per-page canvas.

## 2026-12-21 — P35 review: fix the Codex adversarial pass's three PDF-export findings
- **Phase / issue:** P35
- **What:** (site only — no engine file changed) Fixed the three bugs the Codex adversarial review found in the
  P35 PDF export.
  1. [HIGH] The 500-page budget was checked against `slideFrames()`'s result, which the engine already caps at
     `MAX_SLIDES` (500), so a 501-frame deck silently exported 500 pages and dropped the rest. Now `js/app.js`
     computes the drawing's TRUE page count (`pdfPageCount` — top-level frames, mirroring `slideFrames`' slide
     definition, without the cap) and passes it to `encodePdfPages` as the new `totalPages` option, which the
     page-budget check uses instead of the capped array's length — so a 501-page drawing throws `too_many_pages`
     (→ the clear notice) and exports nothing. `scene.js` untouched (the count is derived site-side via the
     exported `inFrame`).
  2. [HIGH] Esc/cancel used a shared `pdfCancelled` boolean and didn't `preventDefault`, so Esc closed the modal
     while a render was still awaiting and a second export could start and reset the flag (concurrent runs,
     cancellation undone, one run's `finally` closing the other's dialog). Now each export has its own
     cancellation token (`pdfRun = { cancelled }`), the dialog's `cancel` handler calls `preventDefault()` and
     cancels only the active run (the run itself closes the dialog once the in-flight page settles), and a re-entry
     guard (`if (pdfRun) return`) blocks a second export while one is in flight.
  3. [MED] The engine's per-page render canvas (`js/render.js`, off-limits) is only GC-eligible, not explicitly
     freed. The render loop is strictly sequential (each page's blob + bitmap fully awaited before the next) and
     now single-in-flight (finding 2), so at most ONE render canvas exists at a time — that is the bound. Explicit
     disposal of render.js's internal canvas would need an engine change and is recorded as a deferred engine
     follow-up in the phase; the memory bound is stated honestly (peak ≈ one render canvas + one ImageBitmap +
     accumulated JPEG bytes ≤ `MAX_PDF_BYTES`, plus makePdf's brief concatenation copy).
- **Why:** the reviewers passed P35 but the Codex adversarial pass found these real bugs (two HIGH); fixing them
  keeps the memory bound honest and prevents silent page loss and concurrent-export corruption.
- **Rejected:** editing `js/scene.js` to expose an un-capped slide count (engine file, off-limits — derived
  site-side instead); an `AbortController` (a plain per-run token is enough and simpler, no listeners to tear
  down); claiming the render canvas is explicitly freed (it is not — it is bounded to one-at-a-time and
  GC-reclaimed, stated as such).
- **Files:** js/pdf.js (the `totalPages` budget option), js/app.js (`pdfPageCount`, `totalPages`, per-run token,
  `preventDefault`, re-entry guard), tests/pdf.test.mjs, tests/e2e/editor.e2e.mjs, docs/phases/P35-pdf-export-memory.md
- **Commits:** this one (the review fixes).
- **Tested:** `npm test` 142 (+1: `encodePdfPages` checks the page budget against the true count, not the capped
  array — 501 errors before rendering anything, 500 proceeds). `npm run test:e2e` 67 in Chrome (+2: Esc keeps the
  modal up until the in-flight render settles then a fresh export works and downloads; a 501-frame drawing errors
  with the "split the drawing" notice and downloads nothing). Semgrep p/default clean on js/pdf.js, js/app.js,
  js/i18n.js (0 findings); check-records (STATE 145/150), the check-records/guard/githooks self-tests pass;
  portable build OK (545 KB, 12 modules). No engine file (scene.js/editor.js/render.js/stroke.js/sketch.css)
  changed; licence markers intact; `makePdf` output still byte-identical for in-budget decks.
- **Pending:** the owner reviews and pushes; explicit disposal of render.js's per-page canvas remains a deferred
  bsketch engine follow-up (noted in the phase's *Out*).

## 2026-12-21 — P35: memory-bounded PDF export (one page at a time, a budget, cancel)
- **Phase / issue:** P35
- **What:** (site only — no engine file changed) Made PDF export unable to freeze or OOM the tab on a large deck.
  `js/pdf.js`: added a DOM-free, dependency-injected `encodePdfPages(frames, { renderPage, decode, onProgress,
  shouldCancel, yieldTo, maxPages, maxBytes })` that renders/encodes slides one at a time and frees each page's
  full-resolution bitmap (`bmp.close()`) before the next is rendered, so peak memory is ≈ one page's pixels + the
  accumulated (small) JPEG byte arrays, not all full-resolution bitmaps at once; it enforces the page and byte
  budgets (named constants `MAX_PDF_PAGES` = 500 = the engine's `MAX_SLIDES`, `MAX_PDF_BYTES` = 128 MiB), reports
  progress, is cancellable between pages and yields to the event loop between pages. `makePdf` kept byte-identical
  for in-budget decks, with a defensive optional `maxBytes` (default `Infinity`) that throws `too_big` before any
  buffer is built. `js/app.js`: the PDF button now drives `encodePdfPages` with the real browser encoders
  (`toImageBlob` + `createImageBitmap`), shows a small modal progress dialog ("Making the PDF…", "Page N of M…", a
  bar) with a Cancel button (Esc too), yields via `requestAnimationFrame` between pages so the UI stays responsive
  and the cancel acts, frees the accumulated pages on failure/cancel, and maps the budget/cancel errors to clear
  notices; `makePdf` is given `MAX_PDF_BYTES` as a second line of defence. `index.html` + `css/styles.css`: the
  progress dialog, reusing the `.td-dialog`/`.td-actions` patterns (accessible `aria-live` text, Cancel, Esc).
  `js/i18n.js`: the five new strings in all eight languages (site file; Snowlog passes its own `t`).
- **Why:** the 2026-12-17-era audit flagged that PDF export accumulated up to 500 full-resolution JPEG pages and
  then copied the whole buffer, so a large deck could freeze or exhaust the tab; it rendered every page before
  showing any result and could not be cancelled. Bounding peak memory and letting the user cancel keeps the tab
  alive on big decks while leaving a normal deck's output and flow unchanged.
- **Rejected:** a worker/OffscreenCanvas renderer (would move rendering off the main thread but needs the engine's
  render path in a worker — a larger, engine-touching change; the per-page yield keeps the tab responsive without
  it); putting the budget inside `makePdf` as its only home (it needs the DOM for progress/cancel, and `makePdf`
  must stay pure and byte-identical — so the budget lives in `encodePdfPages`/`app.js` and `makePdf` only keeps a
  defensive `maxBytes` ceiling defaulting to `Infinity`); lowering `MAX_PDF_PAGES` below the engine's slide cap
  (would reject valid decks — the byte budget is the binding memory guard, the page cap mirrors `MAX_SLIDES` and is
  a self-contained, independently testable ceiling in `pdf.js`).
- **Files:** js/pdf.js, js/app.js, index.html, css/styles.css, js/i18n.js, tests/pdf.test.mjs,
  tests/e2e/editor.e2e.mjs, docs/phases/P35-pdf-export-memory.md, docs/STATE.md, docs/ROADMAP.md, CHANGELOG.md,
  docs/THREAT_MODEL.md
- **Commits:** `10d2bcc` (plan), this one (feature), and the close commit.
- **Tested:** `npm test` 141 (+4: `makePdf` stays byte-identical within a byte budget and rejects past it;
  `encodePdfPages` renders one page at a time and frees each page before the next — at most one bitmap alive, all
  freed; the page/byte budget rejection paths; cancel between pages frees the bitmap). `npm run test:e2e` 65 in
  Chrome (+1: the progress dialog is cancellable and a cancelled export downloads nothing; the existing
  "PDF from the menu" test still green with the new dialog + per-page yield). Semgrep p/default clean on
  js/pdf.js, js/app.js, js/i18n.js (0 findings); `scripts/check-records.sh` (STATE within 150), the
  check-records, guard and githooks self-tests pass; portable build OK (542 KB, 12 modules). No engine file
  (scene.js/editor.js/render.js/stroke.js/sketch.css) changed; licence markers intact; `makePdf` output
  byte-identical for in-budget decks (unit-asserted).
- **Pending:** the owner reviews and pushes; a worker-based renderer remains deferred (noted in the phase's *Out*).

## 2026-12-21 — P34: `sceneFrom`, an object-accepting scene constructor for embedders
- **Phase / issue:** P34
- **What:** (engine) Made the scene module's existing internal `sceneFrom(data)` a public additive export, with an
  embedder-facing doc comment. No change to its body or to `parseScene`, which already was `JSON.parse(text)` +
  `sceneFrom(data)` (its only text-specific step, with the `bad_file` catch); `sceneFrom` is already the single
  validation path for both `parseScene` and `parseLibrary`, so the export is pure surface — zero behaviour drift by
  construction. Documented it in ARCHITECTURE's embedder contract. Added an equality unit test. Snowlog not
  touched (engine-only phase; it adopts `sceneFrom` on the next re-copy).
- **Why:** Snowlog parses a drawing's JSON twice on open — once itself (`loadDrawing` → `JSON.parse`, to compute
  `lostOnOpen`) and once inside the engine (`parseScene` only takes text) — the double parse P29 noted. A public
  `sceneFrom(obj)` lets it parse once with identical validation.
- **Rejected:** A second `parseScene` variant that also returns the parsed data (leaks parsing into the save path);
  an options argument on `sceneFrom` (none is needed to produce the same scene, and `parseScene` has none —
  mirroring it exactly is what guarantees no drift; a later option would itself be additive); making opening throw
  `over_limits` (the brief's wording, but it would change `parseScene`'s frozen behaviour — opening cuts to the
  limits silently and returns a within-limit scene; only `serializeScene` refuses an over-limit scene). The
  equality test asserts identical silent cutting and keeps a separate check that `serializeScene` still throws
  `over_limits`.
- **Files:** js/scene.js (export + comment), tests/scene.test.mjs, docs/ARCHITECTURE.md, docs/phases/P34-scene-from-object.md
- **Commits:** `a20f136` (plan), this one (feature).
- **Tested:** `npm test` 137 (+1: `sceneFrom(obj)` deep-equals `parseScene(JSON.stringify(obj))` across normal,
  frames+bound-text+picture, `.excalidraw`, and hostile/over-limit inputs — prototype-named file keys, duplicate
  ids, over-long text, too many points, more than MAX_ELEMENTS; plus `bad_file` on a non-scene and the
  `serializeScene` `over_limits` contract intact). `npm run test:e2e` 64 in Chrome — every test passes in
  isolation; the full concurrent suite is timing-flaky on this machine under load (a UI test took 27 s vs 4.6 s
  run alone), and the tests that flaked (all editor-UI, none touching `sceneFrom`) all pass when run on their own.
  The two seen failing in the first run pass identically with AND without the `scene.js` diff (checked by stashing
  it), so the flakiness is the environment, not this change. Semgrep p/default clean on `js/scene.js` (the one
  finding is a pre-existing pattern in an older `scene.test.mjs` assertion, not in the added lines);
  `scripts/check-records.sh` (STATE 127/150), `test-guard.sh`, `test-check-records.sh`, `test-githooks.sh` pass;
  portable build OK (532 KB, 12 modules). (shellcheck isn't installed on this machine; no shell script changed.)
  `parseScene`/`serializeScene`/`mergeScenes` contracts and signatures untouched; licence marker intact.
- **Pending:** the owner reviews and pushes; Snowlog adopts `sceneFrom` in `loadDrawing` on the next engine
  re-copy (parse the file once: `JSON.parse` for its `lostOnOpen` compare, then `sceneFrom(data)` instead of
  `parseScene(text)`).

## 2026-12-19 — Fix enforceLock: relative z-order anchoring, unlock a directly-locked bound text (confirmation pass)
- **Phase / issue:** P33
- **What:** (engine) Two MEDIUM bugs the Codex confirmation pass found in the new z-order/lock logic, fixed with
  regressions. (1) Absolute-index anchoring reordered untouched survivors on a delete/insert: with `[A, L(locked),
  B]`, deleting A proposed `[L, B]` but the numeric-index weave consumed B to fill index 0 before emitting L,
  returning `[B, L]` (B pulled below the locked element) — and it defeated `addElement`'s "frames behind"
  placement when a locked anchor sat at an early index. Fixed by splitting the two kinds of change:
  a SAME-MEMBERSHIP change (reorder/move/restyle/lock toggle) still anchors each locked element at its prev index
  with the rest flowing around it (explicit reorder works); an INSERT/DELETE now keeps the present elements in
  their proposed order (the sink does not reorder, so a survivor is never pulled across an anchor) and re-inserts
  any dropped locked element at its position RELATIVE to the surviving elements (prev order), so a prepended frame
  still lands before the anchor and a deletion before the anchor doesn't drag a later element across it.
  (2) "Unlock all" could not unlock a directly-locked bound text (own `locked===true`, valid in the format /
  importable from Excalidraw): the unlock-toggle test excluded bound text, so step 3 re-locked it and, if its
  container was also unlocked, it stayed silently locked and unselectable. Fixed by detecting removal of an
  element's OWN `locked` flag regardless of bound-text status (container inheritance still keeps a bound text
  protected while its container stays locked). Both kept O(n).
- **Why:** The first fix had corrected the HIGH binding-sync-order bug but introduced a z-order regression and
  missed a bound-text unlock path; a locked element silently changing stacking, dragging an untouched neighbour,
  or a bound text that can never be unlocked are all correctness/trust defects in engine code Snowlog copies.
- **Rejected:** Keeping one z-order path for both cases (the two cases genuinely want opposite things — an
  explicit reorder lets unlocked cross a fixed anchor index, a delete must not pull survivors across), so the
  split is the simplest correct design; a per-anchor scan to place dropped elements (would be O(n·anchors)) — a
  single ordered flush keeps it O(n).
- **Files:** js/editor.js, tests/editor.test.mjs
- **Commits:** this one (updates the P33 feature).
- **Tested:** `npm test` 136 (+5: delete before a locked anchor keeps survivor order; prepend a frame before the
  anchor; trailing insert keeps the new element after the anchor; Unlock all clears a directly-locked bound text
  with the container locked and with it unlocked). `npm run test:e2e` 64 in Chrome. Semgrep p/default clean;
  portable build OK (532 KB, 12 modules); check-records, test-check-records, test-guard, test-githooks pass.
  `scene.js` contracts untouched; licence markers intact.
- **Pending:** the owner reviews and pushes; Snowlog inherits the corrected `enforceLock` on the next re-copy.

## 2026-12-19 — Fix enforceLock: sync on the final membership, anchor locked z-order (adversarial pass)
- **Phase / issue:** P33
- **What:** (engine) Two bugs the Codex adversarial pass found in `enforceLock` itself, both fixed with their
  counterexample tests. (1) [was HIGH] It ran `syncBindings` on the untrusted proposal BEFORE restoring locked
  objects, so mutations leaked past the lock: a locked container with an unlocked bound arrow could end up with
  the container frozen but the arrow left near its proposed position while keeping the binding, and deleting a
  locked container stripped its bound text's `containerId` / a locked connector's `endId` via the proposal and
  then re-inserted the container without repairing them (orphaned text, lost bindings). Reordered the guard: it
  now (a) builds the canonical membership first — restore every protected element to its prev object and re-insert
  any dropped locked element — then (b) runs `syncBindings` against that FINAL membership, then (c) re-freezes the
  locked anchors and validates every binding reference (`containerId`/`startId`/`endId`) against the final set,
  dropping only dangling ones. (2) [was MED] It didn't freeze locked z-order: array position IS z-order, and the
  old code placed restored objects in the proposal's sequence (so sending an unlocked element behind a locked one
  flipped the locked one) and its deletion branch discarded legitimate unlocked reorders and appended new elements
  at the end. Now each locked element is a z-order ANCHOR (kept at its prev index) and the proposed unlocked/new
  elements are woven around the anchors in their proposed relative order. Lock state is read from `prev`, so
  lock/unlock toggles still pass through. Kept O(n) (maps + a single weave, no nested scans).
- **Why:** The engine is copied into an end-to-end encrypted notes app; a lock that silently lets geometry,
  bindings or stacking change — or orphans a bound text — is a correctness and trust defect, and the HIGH case
  meant the proposal's untrusted geometry could reach the committed scene past the lock.
- **Rejected:** Patching the symptoms (re-snapping the arrow, re-attaching the text) after the wrong-order sync —
  the order itself was the bug; syncing on the final membership fixes all three at once. Forbidding an unlocked
  element from ever changing index (over-blocking — unlocked elements must still reorder among themselves; only
  the locked anchors' indices are fixed).
- **Files:** js/editor.js, tests/editor.test.mjs, tests/e2e/editor.e2e.mjs
- **Commits:** this one (updates the P33 feature; the reorder e2e assertion was corrected to the new, correct
  semantics — an unlocked element can no longer be sent behind a locked one).
- **Tested:** `npm test` 131 (+6: unlocked arrow follows the frozen locked container not its proposed move; a
  deleted locked container is re-inserted with its bound text and locked connector still attached; a locked
  element keeps its z-order when an unlocked one is sent behind it; unlocked reorder around a locked anchor; the
  deletion safety net keeps the unlocked reorder and a new element at its slot; a wholly-unlocked reorder is
  unchanged). `npm run test:e2e` 64 in Chrome (the ungroup/reorder test now asserts the locked anchor is not
  crossed). Semgrep p/default clean; portable build OK (530 KB, 12 modules); check-records, test-check-records,
  test-guard, test-githooks pass. `scene.js` contracts untouched; licence markers intact.
- **Pending:** the owner reviews and pushes. Snowlog inherits the corrected `enforceLock` on the next engine
  re-copy (still a single additive export, no contract change).

## 2026-12-19 — Make the element lock a true editor-wide invariant (central guard)
- **Phase / issue:** P33
- **What:** (engine) Added one central effective-lock guard and routed every mutation through it. New exported pure
  function `enforceLock(prev, proposed)` in `js/editor.js`: it runs binding sync, then restores any element whose
  EFFECTIVE lock is set both before and after the change to its previous object, and re-inserts any locked element
  a proposal dropped. "Effective lock" = an element's own `locked`, or a bound text whose container is locked; a
  connector is locked only by its own flag. The editor's single mutation boundary `update()` now calls
  `enforceLock` instead of bare `syncBindings`, and `reorder` was routed through `update` too, so nothing bypasses
  the guard. Closed the three named gaps: (1) a locked attached connector keeps its geometry when its unlocked
  target moves, and when the target is deleted it keeps its frozen geometry and drops only the dangling binding
  ref (binding sync no longer overrides the lock); (2) a locked-only leftover selection exposes no handles and no
  Enter-to-edit — the handle `frame()` is now built from the editable (non-locked) part of the selection while the
  dashed highlight still surrounds locked members, `[`/`]` rotate bails when there is no editable frame, and
  Enter-to-edit is gated by `!isLocked`; (3) group/ungroup no longer rewrite a locked member's `group` field
  (excluded in the sinks and backed by the guard). Kept P32's selection-highlight semantics (a group outline still
  visually includes a locked member).
- **Why:** Lock enforcement was a scattered set of per-sink checks with real gaps a Codex pass found; the drawing
  engine is copied into an end-to-end encrypted notes app, so a locked element silently moving, re-binding or
  being edited is a correctness and trust problem. One central guard at the mutation boundary makes the invariant
  impossible for a sink to forget, instead of chasing each path.
- **Rejected:** Patching each sink individually (what let the gaps exist); modifying `scene.js` `syncBindings` to
  know about the lock (it is a pure, contract-bound function shared by merge/parse — the lock is an editor policy,
  so it belongs in the editor's mutation boundary); making a connector effective-locked by being bound to a locked
  shape (over-blocking — you may still edit the connector; only its own lock freezes it); removing the P32
  defense-in-depth sink checks (several are load-bearing for selection/stacking bookkeeping, e.g. `removeIds` must
  know which ids are actually gone, and `reorder`'s `moving` set — kept them, now backed by the one guard).
- **Files:** js/editor.js, tests/editor.test.mjs, tests/e2e/editor.e2e.mjs; then the close-phase docs
  (docs/phases/P33-*.md Result + acceptance, STATE, ROADMAP, CHANGELOG, THREAT_MODEL review line).
- **Commits:** the `feat:` implementation, then a `docs:` close-phase commit.
- **Tested:** `npm test` 125 (9 new enforce-lock unit tests: move freeze, non-locked still editable, lock/unlock
  toggle pass-through, locked connector vs moving target with the unlocked control, target-deletion drops the
  dangling ref, bound-text-under-locked-container, group/ungroup locked member, delete re-insert keeping order,
  brand-new element kept). `npm run test:e2e` 64 in Chrome (4 new: locked connector frozen while its target moves
  and when deleted; locked text leftover can't be Enter-edited and unlocks cleanly; locked line leftover can't be
  rotated/resized through the handle paths; ungroup and reorder spare a locked group member — all on the canvas
  Ctrl+A/list path). Semgrep p/default clean; portable build OK (529 KB, 12 modules). `scene.js` serialize/parse
  `over_limits` and `mergeScenes` `conflict`/`limit` untouched. (shellcheck not installed on this machine; no
  shell script changed.)
- **Pending:** the owner reviews and pushes. Snowlog inherits `enforceLock` on the next engine re-copy (additive,
  no contract change). Pointer-driven endpoint/bend handles on a locked leftover are covered by the central
  mutation guard and the editable-frame change (unit + review) rather than a coordinate-based e2e, since the
  auto-fit view makes injected-scene pixel coordinates unreliable and the mutation outcome is identical whether a
  handle is hidden or inert.

## 2026-12-19 — Plan P33: enforce the element lock across the editor
- **Phase / issue:** P33
- **What:** Docs only. Opened P33: set its Status to in progress, start date 2026-12-19, and recorded the owner's
  approval (continue the backlog, start P33). Kept the stub's Goal/Scope/acceptance. The approved approach is a
  single central effective-lock guard in the mutation/sync layer (one place that, given a proposed new elements
  array, restores any effective-locked element to its previous object), through which every edit sink is routed,
  plus closing the three named gaps (`syncBindings`, the post-delete leftover selection's handles/edit, and
  group/ungroup rewriting locked members).
- **Why:** The owner asked to keep working through the backlog and the editor-wide lock gaps P32 honestly deferred
  are the next block; recording the plan and the approval before touching code is the project's order of work.
- **Rejected:** Patching each gap per sink (the stub's own rationale — a scattered set of checks is what let the
  gaps exist; one central guard is harder to forget).
- **Files:** docs/phases/P33-enforce-element-lock.md, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** docs only; code and suites unchanged since P32 closed (`npm test` 116, `npm run test:e2e` 60).
- **Pending:** implement the central guard and the three gap fixes; unit + e2e; close the phase.

## 2026-12-19 — Keep P32 scoped: honest lock claims, defer editor-wide lock to P33
- **Phase / issue:** P32 (and new P33)
- **What:** Docs only, no code change. Softened P32's wording so it no longer claims a complete lock invariant:
  the WORKLOG and the phase Result now say P32 guarantees only that the accessible list never shows or selects a
  locked element as editable and that the common edit sinks skip locked elements as defense-in-depth, and state
  explicitly that P32 introduces no new lock bypass versus before it. Recorded **P33 — enforce the element lock
  across the editor** (deferred, not implemented) for the three pre-existing editor-wide gaps a later Codex pass
  found (`syncBindings` moving a locked attached arrow, js/editor.js ~452; post-delete leftover selection exposing
  endpoint/bend/text/frame edits, ~2188–2207; group/ungroup rewriting locked members, ~1720–1735), recommending a
  single central effective-lock guard. Added the P33 phase stub, a ROADMAP row and a STATE "next" entry.
- **Why:** Chasing every editor-wide lock gap inside an accessibility phase is scope creep, and the docs must not
  overclaim a lock invariant the code does not fully provide; the gaps are real but pre-date P32 and belong in
  their own phase.
- **Rejected:** Implementing the three lock fixes in P32 (scope creep — they are editor-wide, not list-specific);
  leaving the "now holds on both paths" claim (it overstated what P32 delivers).
- **Files:** docs/WORKLOG.md, docs/phases/P32-accessible-scene-model.md, docs/phases/P33-enforce-element-lock.md,
  docs/ROADMAP.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** docs only; reran the full suites to confirm still green — `npm test` 116, `npm run test:e2e` 60,
  Semgrep p/default clean, check-records (STATE 122/150), test-check-records, test-guard, test-githooks, portable
  build (523 KB).
- **Pending:** owner reviews and pushes the P32 PR; P33 awaits its own approval.

## 2026-12-19 — Enforce the element lock at the mutation boundary; sync a marquee that becomes a pinch
- **Phase / issue:** P32
- **What:** (engine) Two more fixes from Codex's confirmation pass.
  (1) Added defense-in-depth lock guards at the common mutations (`removeIds`, `moved`, `setStyle`, the
  resize/rotate/`[`/`]`/Alt-arrow paths, `reorder`): a locked element pulled into `selected` through an unlocked
  group-mate (on the canvas via Ctrl+A/click, or through the list) is skipped by delete/move/resize/rotate/
  restyle/reorder. The list also never shows a locked element as selected (its `aria-selected` stays false even
  when the group is highlighted). This reduces the long-standing group-overrides-lock bypass; it does **not** make
  lock enforcement complete across the editor (see P33 below).
  (2) When a first pointer's marquee (which changed/cleared the selection) becomes a pinch on the second pointer,
  the conversion now flushes the live region and the list (`announce()`), instead of leaving them at pre-gesture
  values.
- **Why:** The accessible list must never present or edit a locked element, and should not be a new way around the
  lock; the mutation guards also strictly reduce the editor's existing group-overrides-lock bypass. A screen
  reader must never be shown a selection the canvas has already changed, even when a gesture turns into a pinch.
  (Full editor-wide lock enforcement is out of scope for this accessibility phase — tracked as P33.)
- **Rejected:** Closing the lock in `expand()`/selection instead of at the mutation (would change selection-
  highlight semantics the canvas relies on, and is easy to miss a path); carrying a dirty flag through pinch end
  (flushing at the marquee→pinch conversion is simpler and the pinch end changes no selection); chasing every
  remaining editor-wide lock gap inside P32 (scope creep — deferred to P33).
- **Files:** js/editor.js, tests/editor.test.mjs, tests/e2e/editor.e2e.mjs, tests/e2e/cdp.mjs
- **Commits:** this one.
- **Tested:** `npm test` 116 (+1: a locked group-mate is never shown selected); `npm run test:e2e` 60 (+2: a
  locked member of a selected group is never deleted/moved/restyled via a canvas group-select; a marquee that
  becomes a pinch still syncs the selection — added a CDP touch helper for the two-finger gesture). Semgrep
  p/default clean; check-records, test-check-records, test-guard, test-githooks pass; portable build OK (523 KB,
  12 modules). scene.js untouched (contracts intact).
- **Pending:** owner reviews and pushes; Snowlog re-copies the engine files (R-004).

## 2026-12-19 — Harden the accessible scene model (adversarial-pass fixes)
- **Phase / issue:** P32
- **What:** (engine) Fixed the four bugs and the i18n gap the Codex adversarial pass found in P32.
  (1) The list's rebuild signature was id-only, so a change that kept the ids and reading order (text edit, frame
  rename/membership, grouping, locking, undo/redo, `setScene` with the same ids) left the list stale; the
  signature now covers every field an option shows — id, composed name (type, text, bound text, frame, group) and
  locked state — in order. (2) Reaching an element through the list no longer lets a locked element become the
  editable selection (so a following Delete/move/restyle can't touch it); locked options stay inspectable, marked
  `aria-disabled` and named "…, locked". (3) Every selection-clearing path now keeps the live region and the list
  in step — `setTool` announces when it drops the selection, and a marquee (or a blank click) syncs on pointer-up.
  (4) `sceneModel` normalises an array `selected` to a Set once, so a 20,000-element scene is O(n), not O(n²).
  (5) Added the `{type}: {text}` seam key to ES/PT/DE/IT and a new `locked` key to all eight languages; confirmed
  every P32 seam string is present in the seven non-English dicts.
- **Why:** So a screen-reader user never reads obsolete structure, can't use the list to defeat the element lock,
  never sees a selection the canvas has dropped, and the model stays fast on the largest supported drawing.
- **Rejected:** Patching the option DOM incrementally (a content signature with a full rebuild on change is
  simpler and the rendered part is capped); hiding locked elements from the list (they should be inspectable, just
  not editable from it); syncing the marquee on every drag frame (noisy for the live region; pointer-up is enough).
- **Files:** js/editor.js, js/i18n.js, tests/editor.test.mjs, tests/e2e/editor.e2e.mjs, docs/phases/P32-accessible-scene-model.md
- **Commits:** this one.
- **Tested:** `npm test` 115 (2 new: locked naming; a 20k-element selection stays O(n) for an array and a Set and
  agrees); `npm run test:e2e` 58 (2 new: the list syncs on group/lock/undo and a locked item is read-only in it;
  the list selection clears on tool change, blank click and marquee). Semgrep p/default clean; check-records,
  test-check-records, test-guard, test-githooks pass; portable build OK (522 KB, 12 modules). scene.js untouched
  (contracts intact).
- **Pending:** owner reviews and pushes; Snowlog re-copies the engine files (R-004), including the new `locked`
  string and the completed `{type}: {text}` translations.

## 2026-12-19 — Close P32
- **Phase / issue:** P32
- **What:** Closed P32: its Result and acceptance criteria filled in and Status set to ✅; STATE's Current work,
  Recently done and Next updated (the accessible scene model dropped from the deferred follow-ups); a P32 row
  added to ROADMAP; the CHANGELOG's Unreleased given P32's user-visible Added line; and THREAT_MODEL's review line
  dated 2026-12-19 to note no new entry point (the list renders already-validated scene text and UI strings with
  `textContent`).
- **Why:** The accessibility work is done and fully verified, so the project's written memory records the state
  before the owner reviews and pushes it.
- **Rejected:** A CHANGELOG entry per commit (the format wants one grouped set per phase, written from the
  Result); a new THREAT_MODEL row (no new entry point, so the existing injection row's note is enough).
- **Files:** docs/phases/P32-accessible-scene-model.md, docs/STATE.md, docs/ROADMAP.md, CHANGELOG.md,
  docs/THREAT_MODEL.md
- **Commits:** this one.
- **Tested:** `scripts/check-records.sh` (STATE within 150 lines). Full suites this round: `npm test` 113,
  `npm run test:e2e` 56, Semgrep p/default clean, `test-check-records.sh`, `test-guard.sh`, `test-githooks.sh`
  pass, portable build OK (520 KB, 12 modules); scene.js contracts unchanged.
- **Pending:** owner reviews and pushes; Snowlog re-copies the engine files (R-004).

## 2026-12-19 — An accessible, navigable scene model for screen readers
- **Phase / issue:** P32
- **What:** (engine) Added `sceneModel(elements, { t, selected, limit })`, a pure export that turns the scene into
  an ordered model for assistive tech — one entry per element in reading order (bound texts folded into their
  shape), each named by its type, its text and its frame/group membership, with the selection reflected and the
  rendered part capped (an overflow entry points to search). The editor renders it to a visually hidden ARIA
  `listbox` (`.sk-scene-list`) kept in sync on every structural change (add/move/edit/delete, undo/redo,
  `setScene`) and, for selection, through `announce()`. The options are keyboard-reachable (roving tabindex;
  Up/Down/Home/End move through them and move the editor's selection to the one reached — selection follows
  focus — revealing it on the canvas; Enter goes to it, Escape returns to the drawing); the list owns these keys
  and stops them propagating, so the canvas keyboard is untouched. New UI strings go through the `t` seam
  (English by default, inserted as text) with translations for the eight languages. Added unit tests for the
  model (names, order, selection, sync after a mutation, cap, i18n) and an e2e that asserts the real AX tree
  exposes the list and that the keyboard navigates it and moves the selection.
- **Why:** So a screen-reader user can inspect and navigate the drawing — a readable, ordered list of its
  elements — instead of only hearing "Selected: rectangle", closing the P25-accepted accessibility gap while the
  engine stays copy-clean for Snowlog (every change additive).
- **Rejected:** A tree widget (a flat reading-order list is enough to inspect and simpler to keep in sync);
  rebuilding the DOM list on every geometry edit or animation frame (it is rebuilt only when the element set
  changes and the rendered part is capped, to stay within the performance budget); naming options with
  `aria-label` (plain text content keeps user text out of the i18n completeness scan and still names each option).
- **Files:** js/editor.js, js/i18n.js, css/sketch.css, tests/editor.test.mjs, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `npm test` 113 pass (6 new scene-model unit tests); `npm run test:e2e` 56 pass in Chrome (1 new:
  the AX tree exposes the list with named options, the arrow keys move the selection, and deleting an element
  removes its option). `scene.js` serialize/parse `over_limits` and `mergeScenes` `conflict`/`limit` contracts
  unchanged (scene.js not touched).
- **Pending:** close the phase; Snowlog re-copies the engine files and (optionally) passes its own `t` for the new
  strings; a real screen-reader pass is the owner's (P19/P25).

## 2026-12-19 — Scope role=application to the drawing surface
- **Phase / issue:** P32
- **What:** (engine) The editor root (`.sk-editor`) is now a labelled `role="group"` and no longer a tab stop;
  the drawing surface (`.sk-stage`) carries `role="application"`, is the focusable element (`tabindex="0"`) and
  holds the `aria-describedby` instructions. The `<canvas>` is marked `aria-hidden` (its pixels mean nothing to
  assistive tech; the elements list — added next — is the textual representation). The editor's keydown, copy and
  paste listeners stay on the root and catch events bubbling from the stage; the two `ev.target === root` checks
  now also accept the stage, and the internal `root.focus()` calls and the public `focus()` focus the stage.
  Added a `.sk-stage:focus-visible` ring. The e2e walkthroughs focus `.sk-stage` and read its `aria-describedby`.
- **Why:** So only the real drawing surface passes keystrokes straight to the canvas, and the toolbar, panels and
  the coming elements list are reachable as ordinary, navigable widgets and lists instead of being trapped inside
  one big application region.
- **Rejected:** Leaving the whole editor as an application (the list and toolbar would not be browsable);
  demoting the root while keeping focus on it (a focused group risks a screen reader intercepting the drawing
  arrow keys in browse mode).
- **Files:** js/editor.js, css/sketch.css, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `npm test` 107 pass; `npm run test:e2e` 55 pass in Chrome (the keyboard, clipboard, describedby and
  presentation walkthroughs all green with the surface as the focusable application).
- **Pending:** the accessible elements list itself (the listbox model, navigation and selection sync).

## 2026-12-19 — Plan P32 (accessible scene model)
- **Phase / issue:** P32
- **What:** Added `docs/phases/P32-accessible-scene-model.md`: the plan to expose an off-screen, navigable
  semantic model of the drawing to screen readers (an ARIA listbox of the elements with meaningful names kept in
  sync with scene and selection), scope `role="application"` to the drawing surface, and route every new string
  through the engine i18n `t` seam — all additive so Snowlog's copy is unaffected. In / Out / What NOT to do and
  acceptance criteria written; owner approval of 2026-12-19 recorded.
- **Why:** This is the P25-accepted accessibility gap (audit finding 2.1), chosen first among the deferred
  follow-ups for its value, and the plan must be approved and on record before any engine code is touched.
- **Rejected:** Changing the existing help paragraph to describe the list (would force re-translating a long
  string in eight languages); a tree widget (a flat reading-order list is simpler and enough for inspection).
- **Files:** docs/phases/P32-accessible-scene-model.md
- **Commits:** this one.
- **Tested:** `scripts/check-records.sh` (STATE within 150 lines); docs-only change, so no engine tests run yet.
- **Pending:** implement the role scoping, then the scene model + navigation + i18n + tests; then close the phase.

## 2026-12-17 — Close P31
- **Phase / issue:** P31
- **What:** Closed P31: its Result and acceptance criteria filled in, STATE's Current/Recently done/Next updated,
  ROADMAP row set to ✅, CHANGELOG's Unreleased given P31's user-visible Added/Changed/Fixed/Security lines, and
  THREAT_MODEL's review line dated to note no new entry point (the big-decode fix enforces the already-documented
  ceiling; the i18n seam substitutes only UI strings via `textContent`).
- **Why:** The release-readiness work is done and verified, so the project's memory records the state before the
  owner reviews and pushes.
- **Rejected:** A CHANGELOG entry per fix (the format wants one grouped set per phase, written from the Result).
- **Files:** docs/phases/P31-release-readiness.md, docs/STATE.md, docs/ROADMAP.md, CHANGELOG.md, docs/THREAT_MODEL.md
- **Commits:** this one.
- **Tested:** `scripts/check-records.sh` (STATE 110/150). Full suites this round: `npm test` 97, `npm run test:e2e`
  52, Semgrep p/default clean, `test-check-records.sh`, `test-guard.sh`, `test-githooks.sh` pass, portable build OK
  (shellcheck not installed on this machine — no shell script changed).
- **Pending:** owner reviews and pushes; Snowlog re-copies the engine changes.

## 2026-12-17 — Phone tool targets, the presentation bar's overflow, and scoped safe-area insets
- **Phase / issue:** P31
- **What:** (engine) On phones (≤640px) the tools are ~40px targets; the toolbar scrolls with an edge-fade "more"
  affordance, and a new `.sk-toolname` pill shows the selected tool (set in `setTool`). The presentation bar gets
  `max-width: calc(100% - 12px)` and `overflow-x:auto` so it no longer clips at 375px. Edge-anchored bars take
  `env(safe-area-inset-*)` only under a `sk-safe-area` class that a full-viewport host opts into (the site adds it
  via `editor.root.classList.add`); an embedded editor keeps plain offsets. Documented in ARCHITECTURE.
- **Why:** 28px targets packed tight invited wrong taps and the last tools sat off-edge with no affordance; the
  377px-wide present bar was clipped 2.5px each side at 375px; `viewport-fit=cover` with fixed offsets let a notch
  or home indicator cover the engine's bars in a standalone PWA.
- **Rejected:** A full pop-up "more" menu (new DOM/focus state for a Medium finding; a scrolling bar with an edge
  fade and the tool-name pill is the audit's "or add a scroll affordance" and is lower-risk for Snowlog to
  re-copy); applying safe-area unconditionally (would over-pad an embedded editor, which the audit warns against).
- **Files:** css/sketch.css, js/editor.js, js/app.js, docs/ARCHITECTURE.md, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the rewritten "on a phone the bars stay on screen and the tools are a comfortable size"
  (no bar spills off; ~40px targets; the tool-name pill shows) at 390px; the language-menu and present-bar flows at
  375/768/1280 still pass; `npm test` 97. 768/1280 unchanged (the mobile rules are scoped to ≤640px).
- **Pending:** close the phase; engine changes Snowlog re-copies (editor.js, sketch.css).

## 2026-12-17 — Recoverable presentation-ink Clear, pen cap, and a library-delete confirm
- **Phase / issue:** P31
- **What:** (engine) Clearing a slide's pen ink (C / button) now stashes it per slide, so pressing C again while
  the slide is empty brings it back; drawing new ink drops the previous stash. At the 20,000-point cap the pen
  button disables (`disabled` + `aria-disabled`) and the status announces the slide is full, re-enabling when the
  slide is cleared or changed. Removing a library item now asks via `confirm` first (guarded for embedders without
  it). New strings in all eight languages.
- **Why:** A stray C or button tap wiped a slide's ink with no way back, and the pen silently stopped at the cap;
  the library's small ✕ removed a saved piece for good on one click, unlike deleting a drawing, which confirms.
- **Rejected:** An undo *toast* for the library (the engine has no actionable toast; a confirm matches the
  existing destructive-delete pattern and is reversible); disabling the pen *key* at the cap too (the key still
  selects the tool; the cap check and announce cover the rest).
- **Files:** js/editor.js, js/i18n.js, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the new e2e "presentation ink: Clear is recoverable…" (C clears, C restores, cap
  disables the pen and says "full", clearing re-enables) and "removing a library item asks for confirmation"
  (declining keeps it, accepting removes it); the existing stylus pen test still passes; `npm test` 97.
- **Pending:** the rest of P31; engine changes Snowlog re-copies (editor.js).

## 2026-12-17 — Toolbar roving tabindex; disabled undo/redo; presentation and control contrast
- **Phase / issue:** P31
- **What:** (engine) The tools toolbar is now a single tab stop with roving `tabindex` and Left/Right/Home/End
  navigation; the selected tool is the tab stop. Undo/redo buttons disable (`disabled` + `aria-disabled`) at the
  ends of history, synced in `syncPanel`. The presentation bar keeps its controls fully opaque and fades only a
  translucent background panel (solid on hover/focus) so the icons meet ≥3:1 at rest instead of ~2.2:1. A new
  `--sk-control-border` token (≥3:1) is used by the search box and the frame name/notes fields; a disabled
  `.sk-btn` is dimmed with no hover feedback.
- **Why:** The `role="toolbar"` had thirteen tab stops with no arrow-key roving; undo/redo always looked enabled
  even when they did nothing; the presentation controls sat at opacity 0.35 (icons ~2.2:1, under WCAG 2.2's 3:1
  for controls), faded until focus landed inside; input borders at `--sk-border` were ~1.3:1.
- **Rejected:** Keeping the controls focusable when disabled with only `aria-disabled` (undo/redo are safe to drop
  from the tab order); fading the whole present bar at a higher opacity (fading only the panel keeps the icons at
  full contrast, which the audit asks for).
- **Files:** js/editor.js, css/sketch.css
- **Commits:** this one.
- **Tested:** `node --test` the new e2e "toolbar roving tabindex, and undo/redo disable…" (one tab stop, arrows
  move focus and the tab stop, Home/End, undo/redo disabled state) and the existing "everything with the keyboard"
  (Enter on a focused toolbar button still presses it); `npm test` 97. Contrast checked visually at close.
- **Pending:** the rest of P31; these are engine changes Snowlog re-copies (editor.js, sketch.css).

## 2026-12-17 — Engine i18n seam: createEditor's `t` accepts a function or a string map
- **Phase / issue:** P31
- **What:** `createEditor`'s `t` option now accepts either a translator function `(english) => translated` or a
  plain string map `{ english: translated }` (normalised to a lookup with English fallback at the top of the
  factory). Omitting `t` keeps the current English default — no behaviour change. Documented in ARCHITECTURE's
  embedder contract and the editor's doc comment. New e2e test covers function, map, map-fallback and default.
- **Why:** Snowlog embeds the editor and needs to localise its UI strings (tool names, help, status, SR labels)
  with its own translations; before, `t` had to be a function, so an embedder with a dictionary object had to wrap
  it. Making the seam additive lets Snowlog pass a map directly.
- **Rejected:** A separate `createSketch` factory (there is only `createEditor`; the seam belongs on it); changing
  the default from English (would break every current caller).
- **Files:** js/editor.js, docs/ARCHITECTURE.md, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the new e2e "the editor i18n seam" (map and function translate the toolbar labels,
  unlisted strings stay English, default is English), pass.
- **Pending:** the rest of P31; Snowlog re-copies editor.js and can now pass its own `t` map.

## 2026-12-17 — The big-picture decode stays within the picture-cache ceiling
- **Phase / issue:** P31
- **What:** `admit()` in `js/render.js` now requires `cachedPixels + px <= PICTURE_CEILING` on both paths; a
  picture over 50 MP (the "big" path) starts only while it fits and no other big decode is under way. Unit test:
  seven recent 36 MP pictures fill the cache near the ceiling, then a 64 MP picture is refused and the cache never
  passes the ceiling. Also folds in the service-worker follow-up: the no-hit cache-first write runs under
  `ev.waitUntil`, and the sw.js vm unit test gets `AbortController` in its context.
- **Why:** On the big path `admit()` checked only `!bigDecode`, not the pixel budget, so when the cache was
  already near the ~1 GiB ceiling one >50 MP decode could push it over before the top guard blocked the next —
  enough to crash a memory-constrained tab.
- **Rejected:** Evicting recent pictures to make room for a big decode (recent ones are on screen; refusing the
  big decode, as the normal path already does, is the documented contract in THREAT_MODEL).
- **Files:** js/render.js, sw.js, tests/audit.test.mjs
- **Commits:** this one.
- **Tested:** `node --test tests/audit.test.mjs` 15 pass (new big-decode test; existing picture-cache and
  service-worker tests still pass).
- **Pending:** the rest of P31; this is an engine change Snowlog re-copies (render.js).

## 2026-12-17 — Service worker: cache-first shell, network-first navigations, aborted timeout
- **Phase / issue:** P31
- **What:** `sw.js` now serves the versioned shell (modules, CSS, font, icon) cache-first with a background
  revalidate (stale-while-revalidate), and only navigations are network-first (cached page as fallback). The 5s
  timeout is a real `AbortController` (`fetchWithTimeout`), not an ignored race promise, so a slow/captive link no
  longer holds a fetch open. VERSION kept at `sketch-v28` (the cached file list is unchanged).
- **Why:** The old handler was network-first for every asset with an un-aborted 5s timeout, so on a slow or
  captive link a local-first offline app waited up to 5s per cached module before falling back — modules that are
  already stored and never change within a version.
- **Rejected:** Bumping VERSION (the instruction says bump only when the cached file list changes; it did not);
  cache-first for navigations too (a deploy must be picked up, so navigations stay network-first).
- **Files:** sw.js
- **Commits:** 272147d, and the follow-up in the big-decode commit below (the no-hit cache-first write must run
  under `ev.waitUntil`, and the sw.js vm unit test needed `AbortController` in its context).
- **Tested:** `node --test` the "opens offline once it has loaded" e2e (second load through the worker, server
  down, reload and a fresh address all serve the cached shell and font), pass; the sw.js vm unit test
  ("the copy it keeps…") pass after the follow-up.
- **Pending:** the rest of P31.

## 2026-12-17 — Dialogs return focus to their opener; td-dialog scrolls; site safe-area insets
- **Phase / issue:** P31
- **What:** The menu, help and text-to-diagram dialogs now restore focus to the control that opened them
  (`rememberOpener`/`restoreOpener`) instead of forcing `editor.focus()` on cancel/close; inserting a diagram
  still focuses the canvas (it starts canvas editing). The drawing-switch flow closes the menu before showing the
  drawing so the order is right. The text-to-diagram dialog gets `overflow:auto` with a sticky action row so its
  buttons stay reachable on a short/landscape phone. The header, memory banner and status line respect
  `env(safe-area-inset-*)` so a notch or home indicator can't cover them in a standalone PWA.
- **Why:** Cancelling a dialog dumped keyboard/screen-reader focus onto the `role="application"` canvas, losing
  the user's place; the td-dialog could push its Insert/Cancel buttons off a short screen; `viewport-fit=cover`
  with fixed offsets let a notch overlap the header.
- **Rejected:** Keeping `editor.focus()` on close (the native-focus-return override is the a11y bug); adding
  safe-area to the engine's own offsets here (done, scoped, in the responsive-engine commit so an embedded editor
  isn't over-padded).
- **Files:** js/app.js, css/styles.css, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the menu, text-to-diagram, library, Spanish and open-file e2e tests (focus returns to
  the menu button on keyboard dismiss; insert/export flows still work), pass. td-scroll and safe-area in the live
  check at close.
- **Pending:** the rest of P31.

## 2026-12-17 — Export: say which formats the transparent/selection options affect
- **Phase / issue:** P31
- **What:** A note under the two export checkboxes: "These two options apply to PNG and SVG. PDF always exports
  every frame on a solid background." String added in all eight languages.
- **Why:** "Transparent background" and "Only the selection" sit in the same Export block as the PDF button but
  PDF ignores both (it always exports every frame opaque), so a user ticking them and exporting a PDF silently
  got the opposite of what they asked.
- **Rejected:** Disabling the checkboxes for PDF (there is no persistent "target": each format is its own button,
  so a note is clearer than a control that toggles on click); dropping the options for PDF (they are valid for the
  other formats).
- **Files:** index.html, js/i18n.js
- **Commits:** this one.
- **Tested:** `node` check that the note translates in all seven non-English languages; visible in the live check
  at close.
- **Pending:** the rest of P31.

## 2026-12-17 — A persistent save-state indicator, conflict marks and a memory-fallback banner
- **Phase / issue:** P31
- **What:** A header `#save-state` output shows Saving / Saved / Not saved / Saved as a copy / Session only; it is
  driven from the save pipeline (`onChange`→saving, `saveNow`→saved/conflict, a failed `store`→unsaved) and
  clears only on a successful write. Conflict copies are tracked (`conflictIds`) and marked with a dot and a title
  in the drawings list. When `openSceneStore` falls back to the in-memory store (or the drawings index has no
  localStorage), a persistent `#memory-banner` recommends Save/Export and the indicator stays "Session only".
  New `--control-border`, `--danger`, `--warn` tokens (light and dark); site control borders raised to
  `--control-border`. New strings in all eight languages. Two e2e tests (indicator + banner; conflict mark in the
  two-tab test).
- **Why:** The only signal of a failed or conflicting save was a toast that auto-cleared after 3.5 s, and the
  in-memory fallback behaved like a successful save while the menu still said "Drawings in this browser" — so on
  full, slow or blocked storage a user could keep editing believing work was safe and lose it on tab close.
- **Rejected:** A modal on storage failure (too disruptive for a transient full-storage blip); matching the
  conflict copy by name to mark it (fragile across languages — the id is tracked instead); flipping the indicator
  to "Saved" in the memory fallback (it would be a lie).
- **Files:** js/app.js, index.html, css/styles.css, js/i18n.js, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the two e2e tests above (Saving→Saved, session-only banner persists, conflict state +
  marked list item), pass. Full suites at close.
- **Pending:** the rest of P31; the control-border token is also used by the engine fix later in P31.

## 2026-12-17 — Language menu: a wrapping grid so every language is reachable
- **Phase / issue:** P31
- **What:** The language `.drawer-seg` gets a `.drawer-seg-wrap` modifier: a three-column grid (1px gap over a
  border-coloured background for the separators, `min-width:0` labels) instead of a single `overflow:hidden` row.
  The 2-/3-option appearance segment is unchanged. New e2e test checks all nine language options are sized, not
  clipped horizontally and clickable at 375/768/1280.
- **Why:** The segment was 285px wide while its nine labels ran to 503px, so Português, Deutsch, Italiano, 简体中文
  and 日本語 sat outside the clipped box and could not be selected at any viewport — a release blocker introduced
  when P28/P29 grew the list to nine without changing the single-row layout.
- **Rejected:** `flex-wrap` with per-label dividing borders (the `label + label` border-left lands wrong across
  grid rows); shrinking the font to force one row (would clip again in longer translations).
- **Files:** css/styles.css, index.html, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the new e2e "every language in the menu is reachable" at phone/tablet/desktop widths,
  pass; live check pending at close.
- **Pending:** the rest of P31.

## 2026-12-17 — P31: retry the transient "Not attached to an active page" on e2e navigation commands
- **Phase / issue:** P31 (PR #60 CI, recurred after the reload-only fix)
- **What:** The crash-recovery e2e flake came back after de-flaking its reload, so the failing CDP command was a
  navigation, not the reload. `Page.navigate` / `Page.reload` can briefly return "Not attached to an active page"
  when they land while the renderer is swapping its page — e.g. navigating to or from the non-HTML `icon.svg`
  document the test visits, or right after another navigation committed. Added a bounded retry (`navCmd`, ~2 s) of
  exactly that transient error to the harness's `goto`/`reload` in `tests/e2e/cdp.mjs`. A real detach or renderer
  crash never recovers, so the command still fails and the test still reports it — the retry only rides out the
  swap window, it does not mask crashes.
- **Why:** P31's cache-first service worker serves navigations instantly from the installed generation, so the
  test's navigations (site → icon.svg → site, then reload) commit much faster and land closer together, widening
  the chance that a navigation command hits the brief page-swap window — a CI-contention-only race. The app's
  crash-recovery behaviour and the SW generation invariants are unchanged.
- **Rejected:** Making `page.eval` retry too (Runtime.evaluate returns a different error class, and retrying could
  mask real page exceptions; the failing command is a Page-domain navigation); avoiding the SVG page (the retry is
  general and keeps the test's intent — simulating a crash by setting the mark from another same-origin page);
  bumping a timeout (the command is rejected, not slow).
- **Files:** tests/e2e/cdp.mjs
- **Commits:** this one (with the earlier reload-determinism commit 221ad41, which stays as a genuine improvement).
- **Tested:** `node /tmp scratch repro` (site→icon.svg→site→reload ×40, under 4× CPU load) 0 failures; the
  crash-recovery, offline and portable e2e tests pass; full `npm run test:e2e` 55 (under load too); `npm test` 107;
  Semgrep clean; records/guard/hooks and the portable build pass. (Still could not reproduce the raw flake locally
  — consistent with a CI-contention-only navigation race; the retry removes it rather than masking it.)
- **Pending:** owner re-runs PR #60 CI; the deferred per-editor picture reference-counting follow-up still stands.

## 2026-12-17 — P31: de-flake the crash-recovery e2e test (CI-only "Not attached to an active page")
- **Phase / issue:** P31 (PR #60 CI failure, run 50074945926)
- **What:** The crash-recovery e2e ("a drawing that stopped the page … is not opened again") ended with
  `page.eval('location.reload()')` immediately followed by a CDP `page.reload()`. The second (CDP) reload could
  reach Chrome while the first (JS) reload was still tearing the page down, which returns "Not attached to an
  active page". Replaced that racy double-reload with: one awaited `page.reload()` asserting no extra drawing is
  added, then a deterministic check of the real guarantee — set the `sketch.showing` mark from THIS page, reload,
  and assert the reload cleared it (pagehide) and added no drawing. Each reload is now awaited to a ready page, so
  no CDP command is sent to a page mid-reload.
- **Why:** P31's service-worker change made navigations cache-first (served instantly from the installed
  generation) and dropped skipWaiting, so the reloaded page comes up faster; that narrowed the window of the
  existing double-reload race and exposed it on CI. The app's crash-recovery behaviour is unchanged and correct —
  the test's crash assertions pass every run; only the test's final reload sequence was racy. No SW generation
  invariant or crash-recovery guarantee was weakened: the new check tests the exact pagehide-clears-showing
  property more deterministically than two rapid reloads did.
- **Rejected:** Bumping a timeout (doesn't fix the race — the command is rejected, not slow); reproducing by
  slowing startup (would hide, not fix, the race); changing the SW back to network-first (that would reopen the
  generation-mixing bug the 2nd pass fixed).
- **Files:** tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` the crash-recovery test 6× (also under load) green; full `npm run test:e2e` 55,
  `npm test` 107; Semgrep clean; records/guard/hooks and the portable build pass. (Could not reproduce the CI flake
  locally — 12× in isolation under load and the full suite under 4× CPU load all passed — consistent with a timing
  race that only surfaces under CI contention; the fix removes the race rather than masking it.)
- **Pending:** owner pushes; the deferred per-editor picture reference-counting follow-up still stands.

## 2026-12-17 — P31 adversarial 4th pass: fix starvation, reservation leak, and big-slot race in exports
- **Phase / issue:** P31 (Codex adversarial 4th pass on commit 6cee770)
- **What:** Three bugs in the export-reservation mechanism itself.
  - [HIGH, render.js] Starvation: `reserveExport` now evicts the least-recently-painted SETTLED pictures with
    `evictSettled` (ignoring RECENT_MS) to make room, then waits only on genuinely in-flight decodes — so a scene
    repainting every frame can't keep a queued export waiting forever. `fits()` is now a pure check (no trim);
    `admit()` (cache path) still trims with recency respected.
  - [HIGH, render.js] Reservation leak on a paint exception: `paintSceneOnce` wraps the paint (`steps.next(p)`) in
    try/finally and releases in the finally; `decodeOnce`'s release is idempotent (a `released` flag, so a
    mid-paint throw that releases plus the normal release is safe) and all its post-reservation setup
    (`new Image`/`src`/`decode`) is inside a try that releases exactly once on any failure.
  - [MED, render.js] Big-slot race: `reserveExport` now claims the one-big-at-a-time slot (`bigDecode`) atomically,
    in the same synchronous block as `reserved += px` with no await between the fit check and the claim, and the
    idempotent release clears it — so two concurrent big exports can never both decode (the second waits).
- **Why:** The 4th Codex pass showed the new reservation code could starve a queued export, leak the module-wide
  `reserved` counter on a paint throw (blocking all later exports until reload), and let concurrent exports start
  more than one >50 MP decode.
- **Rejected:** Keeping trimPictures for the export wait (its recency rule is the starvation cause); setting the
  big slot in `holdBig` after `await reserveExport` (the await is exactly the race window — the claim must be in
  reserveExport).
- **Files:** js/render.js, tests/audit.test.mjs
- **Commits:** this one.
- **Tested:** `node --test` — three new unit regressions: a near-ceiling cache repainted continuously still lets an
  export complete; a drawImage that throws mid-export releases the reservation and a later export still works;
  two concurrent big exports never decode at once. `npm test` 107; `npm run test:e2e` 55; Semgrep clean;
  records/guard/hooks and the portable build pass.
- **Pending:** the one deferred orphan edge (per-editor reference counting) from the 3rd pass remains; see the
  phase's Out list. The coordinator will run a final Codex pass.

## 2026-12-17 — P31 adversarial 3rd pass: one ceiling for cache+export decodes; destroy forgets history pictures
- **Phase / issue:** P31 (Codex adversarial 3rd pass)
- **What:** Closed the last two decode-accounting gaps.
  - [HIGH, engine — js/render.js] Export decodes (`decodeOnce`) now go through the SAME admission/reservation as
    cache decodes: a `reserved` counter is added to `cachedPixels` in the ceiling check (`fits`), `decodeOnce`
    awaits `reserveFor(px, big)` until it fits (trimming each round, so the wait is bounded, never a deadlock) and
    returns a `release()` that `paintSceneOnce` calls after painting to free both the image and the reservation.
    `pictureCache().pixels` now reports cache + reservations. Before, exports bypassed the budget entirely, so an
    export could decode on top of a still-pending (forgotten) cache decode and overlap past PICTURE_CEILING.
  - [MED, engine — js/editor.js] `createHistory` exposes its held pictures (`files()`); `destroy()` and
    `setScene()` now forget the editor's whole owned set — the current scene's files AND the history's — via
    `forgetPictures`, which also accepts an iterable now. Before, `destroy()` forgot only `scene.files`, so a
    decode for a since-deleted picture (moved to history) or a drawing switched away from was never forgotten and
    its reservation/decoded image was retained for the document's lifetime.
- **Why:** The 3rd Codex pass showed the reservation invariant held only for cache decodes, not exports, and that
  teardown missed pictures the editor still owned via history/previous scenes.
- **Rejected:** Tracking every data: URL the editor ever touched in an unbounded Set (would retain base64 strings
  for the session); a full render.js reference-counting refactor now (deferred — see the phase's Out list; the
  minimal correct version makes both regressions pass without it).
- **Files:** js/render.js, js/editor.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs, docs/phases/P31-release-readiness.md
- **Commits:** this one.
- **Tested:** `node --test` — new unit "an export decode and a forgotten cache decode share one ceiling" (the
  export waits while a 256 MP forgotten decode is pending, the combined reserved total never exceeds the ceiling,
  then proceeds and releases); new e2e "destroy and setScene forget the pictures the editor holds" (insert, delete
  or setScene, destroy, assert the cache is released). `npm test` 104; `npm run test:e2e` 55; Semgrep clean;
  records/guard/hooks and the portable build pass.
- **Pending:** one residual orphan edge noted as a deferred follow-up in the phase (per-editor reference counting);
  the coordinator will run a final Codex pass.

## 2026-12-17 — P31 adversarial re-pass: teardown decode reservation and generation-locked navigations
- **Phase / issue:** P31 (Codex adversarial re-pass on the two fix commits)
- **What:** Closed the remaining hole in each earlier fix.
  - [HIGH, engine — js/render.js] `forgetPictures()` → `drop()` now defers an **unsettled** picture: it marks it
    `forgotten` and keeps its pixel reservation; a `disposeIfForgotten` in the decode's settle handler releases and
    removes it only once the decode has actually stopped. Before, teardown released an in-flight decode's budget
    while it kept consuming memory, so repeated mount/destroy cycles let new decodes start on top of it and pass the
    ceiling.
  - [HIGH, site — sw.js] Navigations are now cache-first too, served from the same installed generation as the
    modules — so a page always runs HTML and modules of one release, never new HTML with old modules during a
    rollout. `skipWaiting()` is dropped so a new worker waits until the old pages close before activating (a new
    version is picked up one navigation later); `clients.claim()` stays (safe without skipWaiting). Offline still
    serves the installed generation's cached page.
- **Why:** The re-pass showed the engine teardown path still bypassed the ceiling, and network-first navigations
  still returned a new deploy's HTML against the old cached modules.
- **Rejected:** Cancelling the in-flight decode on teardown (keeping the reservation until it settles is simpler and
  the decode is running regardless); network-first navigations (that is exactly what mixes generations — the
  tradeoff of picking up a deploy one navigation later is accepted).
- **Files:** js/render.js, sw.js, tests/audit.test.mjs
- **Commits:** this one.
- **Tested:** `node --test tests/audit.test.mjs` 21 pass — new "forgetting a scene mid-decode keeps the in-flight
  reservation until the decode settles" (forget an unresolved 256 MP decode, request 7×36 MP, total never exceeds
  the ceiling, released after the decode settles); SW tests rewritten to require one generation (old worker ⇒ both
  old cached; new worker ⇒ both new) plus an old-worker-during-deploy case, an install-does-not-skipWaiting check,
  and an offline-navigation case. `npm test` 103; `npm run test:e2e` 54 (offline + portable still pass); Semgrep
  clean; records/guard/hooks and the portable build pass.
- **Pending:** one more Codex pass (the coordinator will run it).

## 2026-12-17 — P31 adversarial fixes: per-drawing save state and per-dialog focus opener
- **Phase / issue:** P31 (Codex adversarial pass)
- **What:** The other two adversarial bugs, both in `js/app.js`.
  - [MED] Save state is tracked per drawing id (`drawingState` map) instead of a tab-global `conflicted` flag;
    `store()` returns `'saved' | 'conflict' | false` and `saveNow` records it against the drawing that is active
    after the save; `showActive()` calls `syncSaveChip()`, which re-derives the chip from storage (Saved if the
    drawing has a stored scene, blank if empty); deleting a drawing drops its state. Opening the original after a
    conflict copy no longer reads "Saved as a copy"; deleting mid-edit no longer strands the replacement at
    "Saving…"; a freshly loaded drawing shows its real state.
  - [MED] The dialog opener is kept per dialog (a `WeakMap`) rather than one shared variable, and Help /
    Text-to-diagram are opened via `openFromMenu`, which waits for the menu's close before recording the opener and
    opening — so the menu's async close handler can't clear the new dialog's opener. Closing Help or Text-to-diagram
    opened from the menu now returns focus to the menu button, not the canvas.
- **Why:** `conflicted` was global and `showActive` never refreshed the chip, so save state leaked between
  drawings; all dialogs shared one `dialogOpener`, so a dialog opened from the menu lost its opener.
- **Rejected:** Recording the opener inside the still-closing menu (its controls vanish — waiting for the menu's
  close gives the menu button as the opener); a single global chip reset on `showActive` only (per-drawing tracking
  is what the finding asks for and is robust to interleaved saves).
- **Files:** js/app.js, tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `node --test` e2e — the two-tab test now also switches to the original and asserts the chip reads
  "Saved" not "conflict"; new "deleting a drawing mid-edit does not strand the save indicator at Saving…" and
  "Help and Text-to-diagram opened from the menu return focus to the menu button"; the save-state/banner, side-menu
  and text-to-diagram tests still pass.
- **Pending:** rerun the full suites, Semgrep, records/guard/hooks, portable build, and the live CDP check.

## 2026-12-17 — P31 adversarial fixes: in-flight decode reservation and an immutable SW shell
- **Phase / issue:** P31 (Codex adversarial pass)
- **What:** Two of the four bugs the adversarial review found.
  - [HIGH, engine] `js/render.js`: a picture is `settled: false` until its `decode()` resolves, and `trimPictures`
    never evicts an unsettled one (it stays reserved). Before, `drop()` subtracted an in-flight decode's pixels
    from `cachedPixels` while the image was still decoding in memory, so an aged, unpainted 256 MP big decode could
    be trimmed to ~0 while `bigDecode` still held it and `admit()` would then start ~252 MP more — ~2× the ceiling.
  - [MED, site] `sw.js`: the `VERSION` cache is now one immutable generation — filled only by install's
    `addAll(SHELL)` and never written from `fetch`. Subresources are cache-first (no background re-put);
    navigations are network-first and no longer write the fresh HTML into the cache. A partial/failed new-worker
    install can no longer leave the active cache mixed across releases, and a client can't run new HTML with modules
    that `fetch` quietly overwrote.
- **Why:** The release work (P31) introduced stale-while-revalidate for the shell, which broke the generation's
  atomicity; and the picture cache's eviction accounting didn't reserve in-flight decodes, so the memory ceiling
  could be bypassed under pressure (crash risk on constrained tabs).
- **Rejected:** Cancelling in-flight decodes on trim (keeping them reserved is simpler and the image is being
  decoded regardless); cache-first navigations (a live deploy must still be picked up — navigations stay
  network-first); keeping any fetch-time cache write (that is exactly what mixes generations).
- **Files:** js/render.js, sw.js, tests/audit.test.mjs
- **Commits:** this one.
- **Tested:** `node --test tests/audit.test.mjs` — new "an aged, still-decoding big picture is not evicted…"
  (ages an unresolved 256 MP decode, requests 3 × 36 MP, asserts the reserved total never exceeds the ceiling and
  the big decode is not dropped), and two new SW tests ("the versioned cache is immutable — fetch never writes it",
  "a new deploy with a partial revalidation failure does not mix generations"); the offline e2e still passes;
  `npm test` 99.
- **Pending:** the two site save/focus bugs (next entry).

## 2026-12-17 — Plan P31: release-readiness fixes (usability, a11y, responsive, performance)
- **Phase / issue:** P31
- **What:** Added `docs/phases/P31-release-readiness.md` and the ROADMAP row for it. Plans the quick wins of the
  2026-12-17 audit (`audit_bsketch_ux.md`): reachable language menu, a persistent save-state indicator and a
  memory-fallback banner, PDF-aware export options, recoverable presentation-ink clear, a library-delete undo,
  disabled undo/redo buttons, toolbar roving tabindex, a non-faded presentation-control resting state, control
  borders at ≥3:1, dialog focus restore, phone tool targets and safe-area insets, the present bar's overflow, the
  text-to-diagram dialog's scroll, a bounded big-picture decode, a cache-first service worker, and the additive
  engine i18n seam Snowlog needs. Records the owner's scoping approval and the larger changes deferred as later
  phases.
- **Why:** The release audit found blockers (five languages unreachable, no durable save state, 28px phone
  targets, a decode that can pass the picture ceiling) that must be fixed before the next 2.x release, and Snowlog
  needs the engine i18n seam to localise the embedded editor.
- **Rejected:** Doing the larger engine changes now (accessible scene model, patch history, resized image insert,
  spatial hit-test, PDF streaming, i18n code-splitting): each is its own phase and touches hot or frozen paths;
  listed as deferred follow-ups instead.
- **Files:** docs/phases/P31-release-readiness.md, docs/ROADMAP.md, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** `scripts/check-records.sh` (docs only); baseline `npm test` 96 and `npm run test:e2e` 46 green
  before any code change.
- **Pending:** implement and test the in-scope items in logical groups; then close the phase.

## 2026-12-10 — The decode ceiling's records say what was tested and what is refused
- **Phase / issue:** P30 follow-up (review of commit 00dba50)
- **What:** P30's *How it was tested* adds the follow-up's counts (`npm test` 96, e2e 46); CHANGELOG's *Security*
  says a picture whose header claims more than the ceiling is never decoded.
- **Why:** The DoD review of 00dba50 found the phase still gave 95 tests and the CHANGELOG did not name the refusal.
- **Rejected:** Moving `decodable` next to `imageFits` in scene.js (the architecture review's Low): Snowlog has
  just copied render.js from 00dba50, and a docs-only commit keeps both copies the same.
- **Files:** docs/phases/P30-audit-fixes.md, CHANGELOG.md, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** `scripts/check-records.sh`.
- **Pending:** —

## 2026-12-10 — A picture whose header claims a huge size is never decoded
- **Phase / issue:** P30 follow-up (Snowlog P28's security review, finding M1)
- **What:** `decodable(size)` in `js/render.js`: no decode, on screen (`picture`) or in an export (`decodeOnce`), of
  a picture whose header claims more than `PICTURE_CEILING` (2 × 2^27) pixels or a side over `MAX_IMAGE_SIDE`
  (32,768); it is a grey box and stays in the file. Pictures over 50 megapixels up to the ceiling still show, one
  decode at a time, as before. THREAT_MODEL's denial-of-service row and P30's Result say so.
- **Why:** A picture failing `imageFits` went down the "over 50 MP" decode path with no upper bound: a small, very
  compressible PNG claiming 30000 × 30000 (about 3.6 GB decoded) crashed the tab on every open of a hostile drawing,
  for example one put in a Snowlog shared vault, and every export of it.
- **Rejected:** Refusing every picture over 50 MP (files from before the limit hold valid ones that must still
  show); a lower ceiling for the one big decode (the budget's ceiling is already the documented hard limit).
- **Files:** js/render.js, tests/audit.test.mjs, docs/THREAT_MODEL.md, docs/phases/P30-audit-fixes.md,
  docs/WORKLOG.md
- **Tested:** `npm test` 96/96 (new: "pictures: a size past the ceiling or the side limit is never decoded, on
  screen or in an export; up to it, it is"); e2e 46/46 in Google Chrome.
- **Pending:** the owner (or the coordinator) pushes `development` and opens the PR; Snowlog copies this commit.

## 2026-12-07 — The two-tab test waits for what is stored
- **Phase / issue:** P30 (PR #57's CI)
- **What:** the e2e test "two tabs on the same drawing" now waits for the conflict copy to be in the drawings list
  (up to 15 s), instead of waiting 5 s for the notice.
- **Why:** on a slow CI runner the conflict save took longer than the wait, so the test failed though the code
  worked; the notice also goes away after 3.5 s, so it is a poor thing to wait for.
- **Rejected:** a longer wait for the notice (it still goes after 3.5 s).
- **Files:** tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** test: the two-tab test waits for the conflict copy to be stored, not for the notice
- **Tested:** the test locally in Chrome; the PR's CI.
- **Pending:** —

## 2026-12-07 — serde_json 1.0.157 in the desktop app
- **Phase / issue:** — (Dependencies check on PR #57)
- **What:** `desktop/src-tauri/Cargo.lock` moves serde_json from 1.0.154 to 1.0.157 (same dependencies; version and
  checksum from the crates.io index).
- **Why:** two advisories published today (RUSTSEC-2026-0649 and RUSTSEC-2026-0650) made OSV-Scanner fail the
  Dependencies check; 1.0.157 fixes both.
- **Rejected:** ignoring them in `osv-scanner.toml` (a fixed version exists); waiting for Dependabot (it blocks the PR).
- **Files:** desktop/src-tauri/Cargo.lock, docs/WORKLOG.md
- **Commits:** build: serde_json 1.0.157 in the desktop app (RUSTSEC-2026-0649, RUSTSEC-2026-0650)
- **Tested:** the Dependencies check on the PR; the desktop builds in CI (Linux, Windows).
- **Pending:** —

## 2026-12-07 — P30 review: the docs, and the security reviews on record
- **Phase / issue:** P30, review round (item 9)
- **What:** STATE says the pen is merged into `main` (PR #51) and not yet released, and that P30 and its review
  round wait on `development`; P30's Result gets the review round and the new test counts. `pictureCache` in
  `js/render.js` is marked test-only (done with item 7). README's project structure needs no change: no module was
  added or removed in the end (`js/history.js` went back into `js/editor.js`). Security review on record: P30's
  changes were reviewed by the security-reviewer and by a Codex adversarial review, in both rounds (the audit's fixes,
  then this review round); the second round's findings are items 2–8 above (the JPEG header bypass among them,
  Medium, reproduced and fixed).
- **Why:** STATE still said the pen was waiting for its PR to `main`, which was merged, and the security reviews
  had no record in the WORKLOG.
- **Rejected:** a separate entry per review (one record of both rounds says the same).
- **Files:** docs/STATE.md, docs/phases/P30-audit-fixes.md, docs/WORKLOG.md
- **Commits:** docs: P30's review round, the pen merged, and the security reviews on record
- **Tested:** `npm test` 95; e2e 46 in Chrome; Semgrep p/default clean; `scripts/check-records.sh` and its tests.
- **Pending:** finding 4 (`.github/`, the owner's); the owner reviews and pushes.

## 2026-12-07 — P30 review: pictures already in a file show again, and decoding has a hard ceiling
- **Phase / issue:** P30, review round (items 6 and 7)
- **What:** in `js/render.js`, a decode starts only through `admit`: the least recently painted pictures go first
  (not those painted in the last 5 s), then a picture starts only if the decoded and decoding total stays within
  `PICTURE_CEILING` (2 × `PICTURE_CACHE_PIXELS`); one that doesn't is a grey box and is tried again every 500 ms
  (`onImageReady`). A picture over 50 megapixels (only from a file: inserts and pastes are still refused) is decoded
  again, one at a time (`bigDecode`) and only while the total is within the ceiling. One whose header gives no size
  stays a grey box. A failed decode frees its pixels. `paintScene` is now driven by a generator (`paintSteps`) that
  yields each visible picture: the editor gets it from the cache, and `toImageBlob` (`paintSceneOnce`) decodes one
  at a time outside the cache and lets each go once painted. `imagesReady` is gone (only the export used it).
  `pictureCache` is marked test-only. THREAT_MODEL's row says what holds, in numbers.
- **Why:** pictures over 50 megapixels in valid v1 files had become grey boxes (the format is frozen), and the
  budget only trimmed pictures not painted lately, so a burst, or an export that decoded every picture at once,
  could go far past it.
- **Rejected:** decoding pictures with no size from the header (nothing would bound them; few real files lack a
  readable header, documented as the one case still grey); showing pictures over 50 megapixels in on-page SVG
  (library thumbnails, Snowlog's previews), where the browser decodes them outside any budget: left out, documented.
- **Files:** js/render.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs, docs/THREAT_MODEL.md, CHANGELOG.md,
  docs/WORKLOG.md
- **Commits:** fix: pictures over 50 megapixels in a file show again, one decode at a time, and no decode starts past a hard ceiling
- **Tested:** a unit test with a stand-in Image: a burst of ten 36-megapixel pictures starts seven (the ceiling), the
  rest wait and start once the first go; two 64-megapixel pictures decode one after the other and both paint; one
  with no size never decodes; an export never has two decodes at once and keeps nothing. It fails on the old code.
  e2e in Chrome: a 51.8-megapixel PNG in a drawing paints on a canvas and in a PNG export (fails on the old code).
- **Pending:** item 9 (docs).

## 2026-12-07 — P30 review: a JPEG's size read the way libjpeg reads it
- **Phase / issue:** P30, review round (item 5, security, Medium, reproduced)
- **What:** `jpegSize` follows libjpeg's `next_marker`/`read_markers`: non-marker bytes, FF 00 (a stuffed byte) and
  FF fill bytes are skipped; RSTn and TEM have no length; only APPn (E0–EF), COM, DQT, DHT, DAC, DRI and DNL are
  skipped by their length; the first SOFn gives the size. Any other marker before it (SOS, EOI, a second SOI, JPG,
  JPGn, reserved), a length under 2 or a cut SOF gives null, so the picture is not decoded.
- **Why:** the old reader took FF 00 for a segment with a length and landed on a fake 1x1 SOF hidden in a comment,
  so a crafted 8000x8000 picture passed the 50-megapixel check and was decoded.
- **Rejected:** only refusing FF 00 and unknown markers (the coordinator's first option): following libjpeg also
  reads valid files that have garbage between markers, which libjpeg and the browser decode.
- **Files:** js/scene.js, tests/audit.test.mjs, docs/WORKLOG.md
- **Commits:** fix: a JPEG's size is read the way libjpeg reads its markers, so a fake size can't hide the real one
- **Tested:** a test built at runtime like the reported file (FF 00 00 09, then a comment holding a fake 1x1 SOF, then
  the real 8000x8000 SOF) gives 8000x8000 and is refused; it fails with the old reader. The reported file itself
  (scratchpad) also reads 8000x8000. Fail-closed cases for SOS, EOI, SOI, JPG, JPGn, reserved, short length, cut SOF.
- **Pending:** the rest of the review round.

## 2026-12-07 — P30 review: merges within the limits, saves under a lock, the same change is a save
- **Phase / issue:** P30, review round (items 2, 3 and 4)
- **What:** `mergeScenes` checks the union with `overLimits`: past a limit it returns mine alone, `conflict: true`
  and `limit`, so a merge of two scenes that fit never gives one `serializeScene` refuses. `webStore.swap` runs its
  read-compare-write inside `navigator.locks.request('bsketch-scene-<id>')` (`locked`); without `navigator.locks` it
  runs as before, with a comment saying what that leaves. Every store's `swap` (IndexedDB, localStorage, memory)
  resolves true when what is stored is already the text being written. The embedder contract (`over_limits` caught
  like a failed save, `limit` kept like a conflict) is in ARCHITECTURE's Snowlog bullet, the CHANGELOG and STATE.
- **Why:** Snowlog's merge-and-save could join two valid scenes into one serializeScene refuses on every save;
  localStorage's read and write are two calls that two tabs could interleave; and two tabs making the same change
  got a needless conflict copy.
- **Rejected:** a Web Lock around the IndexedDB swap too (its readwrite transactions over one store already run one
  at a time, so the lock would add a round trip and nothing else); cutting the merged scene to fit (it would drop
  someone's elements silently).
- **Files:** js/scene.js, js/store.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs, docs/ARCHITECTURE.md,
  CHANGELOG.md, docs/STATE.md, docs/phases/P30-audit-fixes.md, docs/WORKLOG.md
- **Commits:** fix: a merge past the limits is a conflict, saves to localStorage take a lock, and the same change twice is a save
- **Tested:** `npm test`: three new tests in `tests/audit.test.mjs` (merge past the elements limit; the lock held
  before any read, and no lock; the same change in memory and localStorage), each failing without its fix; e2e in
  Chrome: IndexedDB and localStorage (with the browser's real Web Locks) save the same change as a save.
- **Pending:** the rest of the review round.

## 2026-12-07 — P30 review: undo steps back in the editor, and pictures that leave go
- **Phase / issue:** P30, review round (items 1 and 8)
- **What:** `createHistory` (with `MAX_STEPS`, `MAX_CHARS`) moves from `js/history.js` into `js/editor.js`, and
  `js/history.js` is removed (`sw.js` no longer lists it; cache `sketch-v28`). A step now holds the pictures its
  elements use (the drawing's own strings, no copies), and the history's size counts them once each. The drawing
  keeps only the pictures its elements use: a picture taken out by undo, or whose insert was refused for passing the
  limits, is dropped from `scene.files` and lives on only in the steps that hold it; undo or redo brings it back.
  `insertImage` resolves false when the insert was refused.
- **Why:** Snowlog's `scripts/update-sketch.mjs` copies the engine's files by name, so a new module broke its copy;
  and an undone or refused picture stayed in memory with nothing using it, outside the history's budget.
- **Rejected:** folding it into `js/scene.js` (it is the editor's, and scene.js stays the file format and geometry);
  keeping the pictures in `scene.files` and only counting them (they would still never go).
- **Files:** js/editor.js, js/history.js (removed), sw.js, docs/ARCHITECTURE.md, tests/audit.test.mjs,
  tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** fix: the undo steps live in the editor again, and a picture no step or element uses is let go
- **Tested:** `npm test` 91 (the history test now with pictures: counted once, freed with their last step); e2e in
  Chrome: insert, undo, redo and a refused insert, read from an editor's `getScene().files`; undo, limits, pictures
  and the 10,000-element tests pass.
- **Pending:** the rest of the review round.

## 2026-12-07 — P30 closed
- **Phase / issue:** P30
- **What:** the phase's Result, STATE (P30 done, finding 4 as the owner's item), ROADMAP ✅, CHANGELOG (Fixed and
  Security under Unreleased), THREAT_MODEL (huge files; a new row for lost work), RISKS (R-005) and ARCHITECTURE
  (`js/history.js`; how saving and the limits work).
- **Why:** the phase's fixes are all in, and closing a phase updates these records.
- **Rejected:** nothing.
- **Files:** docs/phases/P30-audit-fixes.md, docs/STATE.md, docs/ROADMAP.md, docs/THREAT_MODEL.md, docs/RISKS.md,
  docs/ARCHITECTURE.md, CHANGELOG.md, docs/WORKLOG.md
- **Commits:** docs: P30 closed
- **Tested:** `npm test` 91; e2e 44 in Chrome; Semgrep p/default clean; `scripts/check-records.sh` and
  `scripts/test-check-records.sh` pass.
- **Pending:** the owner reviews and pushes, and applies finding 4 in `.github/workflows/pages.yml`. Snowlog's next
  engine update: `serializeScene` now throws `over_limits` for a scene past the format's limits (Snowlog should
  catch it like a failed save), and `createEditor`'s `destroy()` forgets the scene's pictures.

## 2026-12-07 — Tests for the presentation pen's tablet paths
- **Phase / issue:** P30 (finding 12 of the Codex audit)
- **What:** an e2e walkthrough of the pen with a stylus (`pointerType: "pen"` through DevTools): a finger draws
  before any stylus, the stylus draws, touches are then ignored; `pointercancel` ends the stroke so later moves of
  that pointer draw nothing; one coalesced batch of 21,990 points (19,990 in one place, then a sweep) stops at the
  20,000-point cap inside the batch, and a full slide takes no new stroke until cleared; each slide keeps its own ink.
- **Why:** the existing pen test used the mouse only, so a regression in the stylus, touch, coalesced-batch or cancel
  paths would have passed CI.
- **Rejected:** a test hook in the editor to read the ink (the pixels on the canvas say it without changing the code).
- **Files:** tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** test: the presentation pen with a stylus, touches, a coalesced batch over the cap and pointercancel
- **Tested:** e2e in Chrome; checked against three broken copies of the editor (touch suppression removed, the cap
  checked outside the batch, `pointercancel` not handled): each one fails it.
- **Pending:** the owner still tries the pen on a real tablet.

## 2026-12-07 — destroy() removes the editor's document listener
- **Phase / issue:** P30 (finding 10 of the Codex audit)
- **What:** the editor's `fullscreenchange` handler is a named function, removed from `document` in `destroy()`.
- **Why:** every editor mounted and destroyed (Snowlog does it as notes open and close) left a listener holding the
  whole old editor, and all of them ran on every later full-screen change.
- **Rejected:** an AbortController for every listener (the others are on the editor's own nodes, which go with it).
- **Files:** js/editor.js, tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** fix: an editor that is destroyed takes its full-screen listener with it
- **Tested:** e2e in Chrome: three editors created and destroyed leave the document's `fullscreenchange` listeners as
  they were, counted with DevTools' `DOMDebugger.getEventListeners` (fails on the old code); `npm test` 91.
- **Pending:** the rest of P30.

## 2026-12-07 — The service worker waits for its cache writes
- **Phase / issue:** P30 (finding 9 of the Codex audit)
- **What:** the copy the service worker keeps of each fetched file is written inside `ev.waitUntil(…)`, so the
  worker lives until it is stored; a failed write is ignored as before.
- **Why:** the worker could be stopped as soon as the page had its answer, before the copy was written, and an offline
  start then got an older file.
- **Rejected:** awaiting the write before answering (it would delay every request for nothing).
- **Files:** sw.js, tests/audit.test.mjs, docs/WORKLOG.md
- **Commits:** fix: the service worker stays alive until its copy of a file is written
- **Tested:** `npm test` 91: sw.js run in a `vm` with a stand-in cache whose write is held back; the extended lifetime
  ends only after it (fails on the old code). e2e "opens offline once it has loaded" passes.
- **Pending:** the rest of P30.

## 2026-12-07 — Pictures: size checked before decoding, a bounded cache
- **Phase / issue:** P30 (finding 8 of the Codex audit)
- **What:** `imageSize(data)` reads a picture's width and height from its header without decoding it (PNG's IHDR,
  every GIF frame, JPEG's SOF markers, WebP's VP8, VP8L and VP8X), going by the bytes rather than the claimed type;
  `imageFits` allows at most 50 megapixels and 32,768 pixels a side. Inserting a bigger picture says "too big to use"
  before anything is decoded; one in a file stays in the file but is shown as a grey box and left out of library
  thumbnails. The decoded pictures are kept up to about 134 million pixels and 300 pictures, least recently painted
  first (one painted in the last 5 s stays, so pictures on screen are never decoded over and over), and an editor
  that is destroyed forgets its scene's pictures (`forgetPictures`). New string in every language.
- **Why:** a small file could declare a huge picture and make the browser allocate gigabytes when decoding it, and
  the decoded pictures were kept by count only, across drawings and editors.
- **Rejected:** decoding first and checking the size after (the allocation is what to avoid); a hard pixel budget
  with no recency (pictures on screen past it would be decoded again on every paint); dropping too-big pictures from
  files (the format is frozen: they stay, just not shown).
- **Files:** js/scene.js, js/render.js, js/editor.js, js/i18n.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs,
  docs/WORKLOG.md
- **Commits:** fix: a picture's size is checked from its header before decoding, and decoded pictures are bounded
- **Tested:** `npm test` 90 (each header, the bytes over the claimed type, broken headers, the limits; the cache with
  a stand-in Image and clock: never decodes a too-big one, stays within budget, keeps what was just painted, forgets
  an editor's); e2e in Chrome: the headers of PNG, JPEG and WebP as Chrome encodes them, and a 20,000 × 20,000 PNG
  refused with its notice (fails on the old code).
- **Pending:** the rest of P30.

## 2026-12-07 — Undo history bounded by size
- **Phase / issue:** P30 (finding 6 of the Codex audit)
- **What:** the undo and redo steps live in `js/history.js`: at most 200 steps and 64 Mi characters (about 128 MB)
  between them; past either, the oldest undo steps go first, then the farthest redo ones; the newest undo step always
  stays. Closing a step no longer writes the whole drawing out again to see whether it changed: elements that are
  the same objects as when the step opened are unchanged (they are never changed in place), and only the others are
  compared. `sw.js` keeps the new file (cache `sketch-v27`).
- **Why:** each step is a full copy of the drawing, so 200 steps of a big drawing could hold gigabytes and crash the
  tab; and every change serialized the whole drawing twice.
- **Rejected:** keeping steps as shared element arrays instead of text (far smaller, but one change in place anywhere
  would silently corrupt the history; text can't be changed); operation deltas (a rewrite of every action).
- **Files:** js/history.js (new), js/editor.js, sw.js, tests/audit.test.mjs, docs/WORKLOG.md
- **Commits:** fix: the undo history is bounded by size, and closing a step doesn't serialize the drawing again
- **Tested:** `npm test` 88 (by count, by size, a step bigger than the budget kept, redo trimmed, forty 4 MB steps);
  e2e in Chrome: undo, the keyboard walkthrough, offline, portable and the 10,000-element test pass.
- **Pending:** the rest of P30.

## 2026-12-07 — Saving never loses work: failed saves and two tabs
- **Phase / issue:** P30 (findings 2 and 3 of the Codex audit)
- **What:** a save that fails (a full or blocked storage) leaves the change waiting: `flush()` resolves false and
  keeps `pending` until a write is confirmed; switching drawings, a new drawing, opening a file, a template or a
  language change stay on the drawing (its notice offers "Save"), and the next change or switch tries again. Saves
  run one after another. `createDrawing` and `openDrawing` change the list in memory only once it is stored. Two tabs:
  every store has `swap(id, expected, text)`, which writes only if the stored drawing is still the one this tab read
  or wrote (in IndexedDB, read and write in one transaction); when another tab changed it, this tab's version is kept
  as a new drawing, "<name> (conflict copy)", which this tab goes on with, and a notice says so. New strings in every
  language. `tests/e2e/cdp.mjs` can open a second tab in the same context (`page.newTab()`).
- **Why:** a failed save was only a notice, and switching drawings then replaced the only copy of the change; and two
  tabs on one drawing silently overwrote each other's work, the last save winning.
- **Rejected:** a revision number stored with each drawing (it would change what is stored; comparing the stored text
  does the same without that); a BroadcastChannel or Web Lock (the check inside one IndexedDB transaction is enough to
  never lose work; a tab that is behind gets a copy rather than a live refresh); refreshing an idle tab when it gets
  focus (small, but it would change the view under the user; left as a possible improvement).
- **Files:** js/app.js, js/store.js, js/drawings.js, js/i18n.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs,
  tests/e2e/cdp.mjs, docs/WORKLOG.md
- **Commits:** fix: a failed or concurrent save keeps the change, and another tab's work is never overwritten
- **Tested:** `npm test` 87 (`swap` in memory and localStorage stores; `createDrawing`/`openDrawing` with a throwing
  storage); e2e in Chrome: IndexedDB `put` made to throw, the change survives a switch attempt and is saved once
  writes work; two tabs on one drawing, the later save becomes a conflict copy and both go on (both fail on the old
  code).
- **Pending:** the rest of P30.

## 2026-12-07 — The format's limits kept while drawing
- **Phase / issue:** P30 (finding 1 of the Codex audit)
- **What:** `overLimits(scene)` says which of the format's limits a drawing passes (20,000 elements, 5,000 points per
  line, 10,000 characters per text, 500 pictures, 60 MB of pictures), and `serializeScene` throws `over_limits`
  instead of writing such a drawing. The editor checks when a change closes (`changed()`): one that would pass a limit
  is undone at once, with a notice. That covers every way in (duplicate, draw, paste, text to diagram, pictures,
  library items, Ctrl+arrow keys). A pencil stroke stops growing at 5,000 points (with the notice) and the text box
  takes at most 10,000 characters. The library keeps its pictures within 60 MB when an item is added or a library
  imported: what doesn't fit is left out with the "library is full" notice (before, importing dropped the oldest
  items past 200 without a word). Save says so if the drawing can't be written. New strings in every language.
- **Why:** the editor could save a drawing bigger than the format allows, and opening it again cut it without a word
  (duplicating 11,000 elements lost 2,000 on the next open).
- **Rejected:** checking each action on its own (easy to miss one; the check when a change closes covers them all);
  cutting the drawing to the limits when saving (that is the silent loss being fixed); a check on coordinates
  beyond ±1,000,000 (not among the findings; noted in the phase).
- **Files:** js/scene.js, js/editor.js, js/app.js, js/i18n.js, tests/audit.test.mjs, tests/e2e/editor.e2e.mjs,
  docs/WORKLOG.md
- **Commits:** fix: a change that would pass the format's limits is undone with a notice, never saved and cut
- **Tested:** `npm test` 85 (limits at and past each boundary, `serializeScene` refusing, libraries as `parseLibrary`
  keeps them); e2e in Chrome: duplicating 19,999 elements, the 20,001st rectangle, a 5,200-move pencil stroke and a
  10,050-character text (fails on the old code).
- **Pending:** the rest of P30.

## 2026-12-07 — Opening files: cut before mapping, and duplicate ids
- **Phase / issue:** P30 (findings 5 and 7 of the Codex audit)
- **What:** `fromExcalidraw` cuts an element's points to 5,000 before turning them into objects, and `parseLibrary`
  cuts the items to 200 before looking at them (all three library forms). A file whose elements repeat an id: the
  first keeps it, and what refers to it (arrows, texts) goes to that one; later ones get new ids (`uniqueIds`, in
  `withFiles`, so `.sketch`, Excalidraw files, libraries and the browser's storage all go through it). The format's
  limits are exported constants (`MAX_ELEMENTS`, `MAX_POINTS`, `MAX_TEXT`, `MAX_FILES`).
- **Why:** a file with millions of points or items made millions of objects that were thrown away right after,
  enough to freeze the tab; and with two elements sharing an id, deleting one deleted both.
- **Rejected:** refusing a file with duplicate ids (the owner's instruction prefers repairing it; nothing is lost);
  detaching references to a repeated id (they go to the first, which is what a reader would expect).
- **Files:** js/scene.js, tests/audit.test.mjs, docs/WORKLOG.md
- **Commits:** fix: imports cut what they can't keep before mapping it, and repeated ids get new ones
- **Tested:** `npm test` 84; the new tests count reads past the limits with proxies (they fail on the old code) and
  check a valid file keeps its ids.
- **Pending:** the rest of P30.

## 2026-12-07 — P30 opened; the 2.0.0 format fixture
- **Phase / issue:** P30 (finding 11 of the Codex audit)
- **What:** P30's phase file, its ROADMAP row and STATE. `tests/fixtures/format/sketch-2.0.0.sketch`, made by
  `scripts/make-format-fixtures.mjs` from `v2.0.0` (now in its list); `tests/format.test.mjs` requires a file from
  every release and from package.json's version, so the next release can't ship without its own.
- **Why:** the format promise says every release adds its file, and 2.0.0 had none: a regression in a field only
  2.0.0 writes would have passed.
- **Rejected:** reading the list of releases from git tags in the test (the test would depend on the clone having
  them).
- **Files:** tests/fixtures/format/sketch-2.0.0.sketch, tests/format.test.mjs, scripts/make-format-fixtures.mjs,
  docs/phases/P30-audit-fixes.md, docs/ROADMAP.md, docs/STATE.md, docs/WORKLOG.md
- **Commits:** test: the 2.0.0 format fixture, and the current version's is required
- **Tested:** `npm test` 82 (the format test fails without the new file: checked by moving it away).
- **Pending:** the rest of P30.

## 2026-12-05 — The pen's point cap, after review
- **Phase / issue:** — a small improvement after 2.0, no phase; follows "A pen while presenting"
- **What:** each slide's ink keeps a running count of its points instead of adding up every stroke on each move,
  and the 20,000-point cap is checked for every coalesced point, so a burst from a stylus can't go past it. STATE
  says the pen is in the PR to main and that Snowlog takes it in its next engine update.
- **Why:** the security review's two Lows (2026-12-05) and the architecture review's note on STATE.
- **Rejected:** a phase and ROADMAP row for the pen (after 2.0 only fixes and small improvements, without phases).
- **Files:** js/editor.js, docs/STATE.md, docs/WORKLOG.md
- **Commits:** fix: count the pen's points as they come and cap them inside the coalesced loop
- **Tested:** `npm test` 81; e2e 38 in Chrome; Semgrep clean.
- **Pending:** the owner tries the pen on a tablet with a stylus.

## 2026-12-05 — A pen while presenting
- **Phase / issue:** — a small improvement after 2.0, no phase (ROADMAP: "after 2.0 only fixes and small
  improvements"); owner's request: "the laser fades; with a tablet I want to draw"
- **What:** the presentation bar gets a laser button, a pen button and "clear the drawing on this slide" (keys L, P,
  C). The pen draws red ink with a finger, a stylus (every coalesced point, so lines are smooth) or the mouse; each
  slide keeps its own ink until cleared; it is never written into the drawing and goes when the presentation ends.
  Once a stylus has drawn, touches are ignored (the hand resting on the screen). At most 20,000 points per slide,
  counted as they come and checked for every coalesced point.
  The help's presentation keys and the status line say so, in every language.
- **Why:** the owner chose ink that stays on the slide and isn't saved (2026-12-05).
- **Rejected:** saving the strokes into the drawing as pencil elements (the owner preferred the slide-only ink);
  colours and widths for the pen (one red, as the laser, until someone asks).
- **Files:** js/editor.js, js/i18n.js, index.html, sw.js (cache version), tests/e2e/editor.e2e.mjs, README.md,
  CHANGELOG.md, docs/WORKLOG.md
- **Commits:** feat: a pen to draw on the slide while presenting
- **Tested:** `npm test` 81; e2e 38 in Chrome (new: the pen's ink stays after the laser would fade, C and the button
  clear it, nothing goes into the drawing, a new presentation starts clean); checked by hand in the browser.
- **Pending:** the owner tries it on a tablet with a stylus; Snowlog takes it in its next engine update (R-004).

## 2026-12-02 — bsketch 2.0.0
- **Phase / issue:** P27 (the release), S8; P24 dropped, P25 and P19 done
- **What:** version 2.0.0 in package.json, the desktop app (tauri.conf.json, Cargo.toml, Cargo.lock) and CHANGELOG
  (`[2.0.0]`, one section of each kind). The owner: no signing (R-001 accepted, P24 dropped), the screen-reader and
  device checks accepted, the own subdomain bsketch.bendi.dev (R-006 mitigated); addresses in README, SUPPORT, STATE
  and the Excalidraw export's `source` changed to it. ROADMAP: S3, S6, P19, P25 done.
- **Why:** the owner's go for 2.0.0 ("genera la release").
- **Rejected:** nothing.
- **Tested:** `npm test`, `npm run test:e2e`.
- **Pending:** the owner enforces HTTPS in Pages' settings (it is off: offline use and installing need it); after the
  merge, `~/workspace/claude/bsketch-release.sh 2.0.0`.
- **Files:** package.json, desktop/src-tauri/{tauri.conf.json,Cargo.toml,Cargo.lock}, js/scene.js, CHANGELOG.md,
  README.md, SUPPORT.md, docs (RISKS, ROADMAP, STATE, WORKLOG, phases/P24, P25, P27)

## 2026-12-02 — Device checks (P19) by the agent
- **Phase / issue:** P19
- **What:** Playwright in Firefox (Gecko, in a Linux container), WebKit and an emulated iPhone against the site and the
  portable file; the macOS app by hand. All pass; results in P02's table; R-002 mitigated.
- **Why:** the owner asked the agent to run the checks it can before 2.0.
- **Rejected:** treating the macOS app's empty first window as a bug: it didn't happen again on any later launch, nor
  with four earlier builds (bisected to rule out a regression).
- **Tested:** the scripts are outside the repository (the agent's scratch folder); no code changed.
- **Pending:** the owner: Windows, a real phone, a screen reader (P25), signing (P24), R-006; then 2.0.0 (P27).
- **Files:** docs (phases/P02-owner-tests-and-release.md, RISKS, ROADMAP, STATE, WORKLOG)

## 2026-12-02 — Chinese and Japanese (P29)
- **Phase / issue:** P29
- **What:** ZH and JA dictionaries (253 strings each), the language menu (简体中文, 日本語), the templates in both;
  `js/scene.js`: text inside a shape wraps between Chinese and Japanese characters (they don't use spaces; Latin words
  stay whole), the fallback measurer counts them as wide as the font size, and both fonts list system fonts with their
  characters (Hiragino, PingFang, Yu Gothic, Microsoft YaHei, Noto Sans CJK) after the Latin ones.
- **Why:** the owner's languages: English, Spanish, French, Portuguese, German, Italian, Chinese and Japanese.
- **Rejected:** shipping a CJK handwriting font (several MB, against "nothing more to download"); line-break rules
  for punctuation (kinsoku) for now.
- **Tested:** `npm test` 81 pass (a wrapping test with its own measurer), `npm run test:e2e` 37 pass.
- **Pending:** a native speaker's read; kinsoku if someone asks.
- **Files:** js/{i18n,prefs,templates,scene}.js, index.html, tests/{scene.test.mjs,e2e/editor.e2e.mjs}, README.md,
  CHANGELOG.md, docs (ROADMAP, WORKLOG)

## 2026-12-02 — German and Italian (P28)
- **Phase / issue:** P28
- **What:** DE and IT dictionaries (253 strings each), `LANGS`, `LANG_CHOICES`, the language menu (Deutsch,
  Italiano), the five templates in both; tests: the language choice (a Russian browser now stands for "not offered"),
  every language translates the probe strings, the e2e menu walkthrough in German and Italian.
- **Why:** the owner's languages: English, Spanish, French, Portuguese, German, Italian (Chinese and Japanese next).
- **Rejected:** nothing.
- **Tested:** `npm test` 80 pass, `npm run test:e2e` 35 pass.
- **Pending:** a native speaker's read; P29 (Chinese and Japanese).
- **Files:** js/{i18n,prefs,templates}.js, index.html, tests/{scene.test.mjs,e2e/editor.e2e.mjs}, README.md,
  CHANGELOG.md, docs (ROADMAP, WORKLOG)

## 2026-12-01 — Templates: blank lines with spaces left by removing Catalan
- **Phase / issue:** — (CI: editorconfig)
- **What:** `js/templates.js` had five lines with only spaces where the Catalan texts were removed; deleted.
- **Why:** the formatting check (editorconfig-checker) refuses trailing whitespace.
- **Rejected:** nothing.
- **Tested:** `npm test` 80 pass; no line ends in a space.
- **Pending:** nothing.
- **Files:** js/templates.js, docs/WORKLOG.md

## 2026-12-01 — Catalan removed; German, Italian, Chinese and Japanese planned
- **Phase / issue:** P28, P29 (planned)
- **What:** the CA dictionary, `ca` in `LANGS`, `LANG_CHOICES`, the language menu and the templates; tests updated
  (a Catalan browser gets its next language); ROADMAP: P28 German and Italian, P29 Chinese and Japanese (replacing
  the Galician and Basque plan); README.
- **Why:** the owner chose the languages: English, Spanish, French, Portuguese, German, Italian, Chinese and
  Japanese. Each language costs every new string; Catalan, Galician and Basque aren't among them.
- **Rejected:** keeping Catalan (the owner's call); Galician and Basque (their translations are kept aside, not
  integrated, in case someone asks).
- **Tested:** `npm test` 80 pass; the e2e language and help walkthroughs.
- **Pending:** P28, P29.
- **Files:** js/{i18n,prefs,templates}.js, index.html, tests/{scene.test.mjs,e2e/editor.e2e.mjs}, README.md,
  CHANGELOG.md, docs (ROADMAP, WORKLOG)

## 2026-12-01 — "Català / Valencià"; Galician and Basque planned
- **Phase / issue:** P28 (planned)
- **What:** the language menu shows Catalan as "Català / Valencià" (`index.html`); ROADMAP: P28, Galician and Basque.
- **Why:** the owner wants every language of Spain; Valencian is the same language as Catalan, served by the same
  dictionary (a browser in `ca-ES-valencia` already gets Catalan).
- **Rejected:** a separate Valencian dictionary; removing Catalan.
- **Tested:** `npm test`.
- **Pending:** P28.
- **Files:** index.html, docs (ROADMAP, WORKLOG)

## 2026-12-01 — AGENTS.md and CLAUDE.md up to date
- **Phase / issue:** — (documentation audit)
- **What:** CLAUDE.md: `.claude/launch.json` already defines the local server, and the template's "P03" example is
  gone; AGENTS.md: no `README.es.md` exception (the file doesn't exist); the stack is ADR 0002.
  Committed by the owner: guardrail files.
- **Why:** an audit of the documentation against the code found these lines still as the template left them.
- **Rejected:** keeping the template's wording (it describes a project with no code yet).
- **Tested:** documentation only.
- **Pending:** nothing.
- **Files:** AGENTS.md, CLAUDE.md, docs/WORKLOG.md

## 2026-12-01 — Documentation up to date after an audit; Node 22 in `engines`
- **Phase / issue:** — (documentation audit, both projects)
- **What:** README (the site's address, downloads from releases, Snowlog as a way to use it, every shortcut of the
  in-app help, PDF, the modules), STATE (S8, what waits for the owner), ROADMAP statuses, RISKS phases, THREAT_MODEL,
  SETUP (portable file name, Tauri CLI from the lockfile, npm in Dependabot), ARCHITECTURE (formats, PDF, text to
  diagram), SECURITY, CHANGELOG (`url`/`cookie`); `package.json` `engines` is now Node 22, as SETUP says (the tests
  use the global `WebSocket`).
- **Why:** the owner asked to check that both projects are documented and up to date.
- **Rejected:** changing SETUP to Node 20 (the e2e walkthroughs need Node 22's global `WebSocket`).
- **Tested:** `npm test` 80 pass.
- **Pending:** AGENTS.md and CLAUDE.md (owner's files).
- **Files:** README.md, SECURITY.md, CHANGELOG.md, package.json, docs (STATE, ROADMAP, RISKS, THREAT_MODEL, SETUP, ARCHITECTURE)

## 2026-11-26 — Pages: build and deploy in separate jobs
- **Phase / issue:** —
- **What:** `.github/workflows/pages.yml` has a `build` job (checkout, the site, the portable file, the Pages artifact)
  and a `publish` job (`needs: build`) that only deploys; the `github-pages` environment is on the deploy job only.
- **Why:** "Publish to GitHub Pages" failed on `main` with "No artifacts named github-pages": in one job the deploy
  listed the run's artifacts about 0.1 s after the upload and found none (eventual consistency); reruns failed the
  same way. Two jobs is GitHub's own pattern and gives the artifact time to be listed.
- **Rejected:** a `sleep` before the deploy (still a race, only less likely).
- **Files:** .github/workflows/pages.yml, docs/WORKLOG.md
- **Commits:** this one (a guardrail file: committed by the owner with `GUARDRAILS_OWNER_CHANGE=1`).
- **Tested:** actionlint-style review of the YAML; the next push to `main` runs it.
- **Pending:** —

## 2026-11-26 — Dev container: Claude Code pinned by a lockfile
- **Phase / issue:** —
- **What:** `.devcontainer/claude-code/package.json` and `package-lock.json` (Claude Code 2.1.319 and its platform
  packages, each with its integrity hash); the Dockerfile installs them with `npm ci` into `/opt/claude-code` and
  links `claude` into `/usr/local/bin`, instead of `npm install -g` by version; Dependabot gets an npm entry for that
  folder (weekly, 7-day cooldown); SECURITY_GUIDE updated.
- **Why:** Scorecard's Pinned-Dependencies flagged the `npm install -g` (only the top package's version was fixed;
  nothing checked what was downloaded).
- **Rejected:** Claude Code's native installer (a script from the network, harder to pin); leaving the alert.
- **Files:** .devcontainer/Dockerfile, .devcontainer/claude-code/package.json, .devcontainer/claude-code/package-lock.json,
  .github/dependabot.yml, docs/SECURITY_GUIDE.md, docs/WORKLOG.md
- **Commits:** this one (guardrail files: committed by the owner with `GUARDRAILS_OWNER_CHANGE=1`).
- **Tested:** the lockfile resolves 2.1.319 with glibc and musl variants told apart (`libc`), so `npm ci` on Ubuntu
  installs the glibc one; OSV has no advisory for 2.1.319. The image is built by the `Devcontainer` workflow on the PR.
- **Pending:** —

## 2026-11-23 — mcp-builder skill: `mcp>=1.30.0` (five more advisories)
- **Phase / issue:** —
- **What:** `.claude/skills/mcp-builder/scripts/requirements.txt` asks for `mcp>=1.30.0` instead of `mcp>=1.28.1`.
- **Why:** after the previous change, Scorecard on `main` listed GHSA-5h93-6whr-6q8j, GHSA-84m7-p3x7-pcfv,
  GHSA-qx49-fqc8-xw99, GHSA-rwrf-2pqf-9j8j and GHSA-w4fh-qvv9-3v23, all fixed in 1.30.0 (the 1.28.1 floor came
  from the PYSEC entries only).
- **Rejected:** —
- **Files:** .claude/skills/mcp-builder/scripts/requirements.txt, docs/WORKLOG.md
- **Commits:** this one (a guardrail file: committed by the owner with `GUARDRAILS_OWNER_CHANGE=1`).
- **Tested:** an OSV query for `mcp` 1.30.0 returns no advisories (1.28.1 returns these five); `anthropic` 0.39.0
  has none.
- **Pending:** —

## 2026-11-23 — Desktop: `url` 2.5.9 and `cookie` 0.18.3 (new advisories)
- **Phase / issue:** —
- **What:** `desktop/src-tauri/Cargo.lock`: `url` 2.5.8 → 2.5.9 (RUSTSEC-2026-0592, stack overflow in `Url::origin()`
  on nested `blob:` URLs), `cookie` 0.18.2 → 0.18.3 (RUSTSEC-2026-0594, private cookie nonces repeating after a
  fork), and `form_urlencoded` 1.2.2 → 1.2.3, which `url` 2.5.9 needs. Versions and checksums from the crates.io
  index; no other dependency changes.
- **Why:** OSV-Scanner (Dependencies job) failed on PR #30 with the two advisories published on 2026-11-20 and -23.
- **Rejected:** ignoring them in `osv-scanner.toml` (a fixed version exists).
- **Files:** desktop/src-tauri/Cargo.lock, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** an OSV query of every locked package leaves only the three already ignored (with reasons); the Desktop
  workflow builds with this lockfile.
- **Pending:** —

## 2026-11-23 — CodeQL note on the 10,000-element e2e test, second try
- **Phase / issue:** P25
- **What:** key presses through a helper defined in the page and called with fixed text; the export buttons and the
  blob count without interpolated strings.
- **Why:** the alert stayed open after the `JSON.stringify` change (CodeQL doesn't count it as sanitizing code).
- **Rejected:** dismissing the alert as a false positive (the change is small).
- **Files:** tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** the 10,000-element e2e test passes.
- **Pending:** —

## 2026-11-21 — mcp-builder skill: `mcp>=1.28.1` (known vulnerabilities)
- **Phase / issue:** —
- **What:** `.claude/skills/mcp-builder/scripts/requirements.txt` asks for `mcp>=1.28.1` instead of `mcp>=1.1.0`.
- **Why:** Scorecard's Vulnerabilities check (code scanning alert 10) lists PYSEC-2026-1616, -1617, -1618, -3482 and -3483 for `mcp` below 1.28.1; the file comes from project-template, fixed there too.
- **Rejected:** dismissing the alert (the floor is what a fresh install could resolve to).
- **Files:** .claude/skills/mcp-builder/scripts/requirements.txt, docs/WORKLOG.md
- **Commits:** this one (a guardrail file: committed by the owner with `GUARDRAILS_OWNER_CHANGE=1`).
- **Tested:** the OSV entries give 1.28.1 as the highest fixed version.
- **Pending:** —

## 2026-11-21 — CodeQL note on the 10,000-element e2e test
- **Phase / issue:** P25
- **What:** the test presses keys through a helper defined in the page and called with fixed text, so no code is
  built from values (a first try with `JSON.stringify` still left the alert open: CodeQL doesn't take it as enough).
- **Why:** CodeQL "improper code sanitization" on PR #30 (the values were constants; fixed anyway).
- **Rejected:** dismissing the alert.
- **Files:** tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** the e2e test passes.
- **Pending:** —

## 2026-11-21 — P25 follow-up: the safe start no longer trips on a quick reload
- **Phase / issue:** P25
- **What:** the "being shown" mark is also taken away on `pagehide`, so reloading before the first paint isn't taken
  for a crash (CI caught it: "a drawing saved by an older version is kept" got an empty new drawing); the safe-start
  e2e now sets the mark from another page of the site.
- **Why:** CI failed on `b24cc6f`.
- **Rejected:** a longer delay before taking the mark away (still a race).
- **Files:** js/app.js, tests/e2e/editor.e2e.mjs, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** `npm test` 80 pass; `npm run test:e2e` 34 pass; the two tests three times in a row.
- **Pending:** —

## 2026-11-21 — P25: audits before 2.0 (agent part)
- **Phase / issue:** P25
- **What:** an independent security review (a sub-agent, read-only) found 7 issues and 2 notes; all fixed with tests
  except the shared origin (R-006, the owner's): hachure budget per drawing and a safe start (`js/scene.js`,
  `js/stroke.js`, `js/render.js`, `js/app.js`); elbow routing with a heap, a shared budget, a grid and a cache;
  libraries sharing pictures; linear-time text to diagram (`js/textdiagram.js`); at most 500 slides; control
  characters dropped (`plainText`); picture ids renamed on clash (`js/editor.js`); 100 MB file limit. A long fuzz
  campaign; axe-core in 12 states; a 10,000-element e2e test; `sw.js` v25.
- **Why:** S8, 2.0.0's exit criterion "no open security, accessibility or performance findings".
- **Rejected:** a lower per-shape hachure limit (would thin real drawings; the problem is the count); refusing files
  with many elbow arrows (a budget keeps them usable).
- **Files:** js/scene.js, js/stroke.js, js/render.js, js/app.js, js/editor.js, js/textdiagram.js, js/i18n.js, sw.js,
  tests/scene.test.mjs, tests/textdiagram.test.mjs, tests/e2e/editor.e2e.mjs, CHANGELOG.md, docs/*
- **Commits:** see the P25 commit on `development`.
- **Tested:** `npm test` 80 pass; `npm run test:e2e` 34 pass; fuzz 24 × 20,000 (before) and 6 × 5,000 (after);
  axe-core with no violations.
- **Pending:** the owner: a screen-reader check (with P19) and R-006 (own subdomain or accept).

## 2026-11-21 — P26: help inside the app
- **Phase / issue:** P26
- **What:** a Help dialog in `index.html` (guide and every shortcut, in tables), opened from the menu or with "?"
  (`js/app.js`), styles in `css/styles.css`, 48 strings in each of the four dictionaries (`js/i18n.js`); `sw.js` v24.
- **Why:** S8, 2.0.0's exit criterion "help inside the app in every language".
- **Rejected:** building the dialog in JavaScript (static markup is translated by the existing code and works with
  scripts slow to load); a separate help page (one more file to keep offline).
- **Files:** index.html, js/app.js, js/i18n.js, css/styles.css, sw.js, tests/e2e/editor.e2e.mjs, README.md,
  CHANGELOG.md, docs/*
- **Commits:** see the P26 commit on `development`.
- **Tested:** `npm test` 77 pass; `npm run test:e2e` 32 pass; a look in the browser (Spanish, dark).
- **Pending:** —

## 2026-11-21 — P27: the `.sketch` format frozen (agent part)
- **Phase / issue:** P27
- **What:** `docs/FORMAT.md` (format version 1 and its compatibility promise), `SUPPORT.md`, ADR 0007;
  `scripts/make-format-fixtures.mjs` makes `tests/fixtures/format/sketch-<version>.sketch` with each release's own
  engine (temporary git worktrees); `tests/format.test.mjs` opens them all.
- **Why:** S8, 2.0.0's exit criterion "files saved by every release since 1.0 open in 2.0".
- **Rejected:** fixtures written by hand (they would not be what each release saved); a format version 2 (no gain).
- **Files:** docs/FORMAT.md, SUPPORT.md, docs/decisions/0007-format-version-1-frozen.md, docs/decisions/README.md,
  scripts/make-format-fixtures.mjs, tests/format.test.mjs, tests/fixtures/format/*, README.md, CHANGELOG.md, docs/*
- **Commits:** see the P27 commit on `development`.
- **Tested:** `npm test` 77 pass; removing `rounded` from the reader fails four fixtures, as it should.
- **Pending:** the `v2.0.0` release (owner, end of S8); each release adds its fixture.

## 2026-11-21 — 1.5.0 released
- **Phase / issue:** S7 (P21, P22, P23)
- **What:** the owner ran `bsketch-release.sh 1.5.0`: tag `v1.5.0` on `215e4b7` (the commit the Desktop workflow
  built), release with the Windows, macOS and Linux builds and their signed provenance (`*.intoto.jsonl`); STATE.
- **Why:** S7 complete.
- **Rejected:** —
- **Files:** docs/STATE.md, docs/WORKLOG.md
- **Commits:** this one.
- **Tested:** the tag points at `215e4b7`; the release has the three builds and three `.intoto.jsonl` files.
- **Pending:** P19 (owner), then S8. The version commit missed PR #28 (merged before it was pushed), so it went in
  PR #29; next time, push the version commit before asking for the merge.

## 2026-11-21 — Version 1.5.0
- **Phase / issue:** S7 (P21, P22, P23)
- **What:** version 1.5.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.5.0] - 2026-11-21`; STATE.
- **Why:** S7 is complete; the owner asked to prepare the release.
- **Rejected:** waiting for P19 (it depends on the owner's devices; its fixes go in 1.5.x).
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** `npm test` passes.
- **Pending:** the owner merges PR #28 and releases.

## 2026-11-21 — P23: elbow connectors that go around shapes
- **Phase / issue:** P23
- **What:** elbow arrows and lines attached to shapes leave from the middle of the facing side and are routed around
  nearby shapes (`sideOf`, `orthogonalPath`, `routeElbows` in `js/scene.js`); `routePoints` uses the routed path;
  `js/render.js` routes before painting and in every export; `sw.js` cache v23.
- **Why:** S7 of the roadmap; with it, bsketch's connectors read like a diagramming tool's.
- **Rejected:** storing the path in the file (it would go stale when shapes move, and older versions would draw it
  wrong); caching per arrow (a shape in the way can move while the arrow stays the same).
- **Files:** js/scene.js, js/render.js, sw.js, tests/scene.test.mjs, tests/fuzz.test.mjs, tests/e2e/editor.e2e.mjs,
  README.md, CHANGELOG.md, docs/*
- **Commits:** see the P23 commit on `development`.
- **Tested:** `npm test` 69 pass; fuzz with seeds 1–3, 2,000 runs each; `npm run test:e2e` 31 pass; a screenshot.
- **Pending:** release 1.5.0 (owner).

## 2026-11-21 — P22: PDF with one frame per page
- **Phase / issue:** P22
- **What:** `js/pdf.js` (a PDF 1.4 writer: one JPEG per page, `DCTDecode`, pages sized to their slide with the long
  side 842 pt); `slideFrames`/`slideElements` in `js/scene.js`, shared with presentation mode; `toImageBlob` in
  `js/render.js` (JPEG, `hideFrames`); a PDF button in the ☰ menu; strings in the five languages; service worker v22.
- **Why:** S7's second phase.
- **Rejected:** vector pages (they need the fonts embedded and a path writer; images at 2× print sharply); a PDF
  library (a dependency, against the project's no-dependency rule).
- **Files:** js/pdf.js, js/scene.js, js/render.js, js/editor.js, js/app.js, js/i18n.js, index.html, sw.js, tests/,
  README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 68 pass; `npm run test:e2e` 30 pass; a PDF made in Chrome and rendered by macOS; the portable
  build.
- **Pending:** —

## 2026-11-21 — P21: speaker notes and a timer
- **Phase / issue:** P21
- **What:** `notes` on frames (validated, up to `MAX_NOTES`); a frame panel (name and notes, one undo step per edit);
  in presentation mode a notes box (N or a button, hidden by default) and a timer in the bar; strings in the five
  languages; fuzz checks for `notes`; service worker v21.
- **Why:** S7's first phase.
- **Rejected:** a presenter window on a second screen (out of scope for now); notes on any element (slides are frames).
- **Files:** js/scene.js, js/editor.js, js/i18n.js, css/sketch.css, sw.js, tests/, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 66 pass; fuzz seeds 1–2 at 2000 runs; `npm run test:e2e` 29 pass; the portable build;
  screenshots.
- **Pending:** —

## 2026-11-21 — 1.4.0 released
- **Phase / issue:** S6
- **What:** the owner released v1.4.0 (tag on `f9b95d6`, the built commit) with the three executables and their
  Sigstore provenance; Snowlog's PR #9 merged. STATE updated.
- **Why:** S6's agent phases done.
- **Rejected:** —
- **Files:** docs/STATE.md
- **Commits:** this one.
- **Tested:** `gh attestation verify` passes on the release's own Windows executable.
- **Pending:** P19.

## 2026-11-21 — Version 1.4.0
- **Phase / issue:** S6 (P17, P18, P20; P19 continues after the release)
- **What:** version 1.4.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.4.0] - 2026-11-21`, with a line on Snowlog; STATE.
- **Why:** the owner chose to release what S6 has now and leave P19's findings for 1.4.x.
- **Rejected:** waiting for P19 (it depends on the owner's devices and time).
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** `npm test` passes.
- **Pending:** the owner merges PR #27 and releases.

## 2026-11-21 — P20: Catalan, French and Portuguese
- **Phase / issue:** P20
- **What:** `CA`, `FR` and `PT` dictionaries (194 strings each, every placeholder kept) in `js/i18n.js`; `LANGS` and
  the prefs' `LANG_CHOICES`; the menu's Language radios (Català, Français, Português); the templates in each
  language; icon buttons' accessible names translated (the translated title without its shortcut); service worker
  v20; THREAT_MODEL's pref values.
- **Why:** S6's last agent phase.
- **Rejected:** Brazilian Portuguese as its own choice (one Portuguese for now; Portugal's, closest to the owner).
- **Files:** js/i18n.js, js/prefs.js, js/templates.js, js/editor.js, index.html, sw.js, tests/, README.md,
  CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 65 pass; `npm run test:e2e` 28 pass (one walkthrough per language); the portable build.
- **Pending:** —

## 2026-11-20 — P18: library and templates in Snowlog
- **Phase / issue:** P18
- **What:** the phase file, ROADMAP and STATE; the work is serbenda/snowlog#9 (the library encrypted in the vault,
  templates in the command palette).
- **Why:** S6's second phase.
- **Rejected:** see Snowlog's worklog.
- **Files:** docs/phases/P18-snowlog-library-templates.md, docs/phases/README.md, docs/ROADMAP.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** see Snowlog's PR.
- **Pending:** —

## 2026-11-20 — P17: Snowlog on the 1.3 engine
- **Phase / issue:** P17
- **What:** the phase file, ROADMAP (S6 in progress) and STATE; the work itself is serbenda/snowlog#9 (engine from
  `v1.3.0`, Chrome start, and a fix to Snowlog's sync: versions are date + a random `rev`).
- **Why:** S6's first phase.
- **Rejected:** copying from `development`'s tip (the copy should name the released commit).
- **Files:** docs/phases/P17-snowlog-engine-1-3.md, docs/phases/README.md, docs/ROADMAP.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** see Snowlog's PR.
- **Pending:** —

## 2026-11-20 — The road to 2.0 (final)
- **Phase / issue:** —
- **What:** ROADMAP: S4 and S5 in the stage table; new stages S6 (1.4: Snowlog, the owner's devices, languages), S7
  (1.5: speaker notes, PDF, smart connectors) and S8 (2.0: signed apps, audits, help in the app, format freeze), with
  phases P17–P27, who does each, and a checkable exit criterion for 2.0. STATE points to it.
- **Why:** the owner asked for a roadmap "hasta que quede final".
- **Rejected:** real-time collaboration and cloud AI (they would break bsketch's promise that nothing leaves the
  computer); more stages after 2.0 (after it, only fixes and small improvements).
- **Files:** docs/ROADMAP.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** —
- **Pending:** the owner reviews the plan.

## 2026-11-20 — Version 1.3.0
- **Phase / issue:** S5 (P14–P16)
- **What:** version 1.3.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.3.0] - 2026-11-20`; STATE.
- **Why:** S5 is complete.
- **Rejected:** —
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** `npm test` passes.
- **Pending:** the owner merges PR #25 and releases.

## 2026-11-20 — P16: curve an arrow by hand
- **Phase / issue:** P16
- **What:** `bend` on curved arrows and lines (validated, ±2, the default 0.25 not stored), `bendThrough` and
  `midPoint` in `js/scene.js`; a middle handle on selected two-point lines (not elbows) that bends them through the
  pointer, straight again near the line; another route drops the bend; fuzz checks for `bend`; the Spanish counts no
  longer say "1 flechas"; service worker v19.
- **Why:** S5's last phase.
- **Rejected:** adding a third point to the line (it would turn every bent line into a polyline and lose the smooth
  curve and its route).
- **Files:** js/scene.js, js/editor.js, js/i18n.js, sw.js, tests/, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 64 pass; `npm run test:e2e` 25 pass; a screenshot.
- **Pending:** —

## 2026-11-20 — P15: presentation mode with a laser pointer
- **Phase / issue:** P15
- **What:** `startPresenting`/`stopPresenting` in the editor: slides are the top-level frames in reading order (or
  the whole drawing), each fitted to the screen and painted with `hideFrames` (contents clipped, no border or title);
  keys and a small bar move through them; full screen when allowed, leaving it ends the talk; the laser keeps a
  fading trail of pointer positions and repaints only while it lasts; editing, wheel and double click are off while
  presenting; Spanish strings; service worker v18.
- **Why:** S5's second phase: frames that work as slides (after P14's clipping).
- **Rejected:** a separate presentation page or window (the editor already paints and clips frames); a laser tool in
  the toolbar (it would not fit on a phone, and it is only useful while presenting).
- **Files:** js/editor.js, js/render.js, js/i18n.js, css/sketch.css, sw.js, tests/e2e/editor.e2e.mjs, README.md,
  CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 63 pass; `npm run test:e2e` 24 pass, twice; the portable build; a screenshot of a slide.
- **Pending:** —

## 2026-11-20 — P14: frames clip what lies on them
- **Phase / issue:** P14
- **What:** `frameOwners` (each element belongs to the smallest frame its centre is on; cached per list) and
  `inFrame` by centre; the canvas clips each member to its frame; both SVG exports wrap members in a group with a
  `clipPath` per frame; `.excalidraw` `frameId` from the same rule; S5 in the ROADMAP; service worker v17. STATE no
  longer lists the OpenSSF badge (it needs an open-source license).
- **Why:** S5's first phase: frames that read like slides, before presenting them (P15).
- **Rejected:** storing a `frameId` on each element (it would have to be kept right on every change; the centre rule
  needs nothing stored); a switch to turn clipping off (out of scope for now).
- **Files:** js/scene.js, js/render.js, sw.js, tests/, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 63 pass; `npm run test:e2e` 23 pass, one reading the canvas' pixels; the portable build.
- **Pending:** —

## 2026-11-20 — 1.2.0 released
- **Phase / issue:** S4
- **What:** the owner released v1.2.0 with `bsketch-release.sh 1.2.0`: tag on `main` (ce451b0), the three
  executables and their Sigstore provenance attached. STATE updated.
- **Why:** S4 (P09–P13) on `main`.
- **Rejected:** —
- **Files:** docs/STATE.md
- **Commits:** this one.
- **Tested:** `gh attestation verify bsketch-windows.exe --bundle bsketch-windows.exe.intoto.jsonl` passes on the
  release's own files.
- **Pending:** —

## 2026-11-20 — The e2e tests start Chrome reliably on CI
- **Phase / issue:** — (CI on PR #24, and #21 before)
- **What:** `tests/e2e/cdp.mjs` starts Chrome with `--disable-dev-shm-usage`, waits up to 45 s, tries three times,
  and kills Chrome and removes its profile when a try fails.
- **Why:** on GitHub's runners Chrome sometimes didn't print its DevTools address within 20 s; every walkthrough
  then failed, and the Chrome left running kept the job alive until it was cancelled at 20 minutes.
- **Rejected:** only re-running the failed jobs (it came back twice in a row).
- **Files:** tests/e2e/cdp.mjs
- **Commits:** this one.
- **Tested:** `npm run test:e2e` 22 pass; with a "Chrome" that exits at once, `launch` tries three times and rejects
  without hanging.
- **Pending:** Snowlog's copy of the same driver could get the same change.

## 2026-11-20 — Version 1.2.0
- **Phase / issue:** S4 (P09–P13)
- **What:** version 1.2.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.2.0] - 2026-11-20`, with Fixed and Security sections; STATE. The owner's release script is now
  one for any version (`bsketch-release.sh <version>`, outside the repo).
- **Why:** S4 is complete.
- **Rejected:** —
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** `npm test` passes; the release script parses (`bash -n`) and refuses a version already released.
- **Pending:** the owner merges and releases.

## 2026-11-20 — The lock-and-search walkthrough waits for the diagram
- **Phase / issue:** P13
- **What:** the e2e walkthrough waits until the text-to-diagram dialog's text box empties (the diagram goes in on
  the dialog's close event, a moment after it closes) before searching.
- **Why:** it searched an empty drawing when the whole suite ran (it passed on its own); pushed by mistake with the
  P13 commit, because the check before the push didn't stop on a failed test.
- **Rejected:** inserting before closing the dialog (the close event is where Cancel and Escape are told apart).
- **Files:** tests/e2e/editor.e2e.mjs
- **Commits:** this one.
- **Tested:** `npm run test:e2e` 22 pass, twice in a row.
- **Pending:** —

## 2026-11-20 — P13: lock, search and more styles
- **Phase / issue:** P13
- **What:** `locked`, `dotted`, `rounded` and `fillStyle: 'cross-hatch'` in the model (validated, to and from
  Excalidraw); round outlines and mirrored hachure in `drawOps`; dotted dashes on canvas and SVG; the panel's line
  style (solid, dashed, dotted), fill (hachure, cross-hatch, solid) and corners; Lock and Unlock all; the search box
  (Ctrl+F, accent- and case-insensitive, reading order); Spanish strings; fuzz checks for the new fields; service
  worker v16.
- **Why:** the 1.2.0 extras the owner chose.
- **Rejected:** locking with a separate "locked layer" (a field per element is simpler and travels to Excalidraw);
  search with regular expressions (plain text is what people type).
- **Files:** js/scene.js, js/render.js, js/editor.js, js/i18n.js, css/sketch.css, sw.js, tests/, README.md,
  CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 62 pass; fuzz seeds 1–2 at 2000 runs; `npm run test:e2e` 22 pass; a screenshot in Spanish.
- **Pending:** —

## 2026-11-20 — The canvas locks as soon as a drawing switch starts
- **Phase / issue:** P11 (CI on PR #23)
- **What:** New, Open, choosing a drawing, a template and Delete lock the canvas before they start (it unlocked only
  once the next drawing was loading), and unlock it again if they fail. Also: export to `.excalidraw` (P12) in the
  ☰ menu, with `toExcalidraw` and a round-trip test.
- **Why:** CI failed "several drawings…": after Delete the index was saved before the canvas locked, so what was done
  in that gap (a quick user, or the test) went to the drawing being replaced.
- **Rejected:** only making the test wait longer (the gap was real).
- **Files:** js/app.js, js/scene.js, index.html, js/i18n.js, sw.js, tests/
- **Commits:** this one and 56cdba1.
- **Tested:** `npm test` 61 pass; `npm run test:e2e` 21 pass; the failing walkthrough three more times.
- **Pending:** —

## 2026-11-20 — P11: animated flow arrows
- **Phase / issue:** P11
- **What:** `animated: true` on arrows and lines (validated, stored only when on); their line's draw op is marked
  `flow` and painted dashed with a moving offset; both SVG exports add an `<animate>` on `stroke-dashoffset`; a Flow
  choice in the style panel; a repaint timer (~30 fps) only while something animated is visible, none with
  `prefers-reduced-motion`; Spanish strings; service worker v14.
- **Why:** S4's third phase (an idea from Excaliflow): data-flow and architecture diagrams that read at a glance.
- **Rejected:** moving dots or particles (more drawing per frame, and no simple SVG equivalent); CSS animations in
  the SVG (a `<style>` element; SMIL `<animate>` needs none).
- **Files:** js/scene.js, js/render.js, js/editor.js, js/i18n.js, sw.js, tests/scene.test.mjs,
  tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 60 pass; `npm run test:e2e` 20 pass; screenshots.
- **Pending:** —

## 2026-11-20 — CI on PR #22: the HTML check and two CodeQL findings
- **Phase / issue:** P09
- **What:** the text-to-diagram dialog writes `A -&gt; B` (htmlhint refused a raw `>`); picture files read from a
  file are built from pairs and refuse `__proto__`, `constructor` and `prototype` as names (CodeQL "remote property
  injection"); Mermaid edges are detected by plain text search, not a regular expression (CodeQL took `-->` for an
  HTML comment filter, a false positive).
- **Why:** the PR's Tests and CodeQL checks failed.
- **Rejected:** dismissing the CodeQL alerts (the first one is worth closing, and the second is cheaper to avoid).
- **Files:** index.html, js/scene.js, js/textdiagram.js, tests/scene.test.mjs
- **Commits:** this one.
- **Tested:** `npm test` 59 pass (a new regression check for prototype names); fuzz with seeds 1–3 at 2000 runs;
  `npm run test:e2e` 19 pass; no raw `>` left in the page's text.
- **Pending:** —

## 2026-11-20 — P10: chain the next shape, templates
- **Phase / issue:** P10
- **What:** Ctrl/Cmd+arrow keys with one shape selected add the same shape on that side (sliding past taken places),
  joined by an arrow, with its text open (`chainNext` in `js/editor.js`); `js/templates.js` with five templates in
  English and Spanish, drawn by text to diagram as new drawings from the ☰ menu; `insertText` can leave the result
  unselected; service worker v13.
- **Why:** S4's second phase: drawing flowcharts at the speed of typing (an idea from Excaliflow).
- **Rejected:** Tab to chain (Excaliflow's key): Tab goes through the elements, which keyboard and screen-reader users
  need; templates as stored scenes (text is smaller, editable and translatable).
- **Files:** js/editor.js, js/templates.js, js/app.js, js/i18n.js, index.html, css/styles.css, sw.js,
  tests/textdiagram.test.mjs, tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 59 pass; `npm run test:e2e` 19 pass; screenshots in Spanish.
- **Pending:** —

## 2026-11-20 — P09: text to diagram, offline and without AI
- **Phase / issue:** P09
- **What:** `js/textdiagram.js` reads an indented list, a Mermaid flowchart subset or `A -> B` lines and lays the
  graph out in layers (cycles broken, barycentre ordering, parents centred, four directions); the editor's
  `insertText`, paste of text (a diagram, or a text) and of bsketch clipboard JSON (copy now writes it); the menu's
  "Text to diagram…" dialog with examples, direction and a live count; Spanish strings; service worker v12.
- **Why:** S4's first phase: what other whiteboards do with a cloud AI, done in the browser.
- **Rejected:** a Mermaid library (a dependency, and it renders its own SVG, not editable hand-drawn elements);
  elbow arrows for lists (they zig-zag between siblings); reordering lists (their written order never crosses).
- **Files:** js/textdiagram.js, js/editor.js, js/app.js, js/i18n.js, index.html, css/styles.css, sw.js,
  tests/textdiagram.test.mjs, tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 58 pass; `npm run test:e2e` 18 pass; screenshots of the dialog and the diagrams.
- **Pending:** —

## 2026-11-20 — 1.1.0 released
- **Phase / issue:** —
- **What:** the owner released v1.1.0 with the release script: tag on `main` (70225f1), the three executables and
  their Sigstore provenance (`*.intoto.jsonl`) attached; the v1.0.0 tag removed. STATE updated.
- **Why:** P08 and the new license on `main`.
- **Rejected:** —
- **Files:** docs/STATE.md
- **Commits:** this one.
- **Tested:** `gh attestation verify bsketch-windows.exe --bundle bsketch-windows.exe.intoto.jsonl` passes on the
  release's own files.
- **Pending:** —

## 2026-11-20 — The 1.0.0 release withdrawn
- **Phase / issue:** — ([ADR 0006](decisions/0006-proprietary-license.md))
- **What:** the v1.0.0 GitHub release is deleted (its tag goes with the owner's script); LICENSE, README, CHANGELOG
  and ADR 0006 no longer refer to the earlier open-source license; the 1.1.0 release script no longer touches v1.0.0.
- **Why:** the owner: "quita la release y modifica, no quiero que sea MIT".
- **Rejected:** rewriting the repository's history to remove the old LICENSE (it would break every clone, the
  merged PRs and the provenance of the builds, and `main` is protected against it).
- **Files:** LICENSE, README.md, CHANGELOG.md, docs/decisions/0006-proprietary-license.md
- **Commits:** this one.
- **Tested:** `gh release list` shows no release; the release script still parses (`bash -n`).
- **Pending:** the owner removes the v1.0.0 tag; then releases 1.1.0.

## 2026-11-20 — The license: all rights reserved, no use by AI
- **Phase / issue:** — ([ADR 0006](decisions/0006-proprietary-license.md))
- **What:** `LICENSE` becomes proprietary from 1.1.0 (viewing and personal evaluation only; anything else needs
  written permission; a text-and-data-mining reservation and no use by AI or automated tools). The notice and a
  marker (`bsketch-7f3a9c2e`) at the top of every JS and CSS file; `noai` meta in the page; the copyright in the menu
  (translated) and in the desktop app; `license-file` in Cargo.toml and `UNLICENSED` in package.json; README badge,
  Contributing and License sections. ROADMAP: S4 with P09–P12 for 1.2.0.
- **Why:** the owner: "no se puede usar, es personal… que me proteja la propiedad intelectual" and "no puede
  reutilizarse por ninguna IA, bot".
- **Rejected:** a `robots.txt` in this repository (crawlers only read the one at the domain's root, which belongs to
  the `bendi.dev` site); obfuscating the code (it would not stop a determined copier and would break the readable
  portable file and the reviews).
- **Files:** LICENSE, README.md, index.html, js/*.js, css/*.css, sw.js, js/i18n.js, package.json,
  desktop/package.json, desktop/src-tauri/Cargo.toml, desktop/src-tauri/tauri.conf.json, CHANGELOG.md, docs/
- **Commits:** this one.
- **Tested:** `npm test` 53 pass; `npm run test:e2e` 17 pass; the portable build carries the notice in every module.
- **Pending:** the owner decides on a private repository and on the domain-wide `robots.txt`; a lawyer's review is
  advisable.

## 2026-11-20 — Nothing drawn is lost while another drawing loads
- **Phase / issue:** P08
- **What:** while the site loads the next drawing (after New, Open, choosing one or deleting the open one) the canvas
  is inert; the e2e walkthrough waits for it.
- **Why:** CI's e2e failed on PR #20: a shape drawn right after deleting a drawing was replaced when the next one
  finished loading (loading is async since IndexedDB).
- **Rejected:** only making the test wait (a quick user could hit the same race).
- **Files:** js/app.js, tests/e2e/editor.e2e.mjs, CHANGELOG.md
- **Commits:** this one.
- **Tested:** `npm run test:e2e` 17 pass; the failing walkthrough three more times.
- **Pending:** —

## 2026-11-20 — Version 1.1.0, released with signed provenance
- **Phase / issue:** P08
- **What:** version 1.1.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.1.0] - 2026-11-20`. The owner's release script attaches each executable's Sigstore provenance
  bundle (`<file>.intoto.jsonl`, from `gh attestation download`, verified first) to the release, and to v1.0.0's.
- **Why:** P08 is on `main`; OpenSSF Scorecard's Signed-Releases check looks for provenance files on releases (0/10
  so far, although the executables were already attested).
- **Rejected:** signing with a key of our own (keys to keep safe; GitHub's attestations need none).
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** `npm test` passes; `gh attestation verify` and `download` tried on v1.0.0's Windows executable.
- **Pending:** the owner merges the PR and runs the release script.

## 2026-11-20 — The Tauri CLI's lockfile, made by the Lockfile workflow
- **Phase / issue:** P08
- **What:** `desktop/package-lock.json` from the Lockfile workflow's run 44705853015 (artifact `desktop-lockfile`):
  `@tauri-apps/cli` 2.12.4 and its platform packages, every one from registry.npmjs.org with its sha512.
- **Why:** the Desktop workflow now installs the CLI with `npm ci`, so each build uses exactly these versions,
  checked against their hashes; Dependabot watches them.
- **Rejected:** writing the lockfile by hand from CDN data (npm's registry is not reachable from this machine).
- **Files:** desktop/package-lock.json
- **Commits:** 90b32f4
- **Tested:** the Desktop workflow on 90b32f4 built and smoke-tested Windows, macOS and Linux with it.
- **Pending:** —

## 2026-11-20 — P08: review, fuzzing, IndexedDB, pictures, frames and a library
- **Phase / issue:** P08
- **What:** a security review of P07 (four data-loss findings: two fixed by the new store, two fixed here); fuzz
  tests (three real bugs found and fixed: crashes on objects with a non-callable toString, attached arrows beyond
  ±MAX_COORD, a list over 500 after another tab's change); drawings in IndexedDB with migration and recovery;
  pictures, frames and a library; the Tauri CLI as a pinned dev dependency (`desktop/package.json`); Lockfile and
  Scorecard workflows prepared for the owner; P02 closed.
- **Why:** the owner asked for "1,2,3,4,5,6, y funciona que se parezca a exalidraw".
- **Rejected:** storing a picture inside each element (copies would repeat it; kept once per scene in `files`);
  SVG pictures (they can carry script); clipping to frames on screen (more cost than value for now); generating the
  lockfile by hand from a CDN (the registry is unreachable here; a workflow makes it with npm's own integrity).
- **Files:** js/store.js, js/drawings.js, js/scene.js, js/render.js, js/editor.js, js/app.js, js/i18n.js,
  css/sketch.css, sw.js, desktop/package.json, tests/, README.md, CHANGELOG.md, docs/
- **Commits:** a8b5d95, 1daf8ee, bf53fa4, 57a8266 and the docs commit.
- **Tested:** `npm test` 53 pass; fuzz with seeds 1–6 at 3000 runs; `npm run test:e2e` 17 pass; screenshots on
  desktop, in Spanish and on a phone-sized screen.
- **Pending:** the owner's commit of `.github/` changes, then the lockfile; the owner's device checks.

## 2026-11-19 — Version 1.0.0 and the agent's checks for P02
- **Phase / issue:** P02
- **What:** version 1.0.0 in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`; the CHANGELOG's
  changes become `[1.0.0] - 2026-11-19`; the agent's checks on the published site added to P02. `Tests` and
  `Hook (macOS bash 3.2)` are now required on `main`; the repository's social preview is the banner (1280×640).
- **Why:** the owner asked to prepare the release and run what can be run from here.
- **Rejected:** tagging from the agent (tags are the owner's: the ruleset and the guardrails block it).
- **Files:** package.json, desktop/src-tauri/tauri.conf.json, desktop/src-tauri/Cargo.toml,
  desktop/src-tauri/Cargo.lock, CHANGELOG.md, docs/phases/P02-owner-tests-and-release.md, docs/STATE.md
- **Commits:** this one.
- **Tested:** live smoke script on bendi.dev (desktop and phone emulation) all green; `npm test` 32 pass.
- **Pending:** the owner's devices (Safari, Firefox, a real phone, the desktop apps), then the tag and release.

## 2026-11-19 — P07: several drawings, routes, export the selection, grid on resize, Spanish
- **Phase / issue:** P07
- **What:** several drawings in the browser (`js/drawings.js`, a list in the ☰ menu); elbow and curved arrows and
  lines (`route`, `routePoints`); export only the selection; the grid on resizes, dragged ends and rotation; the
  interface in English or Spanish (`js/i18n.js`, the `lang` pref).
- **Why:** the owner asked for "uso diario, calidad y detalles" after the 10/10 review.
- **Rejected:** a drawings index that keeps the open drawing under its own key (it would break drawings saved by
  older versions and Snowlog's expectations); translating with a library (no dependencies).
- **Files:** js/drawings.js, js/i18n.js, js/scene.js, js/editor.js, js/app.js, js/prefs.js, index.html,
  css/styles.css, sw.js, tests/, README.md, CHANGELOG.md, docs/
- **Commits:** 17946da, acf8ff9 and the docs commit.
- **Tested:** `npm test` 32 pass; `npm run test:e2e` 16 pass.
- **Pending:** Snowlog's update script still copies the old file names; a Tauri lockfile (npm unreachable here).

## 2026-11-19 — project-template 1.0.1: git and gh only on the project's repository
- **Phase / issue:** — (security audit follow-up)
- **What:** synced project-template 1.0.1 (`scripts/sync-from-template.sh --apply`): the new `guard.sh` (git and gh
  only on the project's repository, submodules, `clone`/`ls-remote` from folders, nested repositories in `git add`,
  grouped risky options, changed hooks in linked worktrees), its tests and the sync script; and, by hand, the
  `env` block of `.claude/settings.json` that gives every git `safe.bareRepository=explicit` and
  `core.fsmonitor=false`.
- **Why:** the High finding of this project's security audit (2026-11-18): git, outside the sandbox, could be
  pointed at a planted repository whose config runs programs. Fixed in the template (PRs #21–#23, release v1.0.1)
  and synced here.
- **Rejected:** copying the template's settings.json whole (this project's permissions are its own); merging the
  other "review" files (ci.yml, dependabot.yml, DoD, SETUP differ because this project adapted them).
- **Files:** .claude/hooks/guard.sh, .claude/settings.json, scripts/test-guard.sh, scripts/test-scripts.sh,
  scripts/sync-from-template.sh, .claude/TEMPLATE_VERSION
- **Commits:** the owner's.
- **Tested:** scripts/test-guard.sh passes here after the sync; scripts/test-scripts.sh is the template's own and is
  skipped in a project (as CI does: it tests setup-repo on a copy of the template).
- **Pending:** —

## 2026-11-19 — Build provenance for the desktop executables
- **Phase / issue:** P02
- **What:** the Desktop workflow signs a provenance attestation for each executable it builds
  (`actions/attest-build-provenance` v4.2.2, pinned by SHA); only the build job gets `id-token: write` and
  `attestations: write`. A download can be checked with `gh attestation verify <file> -R serbenda/bsketch`.
- **Why:** the repo posture review: the executables were uploaded with nothing tying them to this repository's CI.
- **Rejected:** signing the executables with a code-signing certificate (costs money; R-001, the owner's call).
- **Files:** .github/workflows/desktop.yml
- **Commits:** 8985f4d (owner).
- **Tested:** the patch applied to a copy first; the Desktop run on `development` after the push.
- **Pending:** —

## 2026-11-19 — Hardening: test driver literals, desktop CSP checked, provenance prepared
- **Phase / issue:** P02
- **What:** the e2e driver (`tests/e2e/cdp.mjs`) builds code with `lit()`, which escapes `<`, `>`, `/` and the
  U+2028/U+2029 separators on top of JSON (for CodeQL's four `js/bad-code-sanitization` alerts). The portable
  walkthrough now checks the file's CSP (`default-src 'none'`, `connect-src 'none'`, script by hash, Trusted Types,
  `base-uri`/`form-action 'none'`) and that a request is refused; that CSP is the desktop app's only one. A script
  for the owner adds build provenance attestations to the desktop executables (`.github/`).
- **Why:** findings of the repo posture review and the security audit, toward a 10/10.
- **Rejected:** a CSP in `tauri.conf.json` as well (Tauri would rewrite the HTML and add its own policy; the
  page's meta CSP already applies in the webviews and is now tested). Pinning `@tauri-apps/cli`'s tree with a
  `package-lock.json` was tried and left for later: npm's registry is unreachable from this session (a TLS
  interception on the network), also from Docker, and turning TLS checks off is not an option.
- **Files:** tests/e2e/cdp.mjs, tests/e2e/editor.e2e.mjs, docs/THREAT_MODEL.md
- **Commits:** this one; the owner's with the attestation step.
- **Tested:** `lit()` round-trips quotes, backslashes, `</script>` and the separators with none of `<` or `>` left;
  `npm test` 29 pass; `npm run test:e2e` 14 pass, with the new CSP checks; the attestation patch applied to a copy
  of `desktop.yml`.
- **Pending:** the lockfile for `@tauri-apps/cli` (generate it where npm is reachable, then `npm ci` in
  `desktop.yml` and an `npm` entry in Dependabot).

## 2026-11-19 — CI: editorconfig-checker pinned by URL and SHA-256
- **Phase / issue:** P02
- **What:** the "Formatting (.editorconfig)" step downloads editorconfig-checker v4.0.2 by its release URL, checks
  its SHA-256 and runs the archive's binary, instead of `npx editorconfig-checker@6.2.0` (owner's commits on
  `.github/`).
- **Why:** the npm wrapper asked GitHub's API, without a token, for the *latest* release: unpinned, and it hit the
  rate limit now and then, failing "Tests" for no reason in the code.
- **Rejected:** giving the wrapper a token (still unpinned); the first version looked for a binary named
  `ec-linux-amd64`, which the v4 archive doesn't have, so it now takes the archive's one non-documentation file.
- **Files:** .github/workflows/ci.yml
- **Commits:** 74ad71b, and the owner's fix to find the binary.
- **Tested:** PR #13's "Tests" job passes with the pinned binary.
- **Pending:** —

## 2026-11-19 — Security audit: fixes in the engine, the rest for the owner
- **Phase / issue:** P02
- **What:** a full security audit (the repo's `security-audit` skill; artifacts outside the repo). Fixed here:
  coordinates and points capped at ±1e6 in `cleanElement` (`MAX_COORD`); `hachurePath` widens its gap so one shape
  never draws more than 2,000 lines; `wrap()` finds where to split a long word by halving; `toSvgString` forces every
  number it writes to a number.
- **Why:** confirmed findings: a 144-byte file (`w=h=1e9`, hachure fill) hung the tab and, being saved before the
  first paint, froze it on every reload (Medium); a ~10 kB word inside a shape took millions of measures (Low).
  Needs-validation: numeric fields interpolated raw into SVG when an embedder passes an unvalidated scene.
- **Rejected:** dropping the hachure for big shapes (would change how drawings look); validating every scene in
  `setScene`/`mergeScenes` (the SVG fix covers the sink; the embedder's side is Snowlog's).
- **Not fixed here (owner's files):** the guard hook lets an unsandboxed `git` run a foreign repo's config
  (`core.fsmonitor`, `diff.external`) — High, in `.claude/hooks/guard.sh`; `sync-from-template.sh --apply` runs
  `.git/config` filter drivers on the host (Medium) and writes through a predictable temp name (Low); gh api
  denylist gaps in the guard (to validate). These come from project-template and belong there too.
- **Files:** js/scene.js, js/stroke.js, js/render.js, tests/scene.test.mjs, docs/THREAT_MODEL.md, CHANGELOG.md
- **Commits:** this one.
- **Tested:** `npm test` 29 pass (three "security: …" tests); against the old engine the same inputs kept
  `w=1e9`, made 353,554 hachure commands for a 1e6 box, 561,377 measures for a 3,000-letter word and a `<script>` in
  the SVG. `npm run test:e2e` 14 pass.
- **Pending:** the owner's items above.

## 2026-11-18 — Toward 10/10: accent colour, measures, audits, P02 prepared
- **Phase / issue:** P02
- **What:** the accent colour comes from the logo (blue, AAA contrast in both themes; dark icon on the dark
  theme's active tool; `theme_color` night blue); the zoom button is at least 32 px tall. P02's phase file with the
  owner's device checklist and the release steps. A repo posture review (read-only) and a full security audit.
- **Why:** the owner asked to prepare everything for a 10/10.
- **Rejected:** the logo's orange as the accent (too little contrast on white for outlines and text).
- **Measures:** Lighthouse could not be downloaded here (npm is unreachable from this session), so the same
  things were measured in Chrome over DevTools: on a phone with slow 4G and a 4x slower CPU, first paint and LCP
  0.58 s, CLS 0, 183 kB in 12 requests; every control has a name, images have alt text, `lang` and viewport set,
  no tap target under 24 px after the fix.
- **Repo posture (owner's settings):** `main` unprotected; secret scanning, push protection, Dependabot alerts and
  private vulnerability reporting off; Pages builds the legacy way from the whole `main` (the portable file is a
  404 and `CLAUDE.md` is served); actions not restricted. Listed in STATE → Next.
- **Files:** css/styles.css, css/sketch.css, js/editor.js, manifest.webmanifest, sw.js, CHANGELOG.md,
  docs/phases/P02-owner-tests-and-release.md, docs/ROADMAP.md, docs/phases/README.md, docs/STATE.md
- **Commits:** this one, on `feat/v1-prep`.
- **Tested:** `npm test` 26 pass; `npm run test:e2e` 14 pass; contrast computed; light and dark checked by eye.
- **Pending:** the security audit's findings; the owner's GitHub settings and device checklist; `v1.0.0`.

## 2026-11-18 — P06: text fonts
- **Phase / issue:** P06
- **What:** a Font choice (Hand, Normal, Code) in the style panel; `font` on text elements, validated, measured,
  painted and exported with it; imported from Excalidraw's `fontFamily`.
- **Why:** the owner asked to change the text font, with only a few fonts.
- **Rejected:** downloading more font files (heavier site and portable file); a free font picker.
- **Files:** js/scene.js, js/render.js, js/editor.js, tests/scene.test.mjs, tests/e2e/editor.e2e.mjs, README.md,
  CHANGELOG.md, docs/ROADMAP.md, docs/phases/
- **Commits:** acd721e (PR #11).
- **Tested:** `npm test` 26 pass; `npm run test:e2e` 14 pass; by eye in a clean browser.
- **Pending:** —

## 2026-11-18 — The name: bsketch, with an SB logo
- **Phase / issue:** — ([ADR 0005](decisions/0005-rename-to-bsketch.md))
- **What:** the name the user sees becomes bsketch: page title and header, PWA manifest, portable file
  (`bsketch-portable.html`), Tauri product name and window title, the Rust package (so the executable is
  `bsketch`), README and SETUP links to `serbenda/bsketch`. A hand-drawn SB logo on night blue with the orange dot
  (`icon.svg`, `desktop/icon.png`); the README banner and both screenshots rendered again (the screenshots also
  show the ☰ menu now). The service worker cache moves to `sketch-v7`.
- **Why:** the owner wanted something of their own in the name ("the b of bendi"), the repository and URL renamed
  too, and an SB logo.
- **Rejected:** renaming the `.sketch` format, the storage keys or the `sk-` prefix (would lose drawings and break
  Snowlog); a single "b" logo (the owner asked for SB).
- **Files:** index.html, manifest.webmanifest, icon.svg, desktop/icon.png, desktop/src-tauri/{tauri.conf.json,
  Cargo.toml, Cargo.lock, src/main.rs}, scripts/build-portable.mjs, sw.js, tests/e2e/editor.e2e.mjs, README.md,
  CHANGELOG.md, docs/images/*, docs/SETUP.md, docs/VISION.md, docs/STATE.md, docs/decisions/
- **Commits:** this one; the owner's with `.github/` (workflow file names, issue template link).
- **Tested:** `npm test` 25 pass; `npm run test:e2e` 13 pass (the portable walkthrough with the new file name);
  portable build; `Cargo.lock` changed only in the root package (`cargo update --workspace`). The banner, logo and
  screenshots checked by eye.
- **Pending:** the owner renames the repository on GitHub and updates the local remote; Snowlog's update script.

## 2026-11-18 — P05: ask before opening, file shortcuts, copy as PNG, arrowheads
- **Phase / issue:** P05
- **What:** opening over a drawing asks first; Ctrl+S/Ctrl+O; Copy as PNG (menu, Alt+Shift+C); arrowheads (End,
  Start, Both, None) stored as `heads`, validated, imported from Excalidraw. The style panel's nested labels got
  their gap back (`.sk-panel > .sk-label:first-child`).
- **Why:** the owner approved the four most useful gaps found after P04.
- **Rejected:** Ctrl+Shift+C for copying (Chrome's inspector keeps it); storing `heads: 'end'` on every arrow
  (keeps files and diffs small); reading the clipboard back in the test (headless Chrome denies it; the write is
  recorded instead).
- **Files:** js/scene.js, js/editor.js, js/app.js, index.html, css/styles.css, css/sketch.css, sw.js,
  tests/scene.test.mjs, tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md, docs/ARCHITECTURE.md, docs/ROADMAP.md,
  docs/phases/
- **Commits:** this one.
- **Tested:** `npm test` 25 pass; `npm run test:e2e` 13 pass; by eye in the browser.
- **Pending:** copying images from the desktop app (WebKit) is untested.

## 2026-11-18 — P04: grid and snapping
- **Phase / issue:** P04
- **What:** a grid on the editor's canvas (G or the menu's "Show grid"), remembered in `sketch.prefs`; new shapes,
  line and arrow ends, texts and moved selections snap to it; arrow keys move one cell (Shift 1 px).
- **Why:** the owner asked for a grid among the options (2026-11-17) and approved this plan (2026-11-18).
- **Rejected:** snapping each element of a moved selection (would break groups); Alt to skip the snap (moves
  windows on Linux); snapping while resizing or rotating (left for later).
- **Files:** js/scene.js, js/prefs.js, js/editor.js, js/app.js, index.html, css/styles.css, tests/scene.test.mjs,
  tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md, docs/ARCHITECTURE.md, docs/THREAT_MODEL.md, docs/ROADMAP.md,
  docs/phases/
- **Commits:** this one.
- **Tested:** `npm test` 24 pass; `npm run test:e2e` 12 pass (a new grid walkthrough); by eye in light and dark.
- **Pending:** —

## 2026-11-18 — P03: the side menu with file actions and options
- **Phase / issue:** P03
- **What:** a ☰ button opens a side menu (modal `<dialog>`) with New, Open, Save, PNG, SVG, a Transparent background
  toggle, Portable, Appearance (System · Light · Dark) and six canvas colours. `js/prefs.js` keeps the appearance in
  `sketch.prefs`, validated. The editor has `setTheme` and `setBackground`; undo steps keep the background.
  `css/styles.css` and `css/sketch.css` apply the dark colours when forced, not only with the system's dark mode.
- **Why:** the owner's canvas was black (dark system) and there was nowhere in the app to change it; they asked
  for a side menu with the file actions, which approves P03's plan with that change.
- **Rejected:** a centred dialog with the file buttons still in the header (the plan's first idea; the owner asked
  for one side menu); a free colour picker (as planned); remembering the transparent toggle (as planned).
- **Files:** index.html, js/app.js, js/prefs.js, js/editor.js, js/scene.js, js/render.js, css/styles.css,
  css/sketch.css, sw.js, tests/scene.test.mjs, tests/e2e/editor.e2e.mjs, README.md, CHANGELOG.md,
  docs/ARCHITECTURE.md, docs/THREAT_MODEL.md, docs/ROADMAP.md, docs/phases/
- **Commits:** 281d585 (PR #8).
- **Tested:** `npm test` 23 pass; `npm run test:e2e` 11 pass (a new walkthrough through the menu on a dark system);
  the portable build; by eye in the browser, dark system with Light and System, desktop and phone width, no console
  errors.
- **Pending:** P04 (grid). The transparent PNG has no pixel test.

## 2026-11-18 — OSV-Scanner findings in the desktop lockfile
- **Phase / issue:** — · PR #7
- **What:** `desktop/src-tauri/osv-scanner.toml` (owner) ignores, until 2027-05-18 and each with its reason, the
  three advisories OSV-Scanner found once `Cargo.lock` was committed: RUSTSEC-2024-0429 (`glib` 0.18, Medium),
  RUSTSEC-2024-0370 (`proc-macro-error`, unmaintained) and RUSTSEC-2026-0543 (`chrono`, unmaintained).
- **Why:** all three come from Tauri 2, none from sketch. `glib` 0.18 is gtk-rs 0.18 used by Tauri and WebKitGTK
  on Linux; its fix (0.20) needs Tauri to change GTK bindings, and sketch never calls `glib::VariantStrIter`, the
  unsound code. `proc-macro-error` is a build-time macro of `glib-macros`. `chrono` is only an optional
  dependency of `serde_with` (via `tauri-utils`) that `cargo tree` shows is not built. Tauri 2.12.6 is the
  latest 2.x, so updating does not help.
- **Rejected:** going back to an untracked lockfile (hides the advisories instead of recording them); an ignore
  file at the root (OSV-Scanner only reads it next to the lockfile, checked with the pinned image).
- **Files:** desktop/src-tauri/osv-scanner.toml (owner), docs/WORKLOG.md
- **Commits:** this one; the owner's with the ignore file.
- **Tested:** the CI's pinned OSV-Scanner image run locally on a copy: with the file, 4 vulnerabilities filtered
  (one is the GHSA alias of the glib advisory), "No issues found", exit 0, no unused ignores.
- **Pending:** review the entries by 2027-05-18, or when Tauri moves past gtk-rs 0.18.

## 2026-11-17 — Fixes from a code review: export, editor, offline, desktop lockfile
- **Phase / issue:** — (review of `development` before the next PR)
- **What:** PNG export of big drawings is scaled down to fit the browser's canvas limits (16,384 px a side,
  ~16.7 Mpx) and says so if it still fails, instead of downloading a file with "null" in it. Aligning and
  distributing keep arrows attached. Enter/Space on toolbar and panel buttons press them. Undo: changes that
  changed nothing leave no step and keep redo; a colour drag is one step. A pinch started while drawing drops the
  shape just begun; a third finger is ignored. `syncBindings` reuses unchanged elements so per-object caches survive
  a drag. Texts are measured again once the font loads. The text box follows zoom and pan; double click respects the
  hand and eraser; right button ignored; Space released on focus loss; `destroy()` keeps the text being written.
  The service worker keeps only the site's own page under `index.html` (another page opened in the tab, like the
  portable file, used to replace it offline). `desktop/src-tauri/Cargo.lock` is committed (it was ignored) and the
  owner added `--locked` to the desktop build.
- **Why:** a review of the branch found these bugs; the PNG one was reproduced in Chrome (`toBlob` gives null from
  about 33,000 px wide or 8,000×8,000 drawing units at 2×), the SW one with a debug script.
- **Rejected:** a higher PNG limit (Chrome takes 268 Mpx, but iPhone Safari fails over ~16.7 Mpx); retrying at a
  smaller scale after a null (Safari may give a blank canvas, not null); installing Rust on the Mac for the lockfile
  (generated in a throwaway `rust:1-slim` container instead).
- **Files:** js/app.js, js/editor.js, js/render.js, js/scene.js, sw.js, tests/scene.test.mjs,
  tests/e2e/editor.e2e.mjs, .gitignore, desktop/src-tauri/Cargo.lock, CHANGELOG.md
- **Commits:** 9812bd9, 1421d25, 51e72b4, 3e211c0 (owner, `.github/`); this one.
- **Tested:** `npm test` 20 pass; `npm run test:e2e` 10 pass. Each new walkthrough was run against the old code and
  fails there (alignment, Enter on a button, undo, pinch, offline). The offline walkthrough now stops the test server
  too: Chrome's offline mode does not cut the service worker's own network, so before it never tested offline.
- **Pending:** try the pinch and the desktop downloads (`<a download>` with `blob:` URLs in WKWebView/WebKitGTK) on
  real devices. (Dependabot already has a `cargo` entry for `desktop/src-tauri`; with the lockfile it now has
  something to update.)
- **Security review:** the security reviewer (guidance mode) went over the workflow change and the lockfile:
  427 crates, all from crates.io with checksums, no git or path sources; `--locked` only adds a flag to a static
  matrix; no Critical, High or Medium findings.

## 2026-11-17 — Close P01
- **Phase / issue:** P01 · PR #5
- **What:** P01 closed: its last criterion (CI green on the PR) checked on PR #5's head, where every job passed;
  *Result* filled in, ✅ in ROADMAP and the phases index, STATE brought up to date (P03 next, the billing block
  gone), R-004 mitigated (Snowlog's update script now uses the new file names), the logo line in CHANGELOG.
  `main` merged into `development` first (only PR #5's merge commit was missing).
- **Why:** the owner asked for the next PR; P01's work was already merged in PR #5 but the phase was still open.
- **Rejected:** leaving P01 open until the next PR (its work is on `main` already).
- **Files:** docs/phases/P01-adopt-project-template.md, docs/phases/README.md, docs/ROADMAP.md, docs/STATE.md,
  docs/RISKS.md, CHANGELOG.md
- **Commits:** bab3b8b, d8767e2, fb94aad, d868eaa, 27eaae3, 3de5b8d, fd63352, d45f5b9 (P01); this close.
- **Tested:** the *Verify* commands: shellcheck, `test-guard.sh`, `test-check-records.sh`, `test-githooks.sh`,
  `npm test` 17 pass, `npm run test:e2e` 8 pass; the DoD reviewer's verdict for sections 1–5: OK.
- **Pending:** —

## 2026-11-17 — Plan P03: the options menu
- **Phase / issue:** P03
- **What:** the plan for an options menu (appearance light/dark/system, canvas background swatches, a transparent
  export toggle next to PNG/SVG), with P04 for the grid; ROADMAP lists both.
- **Why:** the owner wants the canvas white without changing the system theme, and options inside the app.
- **Rejected:** grid in the same phase, a free colour picker, a remembered hidden transparent export, Alt to skip the
  snap (from the challenge on the plan).
- **Files:** docs/phases/P03-options-menu.md, docs/ROADMAP.md
- **Commits:** 63962d2.
- **Tested:** n/a (plan only, no code).
- **Pending:** the owner's approval of the plan.

## 2026-11-17 — README banner; the logo on night blue
- **Phase / issue:** —
- **What:** a banner at the top of the README (`docs/images/banner.png`, 1280×400): the logo, "sketch" in the
  app's handwriting font, the tagline and a small hand-drawn diagram (a hachured box, an arrow, a circle). The logo's
  background changes from near-black to night blue (`#1d2b53`), and the banner uses the same colour; the desktop
  icon and the README screenshots are rendered again.
- **Why:** the owner asked for a nice banner and for another background colour, and chose night blue among six.
- **Rejected:** the other five backgrounds (near-black, slate green, plum, terracotta, bright blue); a pencil doodle
  in the banner (read as an odd shape at that size).
- **Files:** README.md, icon.svg, desktop/icon.png, docs/images/*
- **Commits:** 3318bee.
- **Tested:** banner and logo checked by eye at full size; the header in both themes in the screenshots.
- **Pending:** the banner can also be the repository's social preview (Settings → General → Social preview, the
  owner's setting; GitHub suggests 1280×640).

## 2026-11-17 — New logo: a hand-drawn "s"
- **Phase / issue:** —
- **What:** a new `icon.svg`: one cream marker stroke shaped as an "s" on a near-black rounded square, with an orange
  dot where the pen starts and two faint echo lines, the double stroke of a sketch. The same drawing is the favicon,
  the installed app's icon, the header logo, the portable file's icon (built from `icon.svg`) and the desktop icon
  (`desktop/icon.png`, 1024 px, rendered from the SVG). The service worker cache moves to `sketch-v3` so installed
  copies pick it up; the README screenshots are taken again because they show the header.
- **Why:** the owner didn't like the old logo. Three directions were drawn (a mini diagram, an "s", a sheet with a
  pencil) and challenged from a brand and UX lens: the mini diagram explains the app best but turns into a smudge
  at 16 px and borrows the look of the app it is modelled on; the "s" reads at every size, in light and dark
  tabs, and sits next to Snowlog's icon (a light symbol on a dark square) as a sibling. The owner asked for the
  best one from the UX side and then for the logo.
- **Rejected:** the mini diagram (unreadable in a tab; a simplified small version would make two icons); the
  hachured box alone (reads as a hazard sign); the sheet and pencil (looks like any document app); keeping the old
  purple background.
- **Files:** icon.svg, desktop/icon.png, sw.js, docs/images/screenshot-light.png, docs/images/screenshot-dark.png
- **Commits:** c7d4f9c.
- **Tested:** rendered at 16, 32, 64 and 220 px on light and dark tab backgrounds; the site header checked in both
  themes; `npm test` 17 pass; `npm run build:portable` embeds the new icon.
- **Pending:** the interface's accent colour is still the old purple (`--accent` in `css/styles.css`); changing it
  to match the logo is a separate decision.

## 2026-11-17 — README rewritten for visitors, with a screenshot
- **Phase / issue:** —
- **What:** the README now opens with the pitch, a link to the site and a screenshot (light and dark, chosen by
  `prefers-color-scheme`), then "Why sketch", a one-minute walkthrough, the features grouped, the three ways to use it,
  privacy and data sources. Shortcuts, structure and the Claude workflow are folded into `<details>`; developer
  setup is condensed and points to SETUP.
- **Why:** the owner asked for a better README aimed at visitors and users now that the repository is public.
- **Rejected:** an animated GIF (heavier, and a still image shows the hand-drawn look just as well); keeping the
  developer sections at the top (visitors want to try it first).
- **Files:** README.md, docs/images/screenshot-light.png, docs/images/screenshot-dark.png
- **Commits:** 35d95f1.
- **Tested:** every relative link checked to exist; feature claims, button names and the CSP checked against
  `index.html` and the old README; the screenshots taken with Playwright from a local server of the site.
- **Pending:** —

## 2026-11-17 — CI follow-ups after the first real run: SAST, issue templates, link check
- **Phase / issue:** P01
- **What:**
  - The smoke test's two WebDriver requests to `tauri-driver` (plain HTTP on `127.0.0.1:4444`) go through one
    `driver()` function, with a `nosemgrep` and its written reason on that single line (`react-insecure-request`).
  - The issue templates (`.github/ISSUE_TEMPLATE/`) in English; two Spanish strings left in `tests/scene.test.mjs`
    translated.
  - lychee skips `sketch-portable.html`: it only exists once the Pages workflow builds it.
  - The guardrail files were committed by the agent with `GUARDRAILS_OWNER_CHANGE=1` at the owner's explicit
    request in chat.
- **Why:** the first CI run that actually started (after the billing fix) failed on SAST and on the link check, and
  the owner asked for everything, issue templates included, to be in English.
- **Rejected:** rewriting the request with `node:http` (same plain HTTP, it only dodges the rule); excluding the file
  or the rule from Semgrep (it would hide future findings).
- **Files:** desktop/smoke-test.mjs, tests/scene.test.mjs, .github/ISSUE_TEMPLATE/*, .github/workflows/ci.yml
- **Commits:** 27eaae3, 3de5b8d, fd63352, and this entry.
- **Tested:** `npm test` 17 pass; the smoke test run against a fake WebDriver server on 127.0.0.1:4444; actionlint;
  CI on the PR green on every job.
- **Pending:** the Formatting step's `editorconfig-checker` downloads its binary through GitHub's API without a token
  and failed twice on the runner's rate limit: if it keeps happening, pin and checksum the binary as the template
  does for actionlint. The push-event Records check wants a new worklog heading on every push that changes code, so
  follow-ups get their own entry.

## 2026-11-17 — Adopt project-template 1.0.0; everything in English
- **Phase / issue:** P01
- **What:**
  - The interface, code, comments, tests, docs and the desktop app translated to English. Files renamed:
    `js/scene.js` (was `escena.js`), `js/stroke.js` (`trazo.js`), `js/render.js` (`pintar.js`),
    `css/styles.css` (`estilos.css`), `tests/scene.test.mjs`, `desktop/smoke-test.mjs`. HTML ids and CSS classes
    in English. The font family is now "Sketch Hand".
  - The browser storage key is `sketch.current`; a drawing kept under the old `sketch.actual` is read and moved
    the first time (new e2e test).
  - The template's docs filled in: VISION, STATE, ROADMAP (S0–S2 done, S3 in progress), ARCHITECTURE,
    THREAT_MODEL, RISKS, SETUP, DEFINITION_OF_DONE (web block only), ADRs 0002–0004 and phase P01.
  - README and CHANGELOG rewritten in English; SECURITY.md from the template; CONTRIBUTING.md, the old
    `docs/SEGURIDAD.md` and `docs/claude-settings-global.json` removed; `.gitignore` from the template plus the
    desktop build output (the separate `desktop/.gitignore` is gone).
  - The guardrail files (template sync, merged settings, CI, Dependabot, `AGENTS.md`, `CLAUDE.md`, OWNER,
    CODEOWNERS, dev container, workflows in English) prepared as one patch and rehearsed on a copy. The owner
    asked the agent in chat to apply and commit it (`GUARDRAILS_OWNER_CHANGE=1`, commit `fb94aad`), so the
    owner's review of those files happens on the `development → main` PR.
- **Why:** the owner asked for sketch to adapt to the current template and for everything to be in English
  ([ADR 0004](decisions/0004-adopt-project-template-in-english.md)).
- **Rejected:** keeping Spanish with an ADR (the records check, commands, agents and PR template are English and
  are replaced on every sync); light mode (sketch is deployed and its engine ends up in Snowlog); applying only
  the hooks (two ways of working side by side).
- **Files:** js/*, css/*, index.html, sw.js, manifest.webmanifest, package.json, scripts/build-portable.mjs,
  tests/*, desktop/*, README.md, CHANGELOG.md, SECURITY.md, .gitignore, .claude/launch.json, docs/*
- **Commits:** bab3b8b, d8767e2, fb94aad (guardrails), d868eaa.
- **Tested:** `npm test` 17 pass; `npm run test:e2e` 8 pass (2,000 elements: 16.8 ms per frame at 100%).
  On a copy with the guardrails applied: shellcheck, `test-guard.sh`, `test-check-records.sh`,
  `test-githooks.sh` 160 cases and actionlint, all pass.
- **Pending:** `setup-repo.sh` for the rules of `main`; the owner's review of the PR.

## 2026-11-13 — Recorded afterwards: the work before the template (S0–S2)
- **Phase / issue:** — (PRs #2 to #5)
- **What:** the whiteboard and its editor, text inside shapes, attached arrows, rotation, groups, alignment,
  keyboard use, offline use, the portable file and the Tauri desktop builds. Details in the CHANGELOG.
- **Why:** to keep the worklog's history continuous from the day the project adopted the template.
- **Rejected:** writing phase files after the fact (they would be invented history).
- **Files:** see the PRs.
- **Commits:** see the PRs.
- **Tested:** unit tests and Chrome walkthroughs in CI on every PR; desktop builds with a WebDriver smoke test on Linux.
- **Pending:** —
