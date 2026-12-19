# P32 — An accessible scene model for screen readers

- **Stage:** after 2.0 (audit follow-ups)
- **Status:** ⏳ in progress
- **Issue:** —
- **Dates:** 2026-12-19 → —
- **Owner approvals:** 2026-12-19 "start working through the audit's deferred follow-ups" — this is the
  P25-accepted accessibility gap (audit finding 2.1: the canvas exposes no accessible scene to screen readers),
  chosen first for its value.

## Goal
A screen-reader user can inspect and navigate the drawing — a readable list of its elements with meaningful
names, kept in sync with the drawing and the selection — not just hear "Selected: rectangle". The drawing
surface stays an application for direct keyboard drawing, while the rest of the editor is a normal,
navigable document.

## Scope
**In** (engine only; it is re-copied into Snowlog, so every change is additive and copy-clean):
- An off-screen (visually hidden but present in the accessibility tree) semantic representation of the scene:
  an ARIA `listbox` whose options are the drawing's elements, in reading order, each with a meaningful
  accessible name built from its type, its text content (a text, a frame's name, a shape's bound text) and its
  frame/group membership. Selection is reflected with `aria-selected`.
- A pure, exported `sceneModel(elements, { t, selected })` that builds that ordered, named, selection-marked
  model (unit-testable without a DOM; the editor renders it to the listbox).
- The model kept in sync as the scene changes (add / move / edit / delete, undo / redo, `setScene`) and as the
  selection changes.
- The options keyboard-reachable: the listbox is a tab stop (roving `tabindex`); Up/Down/Home/End move through
  the options and move the editor's selection to the one reached (selection follows focus), revealing it on the
  canvas; Enter goes to it (focuses the drawing surface), Escape returns to the drawing. The list handles its
  own keys and stops them propagating, so the existing canvas keyboard interactions are untouched.
- `role="application"` scoped to the actual drawing surface (the `sk-stage`, which becomes the focusable
  element) instead of the whole editor; the editor root becomes a labelled `group`, so the toolbar, panels and
  the new list are navigable as ordinary widgets/lists.
- An accessible description / instructions (`aria-describedby`) for the drawing surface (the existing help
  text) and for the list (a short, new sr-only instruction).
- All new user-facing strings routed through the engine's i18n `t` seam, English by default, inserted as text
  (`textContent`), never HTML. Translations added for the 8 UI languages.

**Out** (noted as deferred, not done this round):
- Full editing-by-screen-reader of geometry (moving/resizing an element from the list beyond the existing
  canvas keyboard commands): the list selects and reveals; editing then uses the existing canvas keys.
- A canvas "AT redraw" / live textual rendering of pixels: the listbox is the textual representation; the
  `<canvas>` is marked decorative.
- The other P31-deferred audit follow-ups (patch history, resized image insert, spatial hit-test, PDF
  streaming, i18n code-splitting, import truncation report).

## What NOT to do
- Do not change `scene.js` serialize/parse `over_limits` throw or `mergeScenes` `conflict`/`limit` return
  contracts (Snowlog depends on them); any new engine API is purely additive.
- Do not touch the licence header markers (`bsketch-7f3a9c2e`), `.github/`, `.claude/`, `.githooks/`,
  `AGENTS.md`, `CLAUDE.md`, the scanners' settings or `.gitleaks.toml`.
- Do not change the existing help paragraph's wording (it would force re-translating a long string in 8
  languages); add a separate short instruction instead.
- Do not rebuild the (capped) DOM list on pure geometry edits or per animation frame — only when the set of
  elements changes; keep it bounded for large drawings.

## Acceptance criteria
- [ ] The accessibility tree exposes a labelled list of the drawing's elements with meaningful names
  (type + text + membership), in reading order (e2e over the real AX tree).
- [ ] The list reflects the selection (`aria-selected`) and stays in sync on add/move/edit/delete and undo/redo
  (unit + e2e).
- [ ] The list is keyboard-reachable; arrow keys move through it and move the editor's selection to the element
  reached, without breaking the canvas keyboard interactions (e2e).
- [ ] `role="application"` is on the drawing surface only; the editor root is a navigable `group` (e2e).
- [ ] `sceneModel` names, order and selection reflection are covered by unit tests, including re-building after a
  mutation.
- [ ] Every new UI string goes through `t` (English by default; passing a `t` map translates them) and is
  inserted as text.
- [ ] `scene.js` serialize/parse `over_limits` and `mergeScenes` `conflict`/`limit` contracts are unchanged.
- [ ] `npm test` and `npm run test:e2e` stay green; Semgrep p/default clean; the record and guard scripts and
  the portable build pass.

## Plan
1. Scope `role="application"` to the drawing surface (`sk-stage` becomes the focusable application; the root
   becomes a labelled group) and point the surface's `aria-describedby` at the help text; keep focus-visible.
2. Add the accessible scene model: `sceneModel` + the off-screen listbox, its keyboard navigation and selection
   sync, the new i18n strings, and the unit + e2e tests.
3. Close the phase.

One commit per logical group, each with a WORKLOG entry; then `/close-phase`.

## Security impact
None new. No entry point, dependency or network access is added. The list is built from the in-memory scene the
editor already holds; every string it shows is inserted with `textContent` (the drawing's own text, which
`parseScene`/`cleanElement` already validated on the way in, and English UI strings through `t`), so it adds no
untrusted-data or markup path. It touches THREAT_MODEL's "Script injection through drawing text" row only in
that it renders the same validated text in one more place, still as text. The `t` seam substitutes UI strings
exactly as P31 documented. No new entry point → no new THREAT_MODEL row expected.

## Risks and open questions
- A real screen-reader pass (VoiceOver/NVDA) is the owner's (the P25/P19-deferred device check): the automated
  e2e asserts the AX tree and keyboard, not the lived experience.
- The new list is engine UI: its strings and the `sk-scene-list` CSS/DOM must be re-copied into Snowlog (R-004);
  listed in the Result. The additive `sceneModel` export and the new `t` keys are inherited on re-copy.
- Large drawings: the rendered list is capped and rebuilt only on structural change, to stay within the P25
  performance budget.

---

## Result
<!-- Filled in with /close-phase. -->
- **What was done:**
- **How it was tested:**
- **What was left out and why:**
- **Lessons learned:**
- **PR:** #
