# P30 — Fixes from the Codex audit of `development`

- **Stage:** after 2.0 (fixes)
- **Status:** ⏳ in progress
- **Issue:** —
- **Dates:** 2026-12-07 → 
- **Owner approvals:** 2026-12-07 "haz todos" (fix every finding of the Codex audit)

## Goal
What the user draws is never lost or cut without being told: no silent truncation on reopening, no silent loss when
the browser's storage fails or another tab writes the same drawing, and fewer ways for a big or hostile file to use
up the page's memory.

## Scope
**In:** the findings of the read-only Codex audit of `development` (2026-12-07), each confirmed in the code first:
1. The format's limits (20,000 elements, 5,000 points, 10,000 characters per text, 500 pictures, 60 MB of pictures)
   enforced on every change that can pass them, with a notice; `serializeScene` refuses an over-limit scene.
2. A failed autosave keeps the change waiting, says so and doesn't switch drawings; `createDrawing` and
   `openDrawing` only change the list in memory once it is stored.
3. Two tabs on the same drawing: a save checks that the stored drawing is still the one this tab read; if another tab
   changed it, this tab's version is kept as a conflict copy instead of overwriting.
5. Excalidraw points and library items cut before they are mapped.
6. The undo history bounded by size, not only by count; closing a step no longer serializes the whole drawing again.
7. Duplicate element ids in a file: the first keeps its id, later ones get new ids.
8. Pictures: width and height read from the file's header and checked before decoding; the decoded-picture cache
   bounded by pixels, and an editor that is destroyed forgets its scene's pictures.
9. The service worker waits for its cache writes.
10. `destroy()` removes the `fullscreenchange` listener.
11. The 2.0.0 format fixture, and the format test requires the current version's fixture.
12. Tests for the presentation pen: a stylus, touches ignored after it, coalesced batches over the cap, `pointercancel`.

**Out:**
- Finding 4 (the Pages workflow's `workflow_dispatch` without a `main` guard): `.github/` is the owner's. Owner item
  below.
- Changing what format version 1 writes or how valid files open (ADR 0007): only invalid data (duplicate ids,
  pictures whose header can't be read or that are too big to decode) is repaired or not shown.

## Acceptance criteria
- [ ] Each fix has a test that fails without it.
- [ ] `npm test`, `npm run test:e2e` (Chrome), Semgrep and the *Verify* commands pass.
- [ ] Every new string in every language.

## Plan
One commit per finding or small group, each with its worklog entry; then the phase is closed (Result, STATE,
ROADMAP, CHANGELOG, THREAT_MODEL and RISKS where they change).

## Owner items
- **Finding 4:** in `.github/workflows/pages.yml`, refuse a deployment unless `github.ref == 'refs/heads/main'`
  (for example `if: github.ref == 'refs/heads/main'` on the build and deploy jobs), and restrict the `github-pages`
  environment to the `main` branch in Settings → Environments.

## Security impact
Files and storage are entry points (THREAT_MODEL): duplicate ids and picture sizes are checked on opening, imports
do less work before their limits, and the undo history and the picture cache can no longer grow without bound. No new
entry point, dependency or network access.

## Risks and open questions
- A drawing opened in two tabs and edited in both now gets a conflict copy: one more drawing in the list, but no lost
  work.

---

## Result
<!-- Filled in with /close-phase. -->
- **What was done:**
- **How it was tested:**
- **What was left out and why:**
- **Lessons learned:**
- **PR:** #
