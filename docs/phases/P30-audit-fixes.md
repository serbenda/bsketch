# P30 — After the audit: never lose a drawing, and files that can't freeze the app

- **Stage:** S9
- **Status:** ✅ done
- **Issue:** —
- **Dates:** 2026-12-06 → 2026-12-06
- **Owner approvals:** 2026-12-06 "Arréglalo" (fix what the audit of 2026-12-05 found); 2026-12-06 plan approved ("Empieza ya, Codex revisa después")

## Goal
A drawing that can't be read is never overwritten, edits made during a slow start are never thrown away, and a
crafted file or library can't freeze the app or the Snowlog note that embeds it.

## Scope
**In** (findings of the 2026-12-05 audit, verified; plan revised after its challenge):
- **Q1, in the engine** A drawing whose text exists but won't parse is left where it is, untouched: the editor opens it
  read-only (a state `createEditor` respects: no `onChange`, no save), says so, and offers "Download the damaged file"
  and "Start a new drawing". No copy is made, so there is no quota risk. A failed *read* (IndexedDB error, no text) is
  retried and never treated as an empty drawing (`js/app.js:52-58`, `:64`, `:107`, `:122`).
- **Q1 for the library** A library that fails to load is not saved back (`js/editor.js:854-855`): add/remove stay off
  until it loads.
- **Q2** `migrate()` never deletes a localStorage copy unread: if IndexedDB already holds the same id and the texts
  differ, the localStorage copy is imported as a new "Recovered" drawing with a fresh id, and the localStorage key is
  removed only once that write is confirmed (`js/drawings.js:71-79`). The IndexedDB open that lost the 3 s race is closed.
- **Q3** `navigator.storage.persist()` is requested once; in memory-only mode a banner says drawings are lost when the
  tab closes (`js/store.js:72`).
- **S1/S2, on incoming content only** The new limits (one element and hachure budget for a whole library; pictures
  over 50 megapixels, read from the PNG, GIF, WebP or JPEG header) apply where content comes in: opening a file,
  pasting, importing a library. Content already stored is read as before and saved back with the same bytes (it is
  never cut; a stored drawing that still crashes the page is caught by the existing crash guard). Library thumbnails use a small hatch cap; a
  library that crashed the panel is not drawn again.
- **S3** Excalidraw points capped before they are mapped (`js/scene.js:1177`).
- **S4** A repeated element id gets a deterministic new id (`<id>~2`, `~3`…) while parsing, so parsing twice gives the
  same text and Snowlog's three-way merge stays stable; bindings keep pointing at the first occurrence.

**Out:**
- Download file names, the service worker's cache keys, re-checks in `toSvgElement` (Info, no impact found).
- Splitting `createEditor`, an update check, a warning for files from newer versions (separate work).
- Old tabs still running the previous version can overwrite a damaged drawing; documented, not fixable from here.

## Acceptance criteria
- [x] A damaged stored drawing: the app says so, opens read-only, and the stored text is byte-identical after any
  click (unit + e2e); a failed IndexedDB read never shows an empty drawing.
- [x] A library that fails to load is not overwritten by add/remove (unit).
- [x] Two different texts under one id in IndexedDB and localStorage: both survive, the second as "Recovered" (unit).
- [x] Memory mode shows the banner; `persist()` is called once (unit with fakes).
- [x] Opening a file or library over the limits refuses the excess; a *stored* drawing with a 60 MP picture and a
  stored library over the budget survive edit + save with their bytes unchanged (unit).
- [x] A 50 KB PNG declaring 30,000×30,000 pixels in an opened file is refused; normal pictures still open.
- [x] 15 million Excalidraw points don't allocate past the cap.
- [x] Engine criteria for Snowlog: parsing is idempotent (same text twice, repeated ids included); a three-way merge
  of identical copies with repeated ids changes nothing; over-limit stored content survives a save round trip.
- [x] Every format fixture from earlier releases still opens unchanged; `npm test`, `npm run test:e2e` and the
  portable build pass.

## Plan
1. Tests first for each item (they fail on today's code).
2. Engine (`editor.js`, `scene.js`, `render.js`): read-only state, no library save after a failed load, limits on the
   incoming paths only, stored content saved back with the same bytes, deterministic ids, point cap, thumbnail cap.
3. Site (`app.js`, `store.js`, `drawings.js`): read vs parse failures, `migrate()` without deletion, persist and banner.
4. New strings in every language; THREAT_MODEL (picture size, library budget), RISKS (R-005 storage; old tabs),
   FORMAT.md unchanged (no format change).
5. Snowlog takes the engine in its P27, after these engine criteria pass, and adds its own open-path test.

## Security impact
- Inputs: drawings, libraries, pasted elements and pictures. The limits on incoming content get stricter; stored
  content is read as before and never cut. No new storage keys. No network, no dependency.

## Risks and open questions
- A drawing that only fails because of a bug in a newer parser would now open read-only instead of empty: that is
  the point, but the message must offer a way forward (download, new drawing).
- Challenge on the first draft (data safety lens) changed: limits only on incoming content (stored content over a
  limit would have been cut and saved); deterministic ids (random ones break Snowlog's merge); no "newer wins" in
  `migrate()` (there is no per-copy timestamp); the read-only state in the engine, covering the library and Snowlog;
  no recovery copy (quota, collisions).
- An independent review of the plan and of the patch by another model (Codex) is pending: the owner runs it.

---

## Result
- **What was done:** a drawing that can't be read opens read-only and is never saved over (`setReadOnly()` in the
  engine, so Snowlog gets it too); a library that failed to load is never saved; `migrate()` keeps a differing
  localStorage copy as "Recovered"; a late IndexedDB is closed; persistent storage is requested and memory-only mode is
  announced. Incoming content only: one element budget per library, 50 MP per picture and 150 MP per drawing or
  library (sizes read from the bytes; unreadable sizes refused), Excalidraw points cut before copying, repeated ids
  renamed the same way every time. Additions to the library that wouldn't read back whole are refused.
- **How it was tested:** `npm test` 90 (9 new), `npm run test:e2e` 39 in Chrome (one new, for a damaged stored
  drawing), the memory-only banner checked in Chrome with storage blocked, the portable build. Security review of the
  change: four Medium findings, all fixed in the second commit.
- **What was left out and why:** download file names, the service worker's cache keys and `toSvgElement` re-checks
  (Info); splitting `createEditor`, an update check and a warning for newer files (separate work). Old tabs running an
  earlier version can still save over a damaged drawing (R-005).
- **Lessons learned:** limits must be split between what comes in and what is already stored, or a fix for hostile
  files cuts the user's own; a security review of the fix found as much as the audit did.
- **PR:** to `development` (fix/audit-hardening)
