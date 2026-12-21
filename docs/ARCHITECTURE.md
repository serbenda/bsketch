# Architecture

> How it is built, from a bird's-eye view. Update it when a piece or a flow changes, not on every commit.
> The reasons behind each choice are in [decisions/](decisions/).

## Pieces

```mermaid
flowchart LR
  U[User] --> E[Editor<br/>js/editor.js]
  E --> S[Scene model<br/>js/scene.js]
  S --> K[Hand-drawn strokes<br/>js/stroke.js]
  E --> R[Renderer<br/>js/render.js]
  R --> K
  A[Site<br/>js/app.js] --> E
  A --> L[(Browser storage)]
  F[.sketch / .excalidraw files, libraries] --> A
  N[Snowlog] -. copies .-> E
```

| Piece | What it does | Technology | Folder |
|---|---|---|---|
| Stroke | Seeded wobbly paths (lines, ellipses, hachure, arrowheads) for canvas and SVG | Plain JS module | `js/stroke.js` |
| Scene | Elements and pure functions: measure, hit-test, move, resize, rotate, bindings, merge, open/save, `.excalidraw` import and export, libraries | Plain JS module | `js/scene.js` |
| Renderer | Scene → canvas, SVG text, SVG DOM nodes and PNG; text measuring and the handwriting font | Plain JS module | `js/render.js` |
| Editor | Toolbar, canvas, style panel, pointer and keyboard; mountable in any container; undo steps (`createHistory`) bounded by count and size, pictures included | Plain JS module, DOM only | `js/editor.js`, `css/sketch.css` |
| Site | Full-screen editor, side menu (drawings, open/save/export, appearance, canvas background, language), browser storage, service worker | HTML, CSS, JS | `index.html`, `js/app.js`, `js/drawings.js`, `js/store.js`, `js/prefs.js`, `js/i18n.js`, `css/styles.css`, `sw.js` |
| Text to diagram, templates | An indented list, a Mermaid flowchart or `A -> B` lines → shapes and arrows, offline; starter templates | Plain JS modules | `js/textdiagram.js`, `js/templates.js` |
| PDF export | Frames → PDF pages, made in the browser with no library | Plain JS module | `js/pdf.js` |
| Portable build | Everything in one HTML file with a no-network CSP | Node script | `scripts/build-portable.mjs` |
| Desktop app | A Tauri window that loads the portable file | Rust (Tauri 2) | `desktop/` |

## Data flow
- **In:** what the user draws, and files they open (`.sketch`, `.excalidraw`, libraries `.bsketchlib`/`.excalidrawlib`) or drop on the page: untrusted.
  `parseScene` validates every field (`cleanElement`) before anything uses it. The saved drawing in the browser
  (IndexedDB `bsketch`, one entry per drawing; the list of drawings in `localStorage`, `sketch.drawings`) goes through
  the same validation, and so do library items (`parseLibrary`). Pictures are data: URLs of a few image types, kept
  once per scene in `scene.files`. The site's preferences (`sketch.prefs`: appearance, grid, language) are read
  through `js/prefs.js`, which keeps only known values.
- **Through:** the editor keeps the scene in memory and passes immutable element objects to the renderer, which
  caches each element's strokes by object identity.
- **Out:** downloads (`.sketch`, `.excalidraw`, PNG, SVG, PDF), the clipboard (Copy as PNG) and the browser's storage. Nothing goes
  over the network. Nothing is written past the format's limits (`overLimits`; the editor undoes such a change). A save
  to the browser writes only over the text the tab read (`swap`); otherwise the tab's version becomes a conflict copy,
  and a save that fails keeps the change waiting.
- **Snowlog** mounts the editor and stores the scene's JSON encrypted; it uses `mergeScenes` to join changes
  from two devices. Contract for an embedder: `serializeScene` throws `over_limits` (with `limit`) for a scene past
  the format's limits, so it must be caught like a failed save; `mergeScenes` never returns such a scene from two
  that fit: when their union would pass a limit it returns mine alone, `conflict: true` and `limit`, and the
  other version is kept apart like any conflict.
  - **Building a scene without re-parsing:** `parseScene(text)` is `JSON.parse(text)` followed by `sceneFrom(obj)`;
    `sceneFrom` is the single validation path (both `parseScene` and `parseLibrary` go through it) and is exported,
    so an embedder that has already parsed the JSON (for its own needs, e.g. to report what opening cut) can call
    `sceneFrom(obj)` directly and avoid parsing twice. It runs the exact same validation and limit-cutting as
    `parseScene` — same `cleanElement`/`cleanFiles`, element/point/text/picture caps, prototype-key guards, unique
    ids and the `.excalidraw` branch — and treats the object as untrusted just as parsed text is. Like
    `parseScene` it never throws for an over-limit object (opening cuts to the limits and returns a within-limit
    scene); only `serializeScene` refuses an over-limit scene. It throws `bad_file` for an object that is not a
    `sketch` or `.excalidraw` drawing.
  - **Localising the editor (i18n seam):** `createEditor(container, { … t })` takes an optional `t`, either a
    translator function `(english) => translated` or a plain string map `{ english: translated, … }`. The editor's
    UI strings (tool names, help text, status, screen-reader labels) are written in English in the code and passed
    through `t`; a map falls back to the English text for any string it does not list. Omitting `t` keeps the UI in
    English — no behaviour change. The engine never inserts translated text as HTML (it builds the DOM with
    `textContent`), so a translation cannot inject markup. Snowlog passes its own `t`; the sketch site passes
    `translator(lang)` from `js/i18n.js`.
  - **Safe-area insets:** the editor's edge-anchored bars take `env(safe-area-inset-*)` only under the
    `sk-safe-area` class on the editor root. A full-viewport host adds it (the sketch site does,
    `editor.root.classList.add('sk-safe-area')`); an embedded editor that sits away from the screen edge leaves it
    off and keeps its plain offsets, so it is not over-padded.

## External sources
| Source | What it provides | License | If it fails… |
|---|---|---|---|
| Caveat font (subset, in `fonts/`) | Handwriting font | SIL OFL 1.1 | Falls back to the system's cursive fonts |

## Code conventions
- Everything in English: identifiers, comments, UI texts, tests and docs.
- No runtime dependencies and no build step for the site ([0002](decisions/0002-stack-static-site-no-dependencies.md)).
  Modules use only `import { … } from './x.js'` / `import * as X from './x.js'` and `export function|const|class`
  (the portable bundler's subset).
- Elements are never mutated in place: every change creates a new object (the bounds and stroke caches rely on it).
- The editor builds its DOM with `createElement` and `textContent`; never `innerHTML`. CSS classes use the `sk-` prefix.
- Anything read from a file or storage goes through `parseScene`/`cleanElement` first.
- Unit tests in `tests/*.test.mjs` (`node --test`), browser walkthroughs in `tests/e2e/` (Chrome over DevTools).
