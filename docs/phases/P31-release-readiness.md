# P31 — Release-readiness fixes (usability, a11y, responsive, performance)

- **Stage:** after 2.0 (fixes)
- **Status:** ✅ done (on `development`, not yet in a PR)
- **Issue:** —
- **Dates:** 2026-12-17 → 2026-12-17
- **Owner approvals:** 2026-12-17 "audit, fix and get both projects release-ready across usability, accessibility, responsive/mobile and performance" (scoping answer)

## Goal
Close the release-blocking usability, accessibility, responsive/mobile and performance findings of the
2026-12-17 audit (`audit_bsketch_ux.md`) so bsketch 2.x is comfortable and reachable on a phone, readable to
assistive tech, and bounded in memory; and add the additive engine i18n seam Snowlog needs to translate the
editor's UI strings.

## Scope
**In** (the audit's quick wins and the small engine fixes; each confirmed in the code first):

UX:
- Language menu: the 9-language segment converted to a wrapping grid so every language is reachable (site).
- Persistent save-state indicator (Saved / Saving / Not saved / Session-only / Conflict) that clears only on a
  successful write; conflict copies marked in the drawings list (site).
- Memory-fallback banner when storage degrades to in-memory, recommending Save/Export (site).
- Export: label which formats the "only selection" / "transparent background" options affect, and disable them
  for PDF (site).
- Presentation ink "Clear": one recoverable cleared state per slide (undo with C again / button); announce and
  disable the pen at the 20,000-point cap (engine).
- Library item delete: an undo toast (engine).
- Undo/redo buttons: disabled/aria-disabled synced to history depth (engine).

A11y:
- Presentation controls: a non-faded resting state ≥3:1 (engine).
- Control borders ≥3:1 (engine token + site token).
- Dialog close restores the opener instead of forcing editor focus (site).
- Tools toolbar roving tabindex with Left/Right/Home/End (engine).

Responsive:
- Phone tool targets ~40px with a visible overflow affordance and the selected tool's name (engine).
- Safe-area insets on header/bottom/side offsets, scoped so an embedded editor isn't over-padded (site + engine).
- Presentation bar: max-width + overflow-x at 375px, with safe-area side margins (engine).
- Text-to-diagram dialog: overflow:auto + sticky actions (site).

Performance:
- Big-picture decode: `admit()` includes `+px` in the big path's ceiling check (engine).
- Service worker: cache-first / stale-while-revalidate for the versioned shell, network-first only for
  navigations, AbortController on the 5s timeout; SW VERSION bumped (site).

i18n seam:
- Additive engine i18n hook: `createEditor`'s `t` option accepts a translator function **or** a plain
  English→translation string map. No behaviour change when none is given. Documented in ARCHITECTURE's embedder
  contract (engine).

**Out** (recorded as proposed later phases, not implemented this round):
- Accessible off-screen scene model for screen readers — owner-accepted P25 gap (audit 2.1). Later phase.
- Scene-diff/patch history; removing the full-scene structured clone on change (audit 4.3). Later phase.
- Resized `createImageBitmap`/`OffscreenCanvas` image insert (audit 4.4). Later phase.
- Spatial hit-test index for select-tool hover (audit 4.7). Later phase.
- PDF streaming to a Blob with a page/byte budget and progress (audit 4.2). Later phase.
- Per-language i18n code-splitting (audit 4.6). Later phase.
- Import/paste over-limit truncation reporting (audit 1.2) — touches the frozen format path; later phase,
  additive, coordinated with Snowlog.
- **Picture-cache per-editor reference counting** (deferred, from the Codex adversarial re-passes). This round
  made export decodes reserve under the same ceiling as cache decodes, kept in-flight reservations across trim and
  teardown, and had `destroy()`/`setScene()` forget the current scene's *and* the undo history's pictures. One
  residual edge remains: a picture decoded then dropped from *both* the scene and the history (e.g. inserted,
  undone, the redo cleared, and the undo step then evicted by the history's size bound) is no longer referenced by
  the editor, so `destroy()` can't forget it; its reservation holds only until the decode settles (no ceiling
  bypass), after which it is a settled orphan that the LRU trims under pressure. Proper scoped ownership /
  reference counting in `render.js` (release a picture when its last referencing editor is gone) is the clean fix
  and its own later phase.

## What NOT to do
- Do not change `scene.js` serialize/parse `over_limits` throw or `mergeScenes` `conflict`/`limit` return
  contracts (Snowlog depends on them); any parser change stays additive.
- Do not change the licence header markers, `.github/`, `.claude/`, `.githooks/`, scanners' settings or AGENTS.md.
- Do not expand the appearance segments (2/3 options) layout — only the language segment wraps.

## Acceptance criteria
- [x] All nine languages are reachable and clickable in the menu at 375/768/1280 (e2e + live check).
- [x] A save-state chip reflects Saving→Saved, Not saved on failure, Session-only in memory fallback, Conflict on
  a conflict copy, and conflict copies are marked in the list (e2e).
- [x] Presentation `C` / button clears ink but one more `C` restores it; the pen disables and announces at the cap
  (e2e).
- [x] Undo/redo buttons are disabled at the ends of history (e2e).
- [x] Tools toolbar is one tab stop with arrow-key roving (e2e).
- [x] `admit()` cannot push the picture cache over `PICTURE_CEILING` on the big path (unit test).
- [x] The service worker serves the cached shell without waiting on the network; navigations are network-first
  (offline e2e; the SW unit test still passes).
- [x] `createEditor({ t: map })` translates UI strings; omitting `t` keeps English (e2e).
- [x] `npm test` (97), `npm run test:e2e` (52), Semgrep p/default clean, the record-check scripts and the portable
  build pass; a live 375/768/1280 light and dark check of the changed UI recorded (below).

## Plan
One commit per finding or small logical group, each with a worklog entry; then `/close-phase`.

## Security impact
No new entry point, dependency or network access. The service worker still only caches same-origin GET and never
touches drawings. The i18n seam only substitutes UI strings (no HTML; the editor still builds DOM with
`textContent`). Safe-area and layout changes are presentational. Touches THREAT_MODEL's "lost work" row only in
that the save-state indicator makes a failed/conflict save more visible (no contract change).

## Risks and open questions
- The save-state chip and memory banner are new site UI strings: every language needs them.
- Engine CSS/DOM changes (toolbar roving, mobile targets, present bar, control borders, resting contrast, ink
  undo, library undo, undo/redo disabled, i18n map) must be re-copied into Snowlog (R-004); listed in the Result.

---

## Result
- **What was done:** the in-scope items, in ten commits (one logical group each; see WORKLOG 2026-12-17):
  - UX: wrapping language menu (all nine reachable); a persistent save-state indicator + conflict marks +
    memory-fallback banner; a note on which export options PDF ignores; recoverable presentation-ink Clear with a
    pen-cap announce/disable; a library-delete confirm; undo/redo buttons disabled at the ends of history.
  - A11y: toolbar roving tabindex (Left/Right/Home/End); non-faded presentation-control resting state (fade only
    the panel); `--control-border`/`--sk-control-border` tokens at ≥3:1 for site and engine fields; dialogs return
    focus to their opener.
  - Responsive: ~40px phone tool targets with an edge-fade "more" affordance and the selected tool's name; scoped
    `env(safe-area-inset-*)` (header/status/banner on the site; toolbar/bottom/present bars in the engine under the
    opt-in `sk-safe-area` class); `.sk-present` `max-width` + `overflow-x` so it no longer clips at 375px;
    text-to-diagram dialog `overflow:auto` + sticky actions.
  - Performance: `admit()` keeps the big-picture decode within `PICTURE_CEILING`; a cache-first / network-first
    service worker with an `AbortController` timeout.
  - i18n seam: `createEditor`'s `t` accepts a translator function or a string map (additive, English by default).
- **How it was tested:** `npm test` 97 (new: the big-decode admit test; the SW vm test gained `AbortController`);
  `npm run test:e2e` 52 in Chrome (6 new: language menu reachable, save-state chip + memory banner, toolbar roving +
  disabled undo/redo, the engine i18n seam, recoverable ink Clear + pen cap, library-delete confirm; the phone-
  overflow test rewritten for 40px scrolling targets); Semgrep p/default clean; `scripts/check-records.sh` and
  `scripts/test-check-records.sh`; the portable build (499 KB, 12 modules). Live CDP check at 375/768/1280 in light
  and dark: all nine languages reachable (sized, un-clipped), the save-state chip reaches "Saved" after a change,
  no bar overflows the viewport; screenshots confirm the language grid, the phone toolbar with the tool-name pill
  and "Saved" chip, and the disabled redo button in dark mode.
- **What was left out and why:** the larger changes listed under *Out* above, each deferred as a proposed later
  phase with its finding id — the accessible off-screen scene model (audit 2.1, owner-accepted P25 gap),
  scene-diff/patch history and dropping the full-scene clone on change (4.3), resized `createImageBitmap`/
  `OffscreenCanvas` image insert (4.4), a spatial hit-test index (4.7), PDF streaming to a Blob (4.2), per-language
  i18n code-splitting (4.6), and import/paste over-limit truncation reporting (1.2, additive, coordinate with
  Snowlog).
- **Lessons learned:** a base CSS rule placed after a media-query rule with the same selector silently overrides it
  (the `.sk-toolname` display bug) — put element defaults before the breakpoints. The "recoverable clear" is one
  level of undo per *clear* (each clear re-stashes), not a history of strokes; test it as a toggle, not as
  "drawing drops everything".
- **Snowlog re-copy:** engine files changed — `js/editor.js` (i18n seam `t` as function|map; toolbar roving;
  disabled undo/redo; recoverable ink Clear + pen cap + `.sk-toolname`; library-delete confirm), `js/render.js`
  (`admit` ceiling), `css/sketch.css` (`--sk-control-border`, disabled `.sk-btn`, present-bar resting contrast +
  overflow, 40px phone targets + `.sk-toolname`, `.sk-safe-area` insets). The i18n seam and `sk-safe-area` are
  additive; Snowlog can pass its own `t` map and (if its editor is full-viewport) add `sk-safe-area`.
- **PR:** # (the agent doesn't push; the owner reviews and pushes)
