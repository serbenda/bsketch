# P31 — Release-readiness fixes (usability, a11y, responsive, performance)

- **Stage:** after 2.0 (fixes)
- **Status:** ⏳ in progress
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

## What NOT to do
- Do not change `scene.js` serialize/parse `over_limits` throw or `mergeScenes` `conflict`/`limit` return
  contracts (Snowlog depends on them); any parser change stays additive.
- Do not change the licence header markers, `.github/`, `.claude/`, `.githooks/`, scanners' settings or AGENTS.md.
- Do not expand the appearance segments (2/3 options) layout — only the language segment wraps.

## Acceptance criteria
- [ ] All nine languages are reachable and clickable in the menu at 375/768/1280.
- [ ] A save-state chip reflects Saving→Saved, Not saved on failure, Session-only in memory fallback, Conflict on
  a conflict copy, and conflict copies are marked in the list.
- [ ] Presentation `C` / button clears ink but one more `C` (or Ctrl+Z-equivalent) restores it; the pen disables
  and announces at the cap.
- [ ] Undo/redo buttons are disabled at the ends of history.
- [ ] Tools toolbar is one tab stop with arrow-key roving.
- [ ] `admit()` cannot push the picture cache over `PICTURE_CEILING` on the big path (unit test).
- [ ] The service worker serves the cached shell without waiting on the network; navigations are network-first.
- [ ] `createEditor({ t: map })` translates UI strings; omitting `t` keeps English (unit test).
- [ ] `npm test`, `npm run test:e2e`, Semgrep p/default and the *Verify* scripts pass; a live 375/768/1280 light
  and dark check of the changed UI recorded.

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
<!-- Filled in with /close-phase. -->
- **What was done:**
- **How it was tested:**
- **What was left out and why:**
- **Lessons learned:**
- **PR:** #
