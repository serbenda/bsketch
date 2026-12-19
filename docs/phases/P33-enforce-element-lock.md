# P33 — Enforce the element lock across the editor

- **Stage:** after 2.0 (fixes)
- **Status:** ✅ done (on `development`, not yet in a PR)
- **Issue:** —
- **Dates:** 2026-12-19 → 2026-12-19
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

## Acceptance criteria
- [x] A locked element survives every edit path: binding sync, selection handles (endpoint/bend/resize/rotate),
  text/frame editing, group/ungroup, reorder and delete — covered by tests (9 unit + 4 e2e).
- [x] One central effective-lock guard (`enforceLock`), not N scattered checks; the editor's single mutation
  boundary (`update`, and now `reorder`) routes through it; `scene.js` contracts unchanged; additive for the
  Snowlog copy (a new export + a DOM-free guard).
- [x] `npm test` (125) + `npm run test:e2e` (64) green.

## Plan
To be proposed and approved before any code (per AGENTS.md).

## Security impact
None expected (no new entry point); tightening an existing control.

---

## Result
- **What was done:** in two commits (plan, then the feature). Added one central effective-lock guard and routed
  every mutation through it, instead of the previous scattered per-sink checks:
  - New exported pure function `enforceLock(prev, proposed)` (DOM-free, unit-tested). Order matters (two Codex
    passes hardened it): it (a) builds the canonical membership and z-order — each protected element is frozen to
    its prev object, a dropped locked element is re-inserted (never deleted), and z-order is kept per change kind:
    a same-membership change (reorder/move/restyle/lock toggle) anchors each locked element at its prev index
    with the rest flowing around it, while an insert/delete keeps the present elements in their proposed order
    (no survivor pulled across an anchor) and re-inserts a dropped locked element at its position relative to the
    surviving elements; (b) runs `syncBindings` against that FINAL membership (so unlocked bound elements follow
    their real targets and a locked container's bound children stay attached); (c) re-freezes the anchors and
    validates every binding reference against the final set, dropping only dangling ones. Lock state is read from
    `prev`, so "Unlock all" clears an element's own `locked` flag — a directly-locked bound text included. The
    editor's single mutation boundary `update()` now calls it in place of bare `syncBindings`, and `reorder` was
    routed through `update` too, so no path bypasses the guard. O(n).
  - **Effective-lock rule (documented in the code):** an element's own `locked` flag, OR a bound text (a `text`
    with a `containerId`) whose container is locked — a bound text has no independent existence, so it is locked
    with its shape. A connector (arrow/line) is locked only by its own flag; being *bound* to a locked shape does
    not lock it (you may still edit the connector — the locked shape never moves). A lock/unlock toggle passes
    through (an element whose `locked` flag itself changes is not "locked both before and after").
  - **Gap 1 — binding sync (`syncBindings`, was js/editor.js:~452):** a locked connector bound to an *unlocked*
    shape no longer follows when that shape moves — the lock wins over binding sync and the connector keeps its
    geometry. **Policy for deleting a locked connector's target:** deleting the (unlocked) target is allowed; the
    locked connector keeps its frozen geometry and only loses the dangling binding reference to the removed
    element (`enforceLock` strips a `startId`/`endId` that is no longer present).
  - **Gap 2 — post-delete leftover selection (was js/editor.js:~2188–2207):** the handle `frame()` is now built
    from the *editable* (non-locked) part of the selection, so a locked element never gets resize/rotate/endpoint/
    bend handles; the dashed highlight is still drawn for the whole selection (locked members included). `[`/`]`
    rotate bails when there is no editable frame, and Enter-to-edit (text/frame/container) is gated by
    `!isLocked`. A locked element can no longer be the editable primary.
  - **Gap 3 — group/ungroup (was js/editor.js:~1720–1735):** `groupSelected`/`ungroupSelected` exclude locked
    members (the group forms among the unlocked units; a locked member keeps its own `group`), and the central
    guard backs it.
  - P32's selection-highlight semantics are kept: a group outline may still visually include a locked member;
    the invariant is about MUTATION, not what is drawn selected. A wholly-unlocked selection is unchanged.
- **How it was tested:** `npm test` 136 (20 enforce-lock unit tests: move freeze; non-locked still editable;
  lock/unlock toggle pass-through; locked connector vs a moving target, with the unlocked control that *does*
  follow; target-deletion drops the dangling ref and keeps geometry; bound-text-under-locked-container; group/
  ungroup locked member; delete re-insert keeping order; a brand-new element kept; the adversarial-pass
  counterexamples — an unlocked arrow follows the frozen locked container not its proposed move, a deleted locked
  container is re-inserted with its bound text and locked connector still attached, a locked element keeps its
  z-order when an unlocked one is sent behind it, unlocked reorder around a locked anchor, a wholly-unlocked
  reorder unchanged; and the confirmation-pass regressions — deleting an element before a locked anchor keeps
  survivor order, a prepended frame lands before the anchor, a trailing insert keeps the new element after it,
  and "Unlock all" clears a directly-locked bound text with the container locked and with it unlocked).
  `npm run test:e2e` 64 in Chrome (4 new, all via the canvas Ctrl+A / accessible-list path: a locked
  connector frozen while its target moves and when the target is deleted; a locked text leftover that Enter does
  not edit and that unlocks cleanly; a locked line leftover that `[`/`]` and Alt+Arrow cannot rotate or resize;
  ungroup and reorder sparing a locked group member). Semgrep p/default clean; `scripts/check-records.sh`,
  `test-check-records.sh`, `test-guard.sh`, `test-githooks.sh` pass; portable build OK (529 KB, 12 modules).
  `scene.js` serialize/parse `over_limits` and `mergeScenes` `conflict`/`limit` contracts untouched. (shellcheck
  isn't installed on this machine; no shell script changed.)
- **What was left out and why:** pointer-driven endpoint/bend handles on a locked leftover are covered by the
  central mutation guard (unit) and the editable-frame change (review) rather than a coordinate-based e2e: the
  editor auto-fits the view on load, so injected-scene pixel coordinates are unreliable, and the observable
  outcome is identical whether a handle is hidden or merely inert. The e2e covers the keyboard entries to the
  same handle logic (`[`/`]`, Alt+Arrow) plus Enter-to-edit.
- **Snowlog re-copy:** engine file changed — `js/editor.js` (the new `enforceLock` export, `update` routed
  through it, `reorder` routed through `update`, the `editable()`-based handle frame and highlight split, the
  Enter/`[`/`]` lock gates, the group/ungroup exclusions). All additive and copy-clean: `enforceLock` is a new
  export inherited on re-copy; no existing engine API, `scene.js` contract, or UI string changed; no CSS change.
- **PR:** # (the agent doesn't push; the owner reviews and pushes)
