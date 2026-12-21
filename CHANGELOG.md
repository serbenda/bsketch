# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioned with [SemVer](https://semver.org/).

## [Unreleased]
### Added
- **A pen while presenting**, next to the laser pointer: draw on the slide with a finger, a tablet's stylus or the
  mouse (P), and the ink stays until you clear it (C) or the presentation ends. Each slide keeps its own; nothing goes
  into the drawing. With a stylus, the hand resting on the screen doesn't draw. L goes back to the laser.
- **A save-state indicator** in the header (Saving / Saved / Not saved / Saved as a copy / Session only) that clears
  only on a successful write, and a persistent banner when the browser gives the app only in-memory storage, so a
  lost toast never leaves you thinking work was saved ([P31](docs/phases/P31-release-readiness.md)).
- For embedders (Snowlog): the editor's UI can be localised by passing `createEditor` a translator function or an
  English→translation string map ([P31](docs/phases/P31-release-readiness.md)).
- For embedders (Snowlog): `sceneFrom(obj)` builds a validated scene from an already-parsed object, with the exact
  same validation as `parseScene` (which is now `JSON.parse` + `sceneFrom`), so an embedder that already parsed the
  JSON can avoid parsing it twice ([P34](docs/phases/P34-scene-from-object.md)).
- **A screen reader can now inspect and navigate the drawing**: an off-screen, labelled list of its elements —
  each named by its type, its text and its frame or group — kept in sync with the drawing and the selection, with
  the arrow keys moving through it and moving the selection to the element you reach
  ([P32](docs/phases/P32-accessible-scene-model.md)).

### Changed
- **All nine languages are reachable in the menu** (Português, Deutsch, Italiano, 简体中文 and 日本語 were hidden
  before) ([P31](docs/phases/P31-release-readiness.md)).
- **Clearing the pen on a slide is now reversible** — press C again to bring the drawing back — and the pen says
  when a slide is full; removing a library item asks first.
- **On a phone**: comfortable tool targets with the selected tool's name shown, the presentation bar no longer
  clipped at narrow widths, and layout that keeps clear of a notch or home indicator.
- **Accessibility**: the tools toolbar is one tab stop with arrow-key navigation; undo/redo disable at the ends of
  history; presentation controls and input borders meet contrast; closing a dialog returns focus to the control
  that opened it.
- The service worker serves the stored app at once (cache-first), checking the network only for the page, so a slow
  or captive link no longer delays start-up.
- The export menu says which options apply to PNG and SVG only (PDF always exports every frame on a solid
  background).

### Fixed
- **Exporting a big drawing to PDF no longer freezes the tab**: the pages are made one at a time, a dialog shows
  "page N of M" with a Cancel button, and a drawing whose pages would need too much memory now says so instead of
  hanging. A normal PDF is exactly the same as before ([P35](docs/phases/P35-pdf-export-memory.md)).
- **A locked element now stays truly locked, however you reach it**: it is never moved, resized, rotated, bent,
  re-bound, restyled, re-grouped, reordered or deleted — including when it rides in through a selected group, when
  a connector attached to it moves or is deleted, and when it is the only thing left selected after a delete
  (which no longer exposes its handles or lets Enter edit it). A connector you locked keeps its shape even when the
  shape it points to moves ([P33](docs/phases/P33-enforce-element-lock.md)).
- **Nothing is cut when a drawing opens again**: a change that would pass what a drawing can hold (20,000 elements,
  5,000 points per line, 10,000 characters per text, 500 pictures or 60 MB of pictures) is not done, and a notice
  says so; before, it was saved and silently cut the next time the drawing opened. Importing a library no longer
  drops the oldest items to make room ([P30](docs/phases/P30-audit-fixes.md)).
- **A save that fails keeps your change**: if the browser's storage refuses it, bsketch says so, stays on the
  drawing (use "Save" to download it) and tries again; it no longer switches to another drawing and loses it.
- **Two tabs on the same drawing never overwrite each other**: if another tab changed it, your version is kept as
  "… (conflict copy)" in the list of drawings.
- A file whose elements repeat an id opens with the repeats given new ids, so deleting one no longer deletes another.
- The service worker finishes keeping each file before it stops, so an offline start gets the latest one.
- A picture over 50 megapixels already in a drawing shows again (on screen one such picture is decoded at a time);
  only new ones are refused.
