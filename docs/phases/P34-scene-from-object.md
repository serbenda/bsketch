# P34 — `sceneFrom`: build a validated scene from an already-parsed object

- **Stage:** after 2.0 (fixes and small improvements)
- **Status:** ⏳ in progress
- **Issue:** —
- **Dates:** 2026-12-21 → 2026-12-21
- **Owner approvals:** 2026-12-19 / 2026-12-21 — the owner asked to keep working through the backlog; this
  unblocks Snowlog's deferred parse-once (it parses the file's JSON once for its own cut report and again inside
  the engine, the double parse P29 noted).

## Goal
Expose an object-accepting scene constructor `sceneFrom(obj)` so an embedder (Snowlog) can build a validated scene
from an object it has **already parsed**, without parsing the JSON a second time, with exactly the same validation
`parseScene` performs.

## Scope
**In:**
- Export the scene validation/cleaning as `sceneFrom(obj)` — a scene from an already-parsed plain object, checked
  exactly as a file is (element/file cleaning, the 20,000-element / 5,000-point / 10,000-character caps,
  prototype-key guards, unique ids, the `.excalidraw` branch). The function already exists privately and is
  already the single validation path for both `parseScene` and `parseLibrary`; this phase only makes it a public,
  additive export and documents it. `parseScene(text)` stays exactly `JSON.parse(text)` (its only text-specific
  step, with the `bad_file` catch) followed by `sceneFrom`, so there is one validation path and zero behaviour
  drift.
- Document `sceneFrom` in ARCHITECTURE's embedder contract: additive; same validation and same (silent) limit
  cutting as `parseScene`; lets an embedder avoid double-parsing. `over_limits` is still thrown only by
  `serializeScene`, never by opening/`sceneFrom`.
- Unit tests that `sceneFrom(obj)` and `parseScene(JSON.stringify(obj))` produce identical scenes across
  representative inputs (normal; frames + bound text + picture; `.excalidraw`; hostile prototype keys, duplicate
  handling, over-long text, too many points, too many elements), proving `parseScene` still behaves identically
  after the export.

**Out:**
- Changing Snowlog. This phase is engine-only; Snowlog adopts `sceneFrom` on its next engine re-copy (R-004).
- Any change to the behaviour or signature of `parseScene`, `serializeScene` or `mergeScenes` (hard constraint).
- Making opening throw `over_limits`. `parseScene` cuts an over-limit file to the limits silently and returns a
  within-limit scene; `sceneFrom` must do the same, so neither throws on an over-limit input — only
  `serializeScene` refuses an over-limit scene. (The task brief's "both throw `over_limits` on over-limit input"
  does not match the frozen `parseScene` behaviour; the test asserts identical silent cutting instead, and keeps a
  separate check that `serializeScene` still throws `over_limits`.)
- An options argument. `parseScene` takes no options and `sceneFrom` must mirror it exactly to guarantee no drift;
  no option is needed to produce the same scene, and a later option would itself be additive. `sceneFrom(obj)` only.

## Acceptance criteria
- [ ] `sceneFrom` is a public export; `parseScene(text)` is `sceneFrom(JSON.parse(text))` (BOM/tolerant steps, if
  any, stay in `parseScene` — currently only the `JSON.parse` + `bad_file` catch).
- [ ] `sceneFrom(obj)` deep-equals `parseScene(JSON.stringify(obj))` for every representative input (unit test).
- [ ] `parseScene`, `serializeScene` and `mergeScenes` keep their exact behaviour and signatures; `serializeScene`
  still throws `over_limits` (with `limit`) for an over-limit scene; all existing scene tests stay green.
- [ ] ARCHITECTURE documents `sceneFrom` in the embedder contract.
- [ ] `npm test` + `npm run test:e2e` green; Semgrep p/default clean; record/guard/githooks scripts pass; portable
  build OK.

## Plan
1. Export the existing private `sceneFrom(data)` (add `export`, widen its doc comment to the embedder-facing
   contract). No change to `parseScene`'s body (it already delegates) or to `parseLibrary`'s internal use.
2. Add the equality unit test in `tests/scene.test.mjs` (deterministic: every element carries an explicit `id` and
   `seed` so no `newId`/`newSeed` fires, and hostile prototype-key inputs are built so the keys are own
   properties, matching `JSON.parse`).
3. Document `sceneFrom` in `docs/ARCHITECTURE.md` (embedder contract bullet).
4. Verify (`npm test`, `npm run test:e2e`, Semgrep, record/guard/githooks scripts, portable build) and close.

## Security impact
None (no new entry point). `sceneFrom` runs the **same** validation `parseScene` already runs, on an object the
embedder has already parsed; the "Snowlog embedding — Scene object" entry point and its untrusted-input handling
are unchanged. If anything it narrows exposure: an embedder that previously validated a parsed object by
re-stringifying it for `parseScene` can now call `sceneFrom` directly with the identical cleaning. THREAT_MODEL's
XSS row ("for scenes an embedder passes without `parseScene`") is unaffected — `sceneFrom` is a `parseScene`-grade
validation path, not a bypass.

## Risks and open questions
- None material. The only behaviour risk — drift between the object path and the text path — is prevented by
  construction (`parseScene` calls `sceneFrom`) and pinned by the equality test.

---

## Result
<!-- Filled in with /close-phase. -->
- **What was done:**
- **How it was tested:**
- **What was left out and why:**
- **Lessons learned:**
- **PR:** #
