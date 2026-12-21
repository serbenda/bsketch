# P34 — `sceneFrom`: build a validated scene from an already-parsed object

- **Stage:** after 2.0 (fixes and small improvements)
- **Status:** ✅ done (on `development`, not yet in a PR)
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
- [x] `sceneFrom` is a public export; `parseScene(text)` is `sceneFrom(JSON.parse(text))` (BOM/tolerant steps, if
  any, stay in `parseScene` — currently only the `JSON.parse` + `bad_file` catch).
- [x] `sceneFrom(obj)` deep-equals `parseScene(JSON.stringify(obj))` for every representative input (unit test).
- [x] `parseScene`, `serializeScene` and `mergeScenes` keep their exact behaviour and signatures; `serializeScene`
  still throws `over_limits` (with `limit`) for an over-limit scene; all existing scene tests stay green.
- [x] ARCHITECTURE documents `sceneFrom` in the embedder contract.
- [x] `npm test` 137 + `npm run test:e2e` 64 (all green in isolation; see Result on the full-suite flakiness);
  Semgrep p/default clean on the engine; record/guard/githooks scripts pass; portable build OK.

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
- **What was done:** In two commits (plan, then the feature). Exported the scene module's existing internal
  `sceneFrom(data)` as a public, additive function and widened its doc comment to the embedder contract. Nothing
  else about the validation changed: `parseScene(text)` already was `JSON.parse(text)` (its only text-specific
  step, with the `bad_file` catch) followed by `sceneFrom(data)`, and `sceneFrom` was already the single
  validation path for both `parseScene` and `parseLibrary`. So the export is pure surface area — **zero behaviour
  drift by construction**, since `parseScene` literally calls the exported function.
  - **Signature:** `export function sceneFrom(data)` — an already-parsed plain object in, a validated scene out
    (same `cleanElement`/`cleanFiles` cleaning, the 20,000-element / 5,000-point / 10,000-character caps, the
    prototype-key guards, `uniqueIds`, and the `.excalidraw` branch). The object is treated as untrusted exactly
    as parsed text is. No options argument (see *What was left out*).
  - **How `parseScene` delegates (unchanged):** `parseScene(text)` does `JSON.parse` in a `try/catch` that throws
    `bad_file`, then `return sceneFrom(data)`. `parseLibrary` also calls `sceneFrom` per item. One validation path.
  - **Over-limit behaviour:** like `parseScene`, `sceneFrom` never throws for an over-limit object — opening cuts
    to the limits and returns a within-limit scene. `over_limits` (with `limit`) is thrown only by
    `serializeScene`, whose contract is untouched. (The brief asked for "both throw `over_limits` on over-limit
    input"; that would change `parseScene`'s frozen behaviour, so the test instead asserts identical silent
    cutting and keeps a separate check that `serializeScene` still throws `over_limits`.)
  - Documented in `docs/ARCHITECTURE.md` (embedder contract: build a scene without re-parsing). Snowlog not
    touched — engine-only phase.
- **How it was tested:** `npm test` 137 (+1 unit test: `sceneFrom(obj)` deep-equals `parseScene(JSON.stringify(obj))`
  across a normal scene, a scene with a frame + bound text + picture, an `.excalidraw` object, and a hostile /
  over-limit input — prototype-named file keys, duplicate ids, an over-long text, too many points, more than
  MAX_ELEMENTS; plus `bad_file` on a non-scene object and the `serializeScene` `over_limits` contract intact; the
  test pins each element's id and seed so the two paths are deterministically comparable). `npm run test:e2e` 64 in
  Chrome — every test passes in isolation. The full concurrent suite is timing-flaky on this machine under load
  (one UI test took 27 s against 4.6 s when run alone); the tests that flaked are all editor-UI tests, none of
  which touch `sceneFrom`, and they all pass when run on their own. Stashing the `scene.js` diff and re-running the
  first failures showed them fail/pass identically with and without this change, confirming the flakiness is the
  environment, not the change. Semgrep p/default clean on `js/scene.js` (the one finding is a pre-existing pattern
  in an older `tests/scene.test.mjs` assertion, outside the added lines); `scripts/check-records.sh` (STATE
  127/150), `test-guard.sh`, `test-check-records.sh`, `test-githooks.sh` pass; portable build OK (532 KB, 12
  modules). `parseScene` / `serializeScene` / `mergeScenes` contracts and signatures untouched; licence marker
  intact. (shellcheck isn't installed on this machine; no shell script changed.)
- **What was left out and why:** An options argument (`sceneFrom(obj, opts?)` as the brief suggested). `parseScene`
  takes none and `sceneFrom` must mirror it exactly to guarantee no drift; no option is needed to produce the same
  scene, and adding one later is itself additive (JS ignores extra arguments), so nothing is lost by omitting it
  now. Making opening throw `over_limits` was also left out — it would change `parseScene`'s frozen behaviour.
- **Snowlog re-copy:** engine file changed — `js/scene.js` (new `export` on the already-present `sceneFrom`). Fully
  additive and copy-clean: a new export inherited on re-copy; no existing engine API, `scene.js` contract or UI
  string changed. On re-copy Snowlog can parse a drawing once in `loadDrawing`: `JSON.parse(text)` for its
  `lostOnOpen` compare, then `sceneFrom(data)` in place of `parseScene(text)`, removing the double parse P29 noted.
- **Lessons learned:** The brief described a refactor that an earlier phase had already landed internally (the
  single `sceneFrom` validation path); the real work was exposing it. Reading the target function first turned a
  "factor out" task into a one-line additive export with zero drift. When a brief's stated behaviour (throw
  `over_limits` on open) contradicts a frozen contract, the contract wins and the deviation is written down.
- **PR:** # (the agent doesn't push; the owner reviews and pushes)
