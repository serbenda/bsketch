# bsketch status

> **Single source of truth for status.** Claude reads it at the start of every session (`/status`) and updates it when closing a phase (`/close-phase`).
> At most **150 lines**: replace what is outdated instead of piling up, and **link** documents instead of copying them.

Last updated: 2026-12-21

## Where we are
- **Mode:** full
- **Current stage:** S8 done — **v2.0.0 released** (2026-12-02); after 2.0 only fixes and small improvements (see [ROADMAP](ROADMAP.md))
- **Phase in progress:** none
- **Environment:** https://bsketch.bendi.dev/ (GitHub Pages, published by the Pages workflow on `main`), the portable file, and the desktop builds attached to each release
- **Working branch:** `development`

## Current work
- [P35](phases/P35-pdf-export-memory.md) done on `development` (not pushed): PDF export is memory-bounded — slides
  rendered/encoded one at a time, each full-resolution bitmap freed before the next, under the `MAX_PDF_BYTES`
  (128 MiB) accumulated-JPEG budget, with a cancellable "page N of M" dialog, so a large deck can't freeze/OOM the
  tab. Over `MAX_SLIDES` (500) frames it exports the first 500 (engine's pre-existing app-wide cap, like
  presentation mode; a PDF "too many slides" notice needs an engine truncated flag — deferred). Site code only; no
  engine file changed; `makePdf` byte-identical for in-budget decks.
- [P34](phases/P34-scene-from-object.md) done on `development` (not pushed): `sceneFrom(obj)` is now a public
  additive export — a validated scene from an already-parsed object, the exact validation `parseScene` runs
  (`parseScene` = `JSON.parse` + `sceneFrom`, the single path). Lets Snowlog parse a drawing once on open instead
  of twice (R-004, adopted on the next engine re-copy). Engine-only; `parseScene`/`serializeScene`/`mergeScenes`
  contracts untouched.
- [P33](phases/P33-enforce-element-lock.md) done on `development` (not pushed): the element lock is now a true
  editor-wide invariant — one central guard (`enforceLock`) at the mutation boundary freezes any effective-locked
  element (its own `locked`, or a bound text under a locked container), closing the binding-sync, leftover-handle
  and group/ungroup gaps P32 deferred. Additive; engine file editor.js goes to Snowlog on re-copy (R-004).
- [P32](phases/P32-accessible-scene-model.md) done on `development` (not pushed): an accessible, navigable scene
  model for screen readers (an off-screen ARIA listbox of the elements with meaningful names, kept in sync; arrow
  keys move the selection) and `role="application"` scoped to the drawing surface — the P25-accepted gap
  (audit 2.1). Additive; engine files (editor.js, i18n.js, sketch.css) go to Snowlog on re-copy (R-004).
- [P31](phases/P31-release-readiness.md) done on `development` (not pushed): the release-readiness fixes from the
  2026-12-17 audit (usability, accessibility, responsive/mobile, performance) and the additive engine i18n seam.
  The owner reviews and pushes; the engine changes (editor.js, render.js, sketch.css) go to Snowlog next (R-004).
- [P30](phases/P30-audit-fixes.md) done on `development`, with its review round (not pushed): the owner reviews and
  pushes, then the PR to `main`.
- A pen while presenting (a small improvement for 2.x, no phase): merged into `main` (PR #51), not yet released. The
  owner tries it on a tablet with a stylus before the release.

## Recently done
- [P35](phases/P35-pdf-export-memory.md): memory-bounded PDF export — `encodePdfPages` renders/encodes one page at
  a time and frees each full-resolution bitmap before the next, with a page/byte budget and a cancellable
  "page N of M" dialog; `makePdf` byte-identical for in-budget decks. Site only, no engine change. Codex
  adversarial fixes: per-run cancel + `preventDefault` + a setup-safe re-entry guard; a site-side page-count error
  was tried then reverted (O(n²)/divergent — needs an engine truncated flag, deferred); the byte budget is the
  binding guard. `npm test` 141, e2e 67.
- [P34](phases/P34-scene-from-object.md): `sceneFrom(obj)` exported — build a validated scene from an
  already-parsed object with `parseScene`'s exact validation, so an embedder avoids double-parsing. Additive
  export, zero behaviour drift. `npm test` 137, e2e 64.
- [P33](phases/P33-enforce-element-lock.md): the element lock made a true invariant via one central guard
  (`enforceLock`), not scattered checks; a locked element is never moved, resized, rotated, bent, re-bound,
  restyled, re-grouped, reordered or deleted, however selected. Additive export. `npm test` 125, e2e 64.
- [P32](phases/P32-accessible-scene-model.md): a screen-reader-navigable list of the drawing's elements (named
  from type + text + frame/group), kept in sync with the scene and the selection, with arrow-key navigation that
  moves the selection; `role="application"` scoped to the drawing surface. Additive engine export `sceneModel`.
  `npm test` 113, e2e 56.
