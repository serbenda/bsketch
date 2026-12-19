# P33 — Enforce the element lock across the editor

- **Stage:** after 2.0 (fixes)
- **Status:** 🚧 in progress
- **Issue:** —
- **Dates:** 2026-12-19 → —
- **Owner approvals:** 2026-12-19 — the owner asked to continue the backlog and start P33 (the editor-wide
  lock-enforcement gaps P32 deferred).

## Goal
Make the element lock a true invariant: a locked element is never moved, resized, rotated, bent, re-bound,
restyled, re-grouped, reordered or deleted, however it was selected or reached. Today lock enforcement is
scattered and incomplete; P32 added defense-in-depth guards at the common edit sinks but did not make it complete.

## Scope
**In (proposed):**
- Centralize "a locked element keeps its previous object" across the mutation/sync layer so individual edit sinks
  can't forget it — ideally one place that, given a proposed new elements array, restores any locked element to
  its pre-change object (its effective lock includes a bound text whose container is locked).
- Close the specific pre-existing gaps the Codex passes found (line numbers as of P32):
  - **`js/editor.js:~452` `syncBindings`** — moving/editing an element re-routes an attached arrow through
    `syncBindings`, which can move a *locked* attached arrow (binding sync bypasses the lock).
  - **`js/editor.js:~2188–2207`** — after a delete, a locked-only leftover selection still exposes endpoint/bend
    handles and text/frame editing (Enter to edit a locked text/frame, drag a locked line's endpoint/mid).
  - **`js/editor.js:~1720–1735` group/ungroup** — `groupSelected`/`ungroupSelected` rewrite the `group` field of
    locked members that rode in through a group selection.

**Out:**
- The accessibility list itself (done in P32; it already refuses to select/show a locked element as editable).
- Changing the *selection-highlight* semantics (a group outline may still include a locked member); the invariant
  is about mutation, not what is drawn as selected.

## Why deferred
These are pre-existing, editor-wide lock-enforcement gaps unrelated to the accessible scene model; fixing them
one-by-one inside the accessibility phase (P32) was scope creep. Grouped here so they can be designed together
(one central guard) rather than patched per sink.

## Acceptance criteria (proposed)
- [ ] A locked element survives every edit path: binding sync, selection handles (endpoint/bend/resize/rotate),
  text/frame editing, group/ungroup, reorder and delete — covered by tests.
- [ ] One central effective-lock guard, not N scattered checks; `scene.js` contracts unchanged; additive for the
  Snowlog copy.
- [ ] `npm test` + `npm run test:e2e` green.

## Plan
To be proposed and approved before any code (per AGENTS.md).

## Security impact
None expected (no new entry point); tightening an existing control.

---

## Result
<!-- Filled in with /close-phase. -->
