# P30 — Fixes from the Codex audit of `development`

- **Stage:** after 2.0 (fixes)
- **Status:** ✅ done (on `development`, not yet in a PR)
- **Issue:** —
- **Dates:** 2026-12-07 → 2026-12-07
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
- [x] Each fix has a test that fails without it (checked by running each against the code before it; the pen's test,
  which guards code already there, against three broken copies of the editor).
- [x] `npm test`, `npm run test:e2e` (Chrome), Semgrep and the *Verify* commands pass (shellcheck isn't installed on
  this machine: no shell script changed).
- [x] Every new string in every language.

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
  work. A tab that is behind isn't refreshed when it gets focus (it would change the view under the user): possible
  next step.
- Coordinates past ±1,000,000 are clamped on opening, and the editor doesn't stop a move past them: not among the
  findings, left as it is (a drawing that far out is not a real case).

---

## Result
<!-- Filled in with /close-phase. -->
- **What was done:** findings 1–3 and 5–12 fixed (see WORKLOG, 2026-12-07): the format's limits kept by the editor
  (`overLimits`, undone with a notice) and refused by `serializeScene`; failed saves keep the change and the drawing
  open; `swap` and conflict copies for two tabs; imports cut before mapping; repeated ids renamed; undo history
  (`createHistory`, in `js/editor.js`) bounded by size, pictures included; picture sizes read from headers, too-big
  new ones refused, a pixel-bounded cache and `forgetPictures`; `sw.js` uses `waitUntil`; `destroy()` removes its
  document listener; the 2.0.0 fixture and a test requiring the current version's; tests for the pen's stylus paths.
  None of the findings was a false positive.
- **Review round** (the coordinator's review, after the security-reviewer and Codex adversarial reviews): the undo
  history back in `js/editor.js` (Snowlog copies the engine by name); pictures only the undo steps hold leave the
  drawing and count in the history's budget; `mergeScenes` past a limit is a conflict (`limit`), never an over-limit
  scene; localStorage saves under a Web Lock; the same change saved twice is a save; a JPEG's size read as libjpeg
  reads its markers (a fake SOF behind FF 00 no longer hides the real one); pictures over 50 megapixels in a file
  show again, one decode at a time, under a hard pixel ceiling; exports decode one picture at a time.
- **Follow-up** (2026-12-10, from Snowlog's P28 security review, M1): a picture past `imageFits` went down the
  "over 50 MP" decode path with no upper bound, so a small, very compressible PNG whose header claims 30000 × 30000
  crashed the tab on every open, and exports too (`decodeOnce`). Now `decodable` (in `js/render.js`) refuses any
  decode, on screen or in an export, past `PICTURE_CEILING` pixels or a side over `MAX_IMAGE_SIDE`: a grey box.
  Pictures between 50 MP and the ceiling still show. Unit test "pictures: a size past the ceiling or the side limit
  is never decoded…"; THREAT_MODEL's denial-of-service row updated.
- **How it was tested:** `npm test` 91 (new: `tests/audit.test.mjs`, 10 tests, and the format test); e2e 44 in
  Chrome (6 new); after the review round, `npm test` 95 and e2e 46; after the follow-up, `npm test` 96 and e2e 46; Semgrep p/default clean; `scripts/check-records.sh` and its tests, `test-guard.sh`,
  `test-githooks.sh`.
- **What was left out and why:** finding 4 (`.github/`, the owner's: see *Owner items*); refreshing an idle tab on
  focus and clamping moves past ±1,000,000 (see *Risks*).
- **Lessons learned:** synthetic pointer events (with `coalescedEvents`) and DevTools' pen and touch input reach the
  editor's tablet paths without a test hook; a background tab in the same browser context gets no frames, so a
  two-tab test brings each tab to the front before using it.
- **PR:** # (the agent doesn't push; the owner reviews and pushes)