- [P31](phases/P31-release-readiness.md): the 2026-12-17 audit's release-readiness fixes — reachable language menu,
  a persistent save-state indicator + memory-fallback banner, PDF-aware export options, recoverable presentation-ink
  Clear + pen cap, a library-delete confirm, disabled undo/redo, toolbar roving tabindex, ≥3:1 control/presentation
  contrast, dialog focus restore, 40px phone tool targets + safe-area insets + the present bar's overflow, a bounded
  big-picture decode, a cache-first service worker, and the additive engine i18n seam (`t` as function or string
  map). Deferred larger items noted in the phase. `npm test` 97, e2e 52.
- [P30](phases/P30-audit-fixes.md): every finding of the Codex audit of 2026-12-07 but the owner's: the format's
  limits kept while drawing, saves that never lose work (failures, two tabs), bounded undo and picture memory,
  repeated ids, the 2.0.0 fixture, the pen's tablet tests.
- **v2.0.0 released** (2026-12-02), tag on the built commit `4c80720`, with the three apps unsigned and their signed
  provenance (S8; version in PR #48). Own address https://bsketch.bendi.dev/, HTTPS enforced (R-006 mitigated).
- [P24](phases/P24-signed-apps.md): dropped by the owner ("no puedo firmar"); R-001 accepted.
- [P25](phases/P25-audits.md): done; the owner accepted the screen-reader check.
- [P26](phases/P26-in-app-help.md): help inside the app.
- [P27](phases/P27-format-freeze.md): `docs/FORMAT.md`, a file from each release in the tests, `SUPPORT.md`, ADR 0007.
- P28 and P29 (see [ROADMAP](ROADMAP.md)): German, Italian, Chinese and Japanese; Catalan removed.
- [P19](phases/P02-owner-tests-and-release.md): device checks green (agent: Firefox, WebKit, emulated iPhone, macOS
  app; owner accepted Windows, a real phone, a screen reader).
- **v1.5.0 released** (2026-11-21), tag on the built commit `215e4b7`, with signed provenance (S7: P21, P22, P23; version in PR #29).
- [P23](phases/P23-smart-connectors.md): elbow connectors that go around shapes.
- [P22](phases/P22-pdf-export.md): PDF with one frame per page.
- [P21](phases/P21-speaker-notes.md): speaker notes and a timer.
- **v1.4.0 released** (2026-11-21), tag on the built commit `f9b95d6`, with signed provenance; Snowlog's update merged (serbenda/snowlog#9).
- [P20](phases/P20-languages.md): Catalan, French and Portuguese.
- [P18](phases/P18-snowlog-library-templates.md): library and templates in Snowlog.
- **v1.3.0 released** (2026-11-20), tag on the built commit `fe1613f`, with signed provenance.
- [P17](phases/P17-snowlog-engine-1-3.md): Snowlog on the 1.3 engine.
- [P16](phases/P16-bend-arrows.md): curve an arrow by hand.
- [P15](phases/P15-presentation.md): presentation mode with a laser pointer.
- [P14](phases/P14-frame-clipping.md): frames clip what lies on them.
- **v1.2.0 released** (2026-11-20) with the three executables and their signed provenance; Snowlog has the new engine
  (serbenda/snowlog#8).
- [P13](phases/P13-lock-search-styles.md): lock, search (Ctrl+F), dotted lines, cross-hatch, round corners.
- [P12](phases/P12-excalidraw-export-snowlog.md): export to `.excalidraw`; Snowlog with the new engine.
- [P11](phases/P11-animated-arrows.md): animated flow arrows, on screen and in the exported SVG.
- [P09](phases/P09-text-to-diagram.md) and [P10](phases/P10-quick-diagrams.md) merged (PR #22).
- [P10](phases/P10-quick-diagrams.md): Ctrl+arrow keys chain the next shape; five templates.
- [P09](phases/P09-text-to-diagram.md): text to diagram (list, Mermaid, arrows), offline; copy and paste between tabs.
- **v1.1.0 released** (2026-11-20) with the three executables and their signed provenance; proprietary license
  ([ADR 0006](decisions/0006-proprietary-license.md)); the 1.0.0 release and tag withdrawn; AI crawlers kept out of
  `/bsketch/` by bendi.dev's robots.txt.
- OpenSSF Scorecard running on `main` (5.5/10 on its first run; badge in the README).
- [P08](phases/P08-like-excalidraw.md): P07 reviewed, fuzz tests, drawings in IndexedDB, pictures, frames, a library.
- **v1.0.0 released** (2026-11-19) with the three executables ([P02](phases/P02-owner-tests-and-release.md)).
- [P07](phases/P07-everyday-use.md): several drawings, elbow and curved arrows, export only the selection, the
  grid on resize and rotation, the interface in Spanish.
- project-template 1.0.1 synced (the security audit's High finding fixed), PR #15.
- GitHub hardened (2026-11-19): rulesets on main, development and tags; secret scanning and push protection;
  Dependabot alerts; private vulnerability reporting; Pages from the workflow; actions restricted and SHA-pinned;
  editorconfig-checker pinned in CI. Security audit fixes in the engine (PR #13).
- [P06](phases/P06-text-fonts.md): text fonts (Hand, Normal, Code), PR #11.
- Renamed to **bsketch** with an SB logo ([ADR 0005](decisions/0005-rename-to-bsketch.md)); the repository is
  `serbenda/bsketch` and the site `/bsketch/`.
- [P05](phases/P05-everyday-comfort.md): ask before opening, Ctrl+S/Ctrl+O, copy as PNG, arrowheads.
- [P04](phases/P04-grid-and-snapping.md): the grid (G or the menu), with snapping for new shapes and moves.
- [P03](phases/P03-options-menu.md): the ☰ side menu (files, export, appearance, canvas background).
- Fixes from a code review: big PNG export, arrows kept when aligning, Enter on buttons, undo steps, pinch while
  drawing, attached-element caching, the service worker's offline page, `Cargo.lock` committed (see WORKLOG).
- [P01](phases/P01-adopt-project-template.md): the template's guardrails and docs, everything in English (PR #5).
- New logo (a hand-drawn "s" on night blue), a README banner and the README rewritten for visitors.
- Portable single-file version and Tauri desktop builds for Windows, macOS and Linux (PR #5).
- Keyboard use, smoother large drawings and `mergeScenes` for Snowlog (PR #4).
- Text inside shapes, attached arrows, rotation, groups, alignment, offline use (PR #3).

## Next
1. The owner tries the pen (merged, PR #51) on a tablet with a stylus; then the P30 + P31 PR to `main`, and the
   release.
2. Snowlog takes the pen, P30 and P31 in its next engine update (`scripts/update-sketch.mjs`, R-004): its save, and
   its merge-and-save, must catch `serializeScene`'s `over_limits` like a failed save, and treat `mergeScenes`'s
   `limit` as a conflict (keep the other version apart), see ARCHITECTURE's Snowlog bullet. P31 adds optional seams
   it can use: pass its own `t` (function or string map) to localise the editor, and add `sk-safe-area` if its
   editor is full-viewport.
3. The larger audit follow-ups still deferred (P31's list, now that P32 did the accessible scene model): patch
   history, resized image insert, spatial hit-test, PDF streaming, i18n code-splitting, import truncation report.
4. Snowlog inherits P33's `enforceLock` and P34's `sceneFrom` on the next engine re-copy (R-004): both new exports,
   no contract or API change. P34 lets `loadDrawing` parse once — `JSON.parse` for its `lostOnOpen` compare, then
   `sceneFrom(data)` instead of `parseScene(text)` (an optional embedder change, not required).
5. Fixes and small improvements as they come (2.x).

## Blocked / awaiting decision
- **Owner:** P30's finding 4, the Pages workflow's `workflow_dispatch` without a `main` guard (`.github/`, owner-only):
  the change is in [P30](phases/P30-audit-fixes.md) → *Owner items*.

## Open risks
- R-001 unsigned executables (accepted), R-002 untested browsers and devices, R-003 AppImage's bundled WebKit,
  R-004 Snowlog's copy drifting (mitigated), R-006 the origin shared with bendi.dev (mitigated: own subdomain). Details in [RISKS.md](RISKS.md).

## How to run it
See [SETUP.md](SETUP.md). To run and verify: see its *Daily use* and *Verify* sections.
