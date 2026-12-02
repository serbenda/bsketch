# bsketch status

> **Single source of truth for status.** Claude reads it at the start of every session (`/status`) and updates it when closing a phase (`/close-phase`).
> At most **150 lines**: replace what is outdated instead of piling up, and **link** documents instead of copying them.

Last updated: 2026-12-02

## Where we are
- **Mode:** full
- **Current stage:** S8 — 2.0.0: the version PR is open (see [ROADMAP](ROADMAP.md))
- **Phase in progress:** [P25](phases/P25-audits.md) and [P27](phases/P27-format-freeze.md) (agent parts done, owner's parts open); [P24](phases/P24-signed-apps.md) waiting for the owner
- **Environment:** https://bsketch.bendi.dev/ (GitHub Pages, published by the Pages workflow on `main`), the portable file, and the desktop builds attached to each release
- **Working branch:** `development`

## Current work
- S8 started: [P27](phases/P27-format-freeze.md)'s agent part done (format frozen and tested); [P26](phases/P26-in-app-help.md) done (help inside the app); [P25](phases/P25-audits.md)'s agent part done (security, fuzz, accessibility, performance; owner: screen reader and R-006). P24 needs the owner's Apple and Windows signing accounts; P19 is the owner's device checklist.

## Recently done
- [P24](phases/P24-signed-apps.md): plan written, waiting for the owner's signing accounts (or a decision to ship unsigned).
- [P25](phases/P25-audits.md) (agent part): 7 security findings fixed (1 High), R-006 recorded; axe-core clean; 10,000 elements within budget.
- [P26](phases/P26-in-app-help.md): help inside the app.
- [P27](phases/P27-format-freeze.md) (agent part): `docs/FORMAT.md`, a file from each release in the tests, `SUPPORT.md`, ADR 0007.
- **v1.5.0 released** (2026-11-21), tag on the built commit `215e4b7`, with signed provenance (S7: P21, P22, P23; version in PR #29).
- [P23](phases/P23-smart-connectors.md): elbow connectors that go around shapes.
- [P22](phases/P22-pdf-export.md): PDF with one frame per page.
- [P21](phases/P21-speaker-notes.md): speaker notes and a timer.
- **v1.4.0 released** (2026-11-21), tag on the built commit `f9b95d6`, with signed provenance; Snowlog's update merged (serbenda/snowlog#9).
- [P20](phases/P20-languages.md): Catalan, French and Portuguese.
- [P18](phases/P18-snowlog-library-templates.md): library and templates in Snowlog.
- **v1.3.0 released** (2026-11-20), tag on the built commit `fe1613f`, with signed provenance.
- [P17](phases/P17-snowlog-engine-1-3.md): Snowlog on the 1.3 engine.
- [P16](phases/P16-bend-arrows.md): curve an arrow by hand.
- [P15](phases/P15-presentation.md): presentation mode with a laser pointer.
- [P14](phases/P14-frame-clipping.md): frames clip what lies on them.
- **v1.2.0 released** (2026-11-20) with the three executables and their signed provenance; Snowlog has the new engine
  (serbenda/snowlog#8).
- [P13](phases/P13-lock-search-styles.md): lock, search (Ctrl+F), dotted lines, cross-hatch, round corners.
- [P12](phases/P12-excalidraw-export-snowlog.md): export to `.excalidraw`; Snowlog with the new engine.
- [P11](phases/P11-animated-arrows.md): animated flow arrows, on screen and in the exported SVG.
- [P09](phases/P09-text-to-diagram.md) and [P10](phases/P10-quick-diagrams.md) merged (PR #22).
- [P10](phases/P10-quick-diagrams.md): Ctrl+arrow keys chain the next shape; five templates.
- [P09](phases/P09-text-to-diagram.md): text to diagram (list, Mermaid, arrows), offline; copy and paste between tabs.
- **v1.1.0 released** (2026-11-20) with the three executables and their signed provenance; proprietary license
  ([ADR 0006](decisions/0006-proprietary-license.md)); the 1.0.0 release and tag withdrawn; AI crawlers kept out of
  `/bsketch/` by bendi.dev's robots.txt.
- OpenSSF Scorecard running on `main` (5.5/10 on its first run; badge in the README).
- [P08](phases/P08-like-excalidraw.md): P07 reviewed, fuzz tests, drawings in IndexedDB, pictures, frames, a library.
- **v1.0.0 released** (2026-11-19) with the three executables ([P02](phases/P02-owner-tests-and-release.md)).
- [P07](phases/P07-everyday-use.md): several drawings, elbow and curved arrows, export only the selection, the
  grid on resize and rotation, the interface in Spanish.
- project-template 1.0.1 synced (the security audit's High finding fixed), PR #15.
- GitHub hardened (2026-11-19): rulesets on main, development and tags; secret scanning and push protection;
  Dependabot alerts; private vulnerability reporting; Pages from the workflow; actions restricted and SHA-pinned;
  editorconfig-checker pinned in CI. Security audit fixes in the engine (PR #13).
- [P06](phases/P06-text-fonts.md): text fonts (Hand, Normal, Code), PR #11.
- Renamed to **bsketch** with an SB logo ([ADR 0005](decisions/0005-rename-to-bsketch.md)); the repository is
  `serbenda/bsketch` and the site `/bsketch/`.
- [P05](phases/P05-everyday-comfort.md): ask before opening, Ctrl+S/Ctrl+O, copy as PNG, arrowheads.
- [P04](phases/P04-grid-and-snapping.md): the grid (G or the menu), with snapping for new shapes and moves.
- [P03](phases/P03-options-menu.md): the ☰ side menu (files, export, appearance, canvas background).
- Fixes from a code review: big PNG export, arrows kept when aligning, Enter on buttons, undo steps, pinch while
  drawing, attached-element caching, the service worker's offline page, `Cargo.lock` committed (see WORKLOG).
- [P01](phases/P01-adopt-project-template.md): the template's guardrails and docs, everything in English (PR #5).
- New logo (a hand-drawn "s" on night blue), a README banner and the README rewritten for visitors.
- Portable single-file version and Tauri desktop builds for Windows, macOS and Linux (PR #5).
- Keyboard use, smoother large drawings and `mergeScenes` for Snowlog (PR #4).
- Text inside shapes, attached arrows, rotation, groups, alignment, offline use (PR #3).

## Next
1. P19: the agent ran the device checks (Firefox, WebKit, an emulated iPhone, the macOS app: all pass, see P02); left
   to the owner: Windows, a real phone, a screen reader.
2. Owner: P24 signing accounts (or an ADR to ship unsigned), the R-006 decision, P25's screen-reader check; then
   v2.0.0 (P27).

## Blocked / awaiting decision
- P24: the owner's signing accounts, or a decision to ship unsigned.
- R-006: an own subdomain for bsketch (the owner).

## Open risks
- R-001 unsigned executables, R-002 untested browsers and devices, R-003 AppImage's bundled WebKit,
  R-004 Snowlog's copy drifting (mitigated), R-006 the origin shared with bendi.dev. Details in [RISKS.md](RISKS.md).

## How to run it
See [SETUP.md](SETUP.md). To run and verify: see its *Daily use* and *Verify* sections.
