# P32 — An accessible scene model for screen readers

- **Stage:** after 2.0 (audit follow-ups)
- **Status:** ✅ done (on `development`, not yet in a PR)
- **Issue:** —
- **Dates:** 2026-12-19 → 2026-12-19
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
- [x] The accessibility tree exposes a labelled list of the drawing's elements with meaningful names
  (type + text + membership), in reading order (e2e over the real AX tree).
- [x] The list reflects the selection (`aria-selected`) and stays in sync on add/move/edit/delete and undo/redo
  (unit + e2e).
- [x] The list is keyboard-reachable; arrow keys move through it and move the editor's selection to the element
  reached, without breaking the canvas keyboard interactions (e2e).
- [x] `role="application"` is on the drawing surface only; the editor root is a navigable `group` (e2e).
- [x] `sceneModel` names, order and selection reflection are covered by unit tests, including re-building after a
  mutation.
- [x] Every new UI string goes through `t` (English by default; passing a `t` map translates them) and is
  inserted as text.
- [x] `scene.js` serialize/parse `over_limits` and `mergeScenes` `conflict`/`limit` contracts are unchanged.
- [x] `npm test` and `npm run test:e2e` stay green; Semgrep p/default clean; the record and guard scripts and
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
- **What was done:** in three commits (plan, then two features):
  - Scoped `role="application"` to the drawing surface: the stage (`.sk-stage`) is now the focusable
    application with the keyboard help as its `aria-describedby`; the editor root is a labelled `group` and no
    longer a tab stop; the `<canvas>` is `aria-hidden` (its pixels carry no structure). The keydown/copy/paste
    listeners stay on the root and catch bubbling events; `focus()` and the internal focus calls target the
    stage; a `.sk-stage:focus-visible` ring was added.
  - Added the accessible scene model: `sceneModel(elements, { t, selected, limit })` (a pure, exported,
    unit-tested function) that builds an ordered (reading-order, capped) list of the elements — bound texts
    folded into their shape — each named by type + text + frame/group membership, with the selection reflected.
    The editor renders it to a visually hidden ARIA `listbox` kept in sync on every structural change and on
    selection change, with roving-tabindex keyboard navigation (Up/Down/Home/End select the element reached and
    reveal it; Enter goes to it, Escape returns to the canvas; the list stops its keys propagating so the canvas
    keyboard is untouched) and an overflow entry that opens search.
  - New UI strings routed through the `t` seam (English by default, inserted as text), translated for the eight
    languages.
- **How it was tested:** `npm test` 113 (6 new scene-model unit tests: names, order, selection reflection, sync
  after a mutation, cap/overflow, the `t` function/map seam); `npm run test:e2e` 56 in Chrome (1 new: the real
  accessibility tree exposes the listbox with named options, the arrow keys move the editor's selection, and
  deleting an element removes its option; `role="application"` on the stage and `group` on the root asserted).
  Semgrep p/default clean; `scripts/check-records.sh`, `test-check-records.sh`, `test-guard.sh`,
  `test-githooks.sh` pass; portable build OK (520 KB, 12 modules). `scene.js` not touched: its serialize/parse
  `over_limits` and `mergeScenes` `conflict`/`limit` contracts are unchanged. (shellcheck isn't installed on this
  machine; no shell script changed.)
- **What was left out and why:** full editing-by-screen-reader of geometry (the list selects and reveals;
  editing then uses the existing canvas keyboard commands) and a canvas "AT redraw" of the pixels (the listbox is
  the textual representation; the canvas is decorative) — both deferred as noted in *Out*, along with the other
  P31-deferred audit follow-ups.
- **Lessons learned:** scoping `role="application"` without moving focus off the editor root would have risked a
  screen reader intercepting the drawing arrow keys in browse mode; making the stage the focusable application
  (keeping the listeners on the root, where events bubble) kept every existing keyboard walkthrough green with
  only a selector change in the tests. Naming listbox options by text content (not `aria-label`) keeps user text
  out of the i18n completeness scan while still naming each option.
- **Snowlog re-copy:** engine files changed — `js/editor.js` (the `sceneModel` export, the off-screen listbox and
  its keyboard navigation and selection sync, `role="application"` moved to the stage, `aria-hidden` canvas),
  `js/i18n.js` (the new UI strings), `css/sketch.css` (`.sk-scene-list`, `.sk-stage:focus-visible`). All additive:
  the `sceneModel` export and the new `t` keys are inherited on re-copy; Snowlog can pass its own `t` to translate
  the new strings and otherwise needs no change (R-004).
- **Review follow-up (2026-12-19):** the three reviewers passed (DoD READY, architecture CONSISTENT); the Codex
  adversarial pass found four bugs and an i18n gap, all fixed (see WORKLOG "Harden the accessible scene model"):
  the list's rebuild signature now covers every rendered field (not just ids), so same-id content changes (edit,
  rename, group, lock, undo/redo, `setScene`) no longer leave it stale; a locked element can't be made the
  editable selection through the list (it stays inspectable, `aria-disabled`); every selection-clearing path
  (tool change, blank click, marquee) now syncs the live region and the list; `sceneModel` normalises an array
  `selected` to a Set so a 20,000-element scene stays O(n); and the `{type}: {text}` / `locked` seam strings are
  complete across the eight languages. Regressions added (unit + e2e). `npm test` 115, `npm run test:e2e` 58.
- **Review follow-up 2 (2026-12-19):** Codex's confirmation pass cleared the signature/i18n/O(n)/contracts and
  found two more, both addressed (WORKLOG "… mutation boundary; sync a marquee that becomes a pinch"): the
  accessible list never shows or selects a locked element as editable, and delete/move/resize/rotate/restyle/
  reorder now skip locked elements as defense-in-depth (reducing the pre-existing group-overrides-lock bypass);
  and a marquee that becomes a pinch now flushes the selection to the live region and the list. Regressions added
  (unit + e2e, with a CDP touch helper). `npm test` 116, `npm run test:e2e` 60.
- **Lock enforcement — honest scope:** this phase does **not** deliver a complete lock invariant. What P32
  guarantees is narrow: the off-screen list refuses to make a locked element the editable selection and never
  shows one as selected, and the common edit sinks skip locked elements. FULL editor-wide lock enforcement is
  pre-existing and incomplete — a later confirmation pass found more lock gaps that predate P32 (attached-arrow
  binding sync, post-delete leftover selection exposing endpoint/bend/text/frame edits, and group/ungroup
  rewriting locked members). Those are not P32's to fix; they are deferred to **P33 — enforce the element lock
  across the editor** (see ROADMAP / STATE).
- **No new bypass from P32:** P32 introduces no new way around the lock relative to before it. The list refuses to
  directly select a locked element (`focusListItem` skips it), and the only paths that put a locked element into
  `selected` (group expansion via a selected unlocked group-mate) pre-date P32; the new mutation guards only
  reduce, never widen, what a locked element is exposed to.
- **PR:** # (the agent doesn't push; the owner reviews and pushes)