- Two tabs that save the same change no longer make a conflict copy, and in browsers without IndexedDB two tabs'
  saves of one drawing take turns (a Web Lock), so neither can pass the other's check.
- For embedders (Snowlog): `serializeScene` throws `over_limits` for a scene past the format's limits, so catch it
  like a failed save; `mergeScenes` of two scenes that fit never gives one that doesn't: if their union would pass a
  limit, the result is mine alone with `conflict: true` and `limit`, and the other version is kept like a conflict.

### Security
- Less memory for a hostile or huge file: Excalidraw points and library items are cut before they are read; the undo
  history is bounded by size; a picture's size is read from its header (a JPEG's as the browser reads it) and a new
  one over 50 megapixels is refused before decoding; decodes start only within a hard pixel ceiling, and a picture whose header claims more than that ceiling
  is never decoded (a grey box), exports decode
  one picture at a time, and an editor that closes forgets its pictures.
- A picture over 50 megapixels can no longer push the decoded-picture cache over its memory ceiling when the cache
  is already near full ([P31](docs/phases/P31-release-readiness.md)).

## [2.0.0] - 2026-12-02
### Added
- **Chinese (simplified) and Japanese**: the whole interface, the help and the templates. Their text wraps inside
  shapes between characters (they don't use spaces), and system fonts with their characters follow the handwriting
  one.
- **German and Italian**: the whole interface, the help and the templates.
- **Help inside the app** (☰ menu or **?**): a short guide and every keyboard shortcut, in each language, offline.
- **The `.sketch` format is frozen** ([docs/FORMAT.md](docs/FORMAT.md)): every file saved by 1.0.0 or later opens in
  every later version, tested with a file saved by each release; [SUPPORT.md](SUPPORT.md) says which versions get fixes.

### Changed
- **Its own address: https://bsketch.bendi.dev** (bendi.dev/bsketch and the GitHub Pages address redirect to it), so
  no other page of the site shares the drawings kept in the browser.

### Removed
- **Catalan** is no longer offered: the languages are English, Spanish, French and Portuguese, with German and
  Italian, then Chinese and Japanese, planned. A Catalan browser gets its next language.

### Security
- Audits before 2.0 ([P25](docs/phases/P25-audits.md)): a hostile file can no longer use up the page's memory or
  freeze it (a hachure budget per drawing, elbow routing with a budget, at most 500 slides, libraries that share
  their pictures, linear-time text to diagram, files up to 100 MB); a drawing that stops the page isn't opened again
  on the next start; exported SVG stays well-formed whatever the text.
- Desktop app: Rust dependencies updated for new advisories (`url`, `cookie`).

## [1.5.0] - 2026-11-21
### Added
- **PDF export** (☰ menu): one page per frame, in the presentation's order (or the whole drawing on one page),
  made in the browser with no library.
- **Speaker notes and a timer:** a selected frame shows a panel with its name and speaker notes; while presenting,
  N shows or hides the current slide's notes (only for you), and the bar shows the time since the start.
- **Smarter elbow arrows:** attached to shapes, they leave from the middle of the facing side and go around the
  shapes in their way, with right angles only; they re-route as the drawing changes, on screen and in every export.


## [1.4.0] - 2026-11-21
### Added
- **Catalan, French and Portuguese**, chosen in the ☰ menu or taken from the browser; the templates too.
- In [Snowlog](https://github.com/serbenda/snowlog), which embeds bsketch's editor: the 1.3 engine, the library
  (encrypted in the vault) and the templates (serbenda/snowlog#9).

### Fixed
- Icon buttons (undo, redo, closing the search or the presentation…) are now named in the interface's language for
  screen readers too.


## [1.3.0] - 2026-11-20
### Added
- **Presentation mode** (Shift+P or the bottom bar): full screen, the frames one by one in reading order (or the
  whole drawing), each filling the screen without its border; arrow keys, Space, PageUp/PageDown, Home and End move
  through them; a **laser pointer** leaves a fading red trail and changes nothing; Escape puts everything back.
- **Curve an arrow by hand:** a selected arrow or line has a handle in its middle; drag it and the curve passes
  through the pointer, to either side; back near the line it is straight again.

### Changed
- **Frames clip what lies on them**, on screen and in PNG and SVG: an element belongs to the frame its centre is on
  (the smallest, when frames nest), and is cut at its border. Moving a frame carries what belongs to it, also when it
  sticks out.

## [1.2.0] - 2026-11-20
### Added
- **Text to diagram, offline and without AI:** an indented list, a Mermaid flowchart (shapes, labels, dashed and bold
  edges, chains, `&` lists, subgraphs as frames) or `A -> B` lines become a laid-out, hand-drawn diagram. From the ☰
  menu ("Text to diagram…", with examples and a live count) or by pasting the text on the canvas. Nothing is sent
  anywhere.
- Pasting plain text on the canvas writes it as a text.
- **Chain the next shape:** with a shape selected, Ctrl+arrow keys (Cmd on a Mac) add the same shape on that side,
  joined by an arrow, ready to write in; a taken place is skipped.
- **Lock** (Ctrl+Shift+L or the panel): locked elements can't be selected, moved or erased until "Unlock all".
- **Search** (Ctrl+F): finds texts and frame titles, without minding case or accents, and goes through them.
- **More styles:** dotted lines, a cross-hatch fill and round corners for rectangles (also to and from Excalidraw).
- **Export to Excalidraw** (☰ menu, `.excalidraw`): shapes, texts, fonts, attached arrows, groups, frames and
  pictures go across, so drawings move freely between both.
- **Animated arrows:** a Flow choice (Still or Animated) for arrows and lines; their dashes move in their
  direction on screen and in the exported SVG (with SVG's own animation, offline), and stay still for people who ask
  for reduced motion.
- **Templates** in the ☰ menu: flowchart, decision, architecture, mind map and org chart, each as a new drawing, in
  the interface's language.
- **Copy and paste between tabs:** a copied selection also goes to the system clipboard, so another tab (or another
  bsketch window) can paste it; what is pasted is checked like a file.

### Fixed
- Switching, creating, opening or deleting a drawing locks the canvas until the next one is in place, so nothing done
  in that moment goes to the wrong drawing.

### Security
- Picture names read from a file can never reach an object's prototype (`__proto__`, `constructor`, `prototype` are
  refused).

## [1.1.0] - 2026-11-20
### License
- **All rights reserved:** from this version on, bsketch is proprietary. The code can be viewed, and the
  official site and releases used for personal evaluation; anything else needs the author's written permission, and
  no use by AI or automated tools is allowed ([LICENSE](LICENSE), [ADR 0006](docs/decisions/0006-proprietary-license.md)).
  The 1.0.0 release has been withdrawn.

### Added
- **Pictures:** insert a PNG, JPEG, GIF or WebP from the toolbar (or the **I** key), paste it, or drop it on the
  canvas. It is kept with the drawing (saved in `.sketch` files, read from `.excalidraw` ones), keeps its proportions
  when resized (Shift stretches it), and arrows attach to it. Very big pictures are scaled down when inserted.
- **Frames** (the **F** key): a titled area to group part of a drawing. What is inside moves with it; a double click
  renames it. With "Only the selection", exporting a selected frame gives exactly its area.
- **Library** (Shift+L): keep a selection to use it again in any drawing, import and export libraries (also
  Excalidraw's `.excalidrawlib`).

### Changed
- Drawings are kept in the browser's IndexedDB, with far more room than before; drawings kept by older versions
  move there on their own the first time.

### Fixed
- Drawing right after switching, creating or deleting a drawing no longer gets lost while the next one loads.
- Two tabs open at once no longer undo each other's list of drawings, and a broken list in storage keeps its
  drawings (any drawing left out of it comes back as "Recovered").
- Opening a file with odd values (for example objects where numbers or texts should be) is refused instead of
  stopping the page; an attached arrow far away keeps its place after saving and opening it again.

### Security
- Pictures are only data: URLs of PNG, JPEG, GIF or WebP, up to about 7.5 MB each and 45 MB per drawing (no SVG,
  no remote addresses), checked again before they go into an SVG export.
- Fuzz tests check opening files, the drawings list, preferences and languages against random and hostile input.

## [1.0.0] - 2026-11-19
### Changed
- Opening a file (menu, Ctrl+O or dropping it) now opens it as a new drawing, so the one open is never lost; a
  saved file takes the drawing's name.
- The interface's accent colour is now a blue taken from the logo (`#3451b2`, `#9db2ff` in dark), with more
  contrast than the old purple (7:1); the active tool's icon is dark on the dark theme's light accent, and the
  installed app's title bar is the logo's night blue.
- The zoom percentage button is big enough to tap (32 px).
- **The name is now bsketch**, with a hand-drawn **SB** logo: the site, the installed app, the portable file
  (`bsketch-portable.html`), the desktop app and the README. The repository moves to `serbenda/bsketch` and the site
  to `/bsketch/`. The `.sketch` format and drawings already saved in the browser are unchanged
  ([ADR 0005](docs/decisions/0005-rename-to-bsketch.md)).
- New logo: a hand-drawn "s" on night blue, for the site, the installed app and the desktop builds. The README
  opens with a banner and a screenshot.
- The project now follows [project-template](https://github.com/serbenda/project-template) 1.0.0: full mode with
  vision, state, worklog, roadmap, phases, decisions, architecture and threat model in `docs/`; the template's
  agents, commands, git hooks, Claude guard hook, CI jobs (secrets, authorship, hook tests, SAST, dependencies,
  records) and Dependabot entries.
- Everything is in English: the interface, the code and its comments, the tests, the documentation and the
  commit messages. Files renamed: `js/scene.js`, `js/stroke.js`, `js/render.js`, `css/styles.css`.
- The drawing in progress is now kept under `sketch.current` in the browser; a drawing kept by an older
  version (`sketch.actual`) is moved there the first time.

### Added
- **Several drawings** in this browser: the ☰ menu lists them; create, open, rename and delete them. The one open
  is still kept under `sketch.current`, so drawings saved by older versions become the first one.
- **Elbow and curved arrows** (and lines): a Route choice in the style panel; kept in `.sketch` files and read from
  Excalidraw's elbow arrows.
- **Export only the selection** to PNG or SVG (a toggle in the ☰ menu).
- **Grid when resizing and rotating:** resizes and dragged line ends land on the grid, and rotation goes in 15°
  steps while it is shown.
- **Spanish interface:** English or Spanish, chosen in the ☰ menu (Language) or taken from the browser.
- **Fonts for text:** Hand (the handwriting one, as before), Normal and Code, in the style panel. Normal and Code
  are the system's own fonts, so nothing more is downloaded.
- **Arrowheads:** at the end, the start, both ends or none, chosen in the style panel; kept in `.sketch` files and
  read from `.excalidraw` ones.
- **Copy as PNG** (☰ menu or Alt+Shift+C): the selection, or the whole drawing, ready to paste in a chat or a
  document.
- **Ctrl+S** saves and **Ctrl+O** opens a file (Cmd on a Mac).
- **Grid:** the **G** key or "Show grid" in the ☰ menu draws a light grid behind the drawing (on screen only, never
  exported). New shapes, lines, arrows and texts start and end on it, a moved selection lands with its corner on it,
  and arrow keys move one cell (Shift: 1 px). Remembered in this browser.
- **Side menu (☰):** the file actions (New, Open, Save, PNG, SVG, Portable) move from the header into a side menu,
  together with the options: **Appearance** (System, Light or Dark, whatever the system theme is, remembered in
  this browser), **Canvas background** (six light colours, saved with the drawing and undoable) and a
  **Transparent background** toggle for PNG and SVG exports.
- **Portable version:** `sketch-portable.html`, a single file with everything inside (the font too) that opens
  with a double click in any browser, with nothing to install and no connection. Downloaded with the site's
  "Portable" button and tested in CI opened from disk.
- **Desktop version with Tauri** for Windows (an `.exe` that opens without installing), macOS (an `.app` for
  Intel and Apple Silicon) and Linux (AppImage), built by the "Desktop" workflow. The app exposes no system
  command to the page.
- **Everything with the keyboard:** with a tool chosen, Enter creates the shape in the center; Tab and
  Shift+Tab go through the elements; Alt+arrow keys resize; `[` and `]` rotate 15°; Enter writes inside.
  Visible focus and a description of the shortcuts for screen readers.
- **Smoother large drawings:** each element's stroke is prepared once and reused, and only what is visible is
  painted. With 2,000 elements, panning at 100% went from 36 to 18 ms per frame (measured in CI).
- `mergeScenes`: three-way merge of two versions of a drawing, element by element (Snowlog uses it to join
  changes from two devices).
- **Handwriting font** (Caveat, OFL license) for texts, served from the site. Texts are measured with it.
- **Text inside shapes:** double-click (or Enter) on a rectangle, diamond or ellipse to write inside. Centered,
  wrapped to the shape's width, and it follows the shape when moved, resized or rotated.
- **Arrows attached to shapes:** an arrow that starts or ends on a shape stays on its outline and follows it.
  Its ends can be dragged to attach or detach them.
- **Rotate** shapes, texts and groups with the round handle (Shift: 15° steps).
- **Group and ungroup** (Ctrl+G, Ctrl+Shift+G), **align** (left, center, right, top, middle, bottom) and
  **distribute** with equal gaps.
- Opens **offline** (service worker) and can be installed as an app.
- A screen reader announces the selection.
- **Chrome walkthroughs** (`npm run test:e2e`, also in CI): attached arrows, text inside, rotation, undo,
  grouping, alignment, opening an `.excalidraw` file, opening offline and fitting on a phone.
- Opening `.excalidraw` files keeps bound text, attached arrows, groups and rotation.
- **Drawing whiteboard**, full screen, with no accounts and no network (the CSP forbids any connection):
  - Tools: select, pan, rectangle, diamond, ellipse, arrow, line, pencil, text and eraser, with one-key
    shortcuts (V, H, R, D, O, A, L, P, T, E).
  - Our own hand-drawn stroke (seeded wobble: each shape is always drawn the same), hachure or solid fill,
    stroke width, dashed lines and three levels of sloppiness.
  - Select by click or box, move, resize (Shift keeps the proportions), duplicate, copy and paste, bring to
    front or send to back, delete, undo and redo.
  - Zoom with Ctrl+wheel, with the buttons or by pinching on a phone; "Fit the whole drawing".
  - Open and save `.sketch` files (JSON), open `.excalidraw` files and export to PNG and SVG.
  - The drawing in progress is kept in the browser so it is not lost when the tab closes.
  - Light and dark themes (in dark mode the canvas is shown inverted, without changing the real colors or what
    is exported).
- The editor (`js/editor.js`) can be mounted in other pages: it never uses `innerHTML` and works with Trusted
  Types.
- Engine tests (`npm test`, no dependencies), also in CI.
- Initial structure from the earlier Spanish version of the template: Definition of Done, development → main
  flow, CI, CodeQL, Dependabot, GitHub Pages publishing and the setup script.

### Fixed
- Security audit: a small file with a giant filled shape, or with one very long word inside a shape, can no longer
  hang the page (coordinates are capped at ±1,000,000, the hachure fill has at most 2,000 lines, and long words are
  split by halving). The SVG export writes only numbers into numeric attributes, even for scenes an embedding
  app passes without validating them.
- Opening a file (menu, Ctrl+O or dropping it) over a drawing now asks first, as "New" does, instead of replacing it.
- Exporting a very big drawing to PNG no longer downloads a broken file: it is exported at a smaller scale so it
  fits what the browser allows, and if it still cannot be made the site says so.
- Aligning or distributing no longer detaches arrows from the shapes they are attached to.
- Enter and Space on a toolbar or panel button now press that button instead of acting on the canvas.
- Undo no longer keeps steps that changed nothing (a click on a handle, a text left as it was) and they no
  longer clear redo; dragging in the colour picker is a single undo step.
- Starting a pinch while drawing no longer leaves an empty shape behind; a third finger is ignored.
- Dragging a box in a drawing with many attached arrows and texts no longer recomputes all of them on every move.
- Texts measured before the handwriting font loaded are measured again once it does.
- The text box being written follows zoom and pan.
- A double click with the hand or the eraser no longer starts a text; the right mouse button no longer draws;
  Space held while the window loses focus no longer leaves the editor panning.
- Closing an embedded editor while writing keeps the text.
- The desktop build's Rust dependencies are pinned in `desktop/src-tauri/Cargo.lock`, so every build of a
  commit compiles the same versions.
- Offline, the site no longer opens as another page that was opened in the same tab before (such as the
  portable file).
