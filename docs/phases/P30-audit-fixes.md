# P30 — After the audit: never lose a drawing, and files that can't freeze the app

- **Stage:** S9
- **Status:** ⬜ planned
- **Issue:** —
- **Dates:** 2026-12-06 → —
- **Owner approvals:** 2026-12-06 "Arréglalo" (fix what the audit of 2026-12-05 found)

## Goal
A drawing that can't be read is never overwritten, edits made during a slow start are never thrown away, and a
crafted file or library can't freeze the app or the Snowlog note that embeds it.

## Scope
**In** (findings of the 2026-12-05 audit, verified):
- **Q1** A stored drawing that fails to read or parse is kept under a recovery key, the user is told, and the canvas
  opens read-only with "Download the damaged file" and "Start a new drawing"; nothing is written over it
  (`js/app.js:52-58`, `:64`, `:107`, `:122`).
- **Q2** When both IndexedDB and localStorage hold a drawing at start-up, the newer one (by `updated`) wins and the
  other is kept as "Recovered", never deleted (`js/drawings.js:77-79`); the IndexedDB open that lost the 3 s race is
  closed.
- **Q3** `navigator.storage.persist()` is requested once; in memory-only mode a banner says drawings are lost when the
  tab closes (`js/store.js:72`).
- **S1** One element and hachure budget for a whole library (20,000 elements in total); library thumbnails drawn with
  a small hatch cap; a library that crashed the panel is not drawn again (the guard drawings already have).
- **S2** Picture sizes read from the PNG, GIF, WebP or JPEG header before decoding; a picture over 50 megapixels is
  refused at parse time, wherever it comes from (file, paste, library).
- **S3** Excalidraw points capped before they are mapped (`js/scene.js:1177`).
- **S4** A repeated element id gets a new id while parsing (`js/scene.js:1037`).

**Out:**
- Download file names, the service worker's cache keys, re-checks in `toSvgElement` (Info, no impact found).
- Splitting `createEditor`, an update check, a warning for files from newer versions (separate work).

## Acceptance criteria
- [ ] A damaged stored drawing: the app says so, opens read-only, and the stored text is unchanged after any click
  (unit + e2e).
- [ ] Both stores holding the same drawing: the newer copy opens and the older is under "Recovered" (unit).
- [ ] Memory mode shows the banner; `persist()` is called once (unit with fakes).
- [ ] A library of 200 heavy items stays within one budget and the panel opens within the time budget of the fuzz tests.
- [ ] A 50 KB PNG declaring 30,000×30,000 pixels is refused at parse time; normal pictures still open (unit, fixtures).
- [ ] 15 million Excalidraw points don't allocate past the cap; repeated ids come out unique and bindings follow.
- [ ] Every format fixture from earlier releases still opens unchanged; `npm test`, `npm run test:e2e` and the
  portable build pass.

## Plan
1. Tests first for each finding (they fail on today's code).
2. `store.js`/`drawings.js`/`app.js`: recovery key, read-only state, newer-wins migration, persist and the banner.
3. `scene.js`: library budget, picture header sizes, point cap, unique ids; `render.js`/`editor.js`: thumbnail cap and
   the library crash guard.
4. New strings in every language; THREAT_MODEL (picture size, library budget), RISKS (R-005 storage), FORMAT.md
   unchanged (no format change).
5. Copy the engine files to Snowlog in its own phase (P27 there).

## Security impact
- Inputs: drawings, libraries, pasted elements and pictures. The limits get stricter; nothing is accepted that was
  refused before. No new storage keys beyond the recovery key (drawing text, same origin). No network, no dependency.

## Risks and open questions
- A drawing that only fails because of a bug in a newer parser would now open read-only instead of empty: that is
  the point, but the message must offer a way forward (download, new drawing).
- An independent review of the plan and of the patch by another model (Codex) is pending: the owner runs it.
