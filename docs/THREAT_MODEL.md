# Threat model

> What we protect, from whom, where the attacks come in and what stops them. `security-reviewer` checks each
> change against it. A threat without a control is a risk and also goes in [RISKS.md](RISKS.md).

Last reviewed: 2026-12-21 (P35: no new entry point, dependency or network access; PDF export (site code) reads the
already-validated in-memory scene and writes a file as before, and now bounds its own memory — it renders one page
at a time, frees each page's full-resolution bitmap before the next and caps pages (500, the slide cap) and total
JPEG bytes (128 MiB), so the "Denial of service with huge files" row's "at most 500 slides" bound is reinforced,
not changed, and an attacker-supplied drawing cannot drive the tab to OOM through the PDF path. P34: no new entry
point, dependency or network access; `sceneFrom(obj)` runs the exact
same validation `parseScene` already runs, on an object the embedder has already parsed — the "Snowlog embedding —
Scene object" entry point and its untrusted-input handling are unchanged, and the XSS row's "scenes an embedder
passes without `parseScene`" note is unaffected because `sceneFrom` is a `parseScene`-grade validation path, not a
bypass. P33: no new entry point, dependency or network access; it tightens an existing control
— a locked element is now a true editor-wide invariant enforced at one mutation boundary (`enforceLock`), which
only reduces what a locked element is exposed to and adds no untrusted-data path. P32: no new entry point,
dependency or network access; the accessible elements list
renders the in-memory scene's already-validated text and English UI strings with `textContent`, adding no
untrusted-data or markup path — it touches the "Script injection through drawing text" row only in showing the
same validated text in one more place, still as text. P31: no new entry point; the big-picture decode now
enforces the pixel ceiling the denial-of-service row already describes; the engine i18n seam substitutes only UI
strings via `textContent`)

## What we protect (assets)
| Asset | Why it matters | Sensitive? |
|---|---|---|
| The user's drawings | They can hold private or work information (architecture, plans) | Yes |
| The engine's integrity | Snowlog copies it into an end-to-end encrypted notes app; a bug or injected code there could reach decrypted notes | Yes |
| The user's computer (desktop app) | The app runs locally | Yes |
| The owner's repository and releases | A compromised workflow or dependency could ship malicious builds | Yes |

## Who could attack (actors)
- Someone who sends the user a crafted `.sketch` or `.excalidraw` file.
- Another page on the same origin (`bendi.dev`, where bsketch is served under `/bsketch/`), if it were compromised.
- A malicious or compromised GitHub Action, Rust crate or npm tool used in CI or the desktop build.
- An AI agent working on the repo, misled by prompt injection (issues, web pages, files it reads).

## Where attacks come in (entry points and trust boundaries)
| Entry point | Who can reach it | Data it receives | Authenticated? |
|---|---|---|---|
| Open file / drag and drop | Anyone who gets a file to the user | JSON drawing | No |
| Browser storage: IndexedDB `bsketch` (or `sketch.drawing.<id>` without it; `sketch.current` from older versions) | Scripts on the same origin (`bendi.dev`: see R-006) | Each drawing's JSON, opened through `parseScene`; the library (`_library`), opened through `parseLibrary` | No |
| Browser storage (`sketch.drawings`) | Scripts on the same origin (`bendi.dev`: see R-006) | The list of drawings: ids checked against `[a-z0-9]{4,40}`, names cut to 80 characters, at most 500; an unknown open drawing falls back to the first | No |
| Pictures (insert, paste, drop) and library files | Anyone who gets a file to the user | Image files; `.bsketchlib` / `.excalidrawlib` JSON | No |
| Pasted or typed text, the clipboard | Anyone who gets text into the user's clipboard | Text turned into a diagram (`js/textdiagram.js`, with limits: 50,000 characters, 300 boxes, 600 arrows, 200 characters per label; no `eval`); bsketch clipboard JSON, opened through `parseScene` | No |
| Browser storage (`sketch.prefs`) | Scripts on the same origin (`bendi.dev`: see R-006) | The appearance (`system`, `light` or `dark`), the grid (`true`/`false`) and the language (`auto`, `en`, `es`, `ca`, `fr` or `pt`) | No |
| Snowlog embedding | Snowlog, with scenes decrypted from the user's vault | Scene object | Snowlog's session |
| Desktop webview | The page inside the app | — (no IPC exposed) | No |
| CI and desktop build | Workflows, actions, crates, `npx` tools | Code | GitHub permissions |

## Threats and controls
| Threat | Entry point | Control | How it is checked |
|---|---|---|---|
| Script injection through drawing text or attributes (XSS) | Files, storage, Snowlog | Texts rendered with `textContent` or escaped; colors and fields validated by `cleanElement`; every number in SVG markup forced to a number (for scenes an embedder passes without `parseScene`); no `innerHTML`; Trusted Types required | Unit test "opening: validates whatever comes from the file"; SAST |
| A picture used to run script or reach the network | Files, pictures, library | Only base64 `data:` URLs of PNG, JPEG, GIF or WebP are kept (no SVG, no remote URL), each up to ~7.5 MB and ~45 MB per drawing; checked again before they go into SVG markup; CSP `img-src 'self' data: blob:` | Unit tests "images: …"; fuzz tests |
| Data exfiltration from a malicious file or injected code | Files, any script | CSP `connect-src 'none'` (site and portable), `default-src 'none'`, no third-party scripts | CSP in `index.html` and the portable build; e2e checks no request leaves |
| Denial of service with huge files | Files, library, text to diagram | Limits: files up to 100 MB, 20,000 elements, 5,000 points, 10,000 characters per text, clamped sizes, cut before anything is built from them (Excalidraw points, library items); coordinates within ±1e6; repeated element ids given new ones; a new picture (insert, paste, drop) over 50 megapixels by its header refused before decoding, and one whose header gives no size never decoded; decoding bounded by pixels: a decode starts only while the decoded and decoding pictures total at most 2 × 2^27 pixels and it fits within that, except a picture already in a file over 50 megapixels, which starts only while no other such decode is under way and the total is within 2 × 2^27 (so the total can pass that by that one picture), and no picture is ever decoded, on screen or in an export, whose header claims more than 2 × 2^27 pixels or a side over 32,768 (a grey box: a small, very compressible file could claim 30000 × 30000); the least recently painted go past 2^27 pixels or 300 pictures, except those painted in the last 5 s; an export decodes one picture at a time outside that and lets it go once painted; on the page as SVG (library thumbnails, an embedder's previews) pictures over 50 megapixels are left out; the undo history bounded by size; at most 2,000 hachure lines per shape and 300,000 per drawing; elbow routing with a shared work budget per drawing; at most 500 slides; a library's pictures checked once and within one drawing's limit; text-to-diagram parsing in linear time; long words split by halving. A drawing that still makes the page crash while being shown isn't opened again on the next start | Unit tests "security: …", "a file full of giant cross-hatched shapes…", "hostile files: …", `tests/audit.test.mjs` (with "pictures: a size past the ceiling or the side limit is never decoded…"); e2e "a drawing that stopped the page…", "pictures: sizes read from the headers…", "a picture over 50 megapixels already in a drawing…"; fuzz |
| Lost work: a drawing cut on reopening, a failed save, two tabs writing one drawing | Editor, browser storage | A change that would pass the format's limits is undone with a notice and `serializeScene` refuses one; a failed save keeps the change and the drawing open; a save writes only over what the tab read (`swap`, one IndexedDB transaction), else a conflict copy | `tests/audit.test.mjs`; e2e "the format's limits…", "a save that fails…", "two tabs on the same drawing…" |
| Malformed exports (SVG that won't open) | Files, typed text | Control characters, lone surrogates and U+FFFE/U+FFFF dropped from texts, names and notes on opening and again when escaping for SVG | Unit test "hostile files: …" |
| Page escaping the desktop app | Desktop webview | No commands, plugins or global Tauri API exposed; the page's own CSP (the portable file's: `default-src 'none'`, `connect-src 'none'`, script by hash, Trusted Types) is the app's CSP (`"csp": null` in `tauri.conf.json`, so Tauri doesn't rewrite the HTML) | `desktop/src-tauri` review; WebDriver smoke test; the portable walkthrough checks that CSP and that a request is refused |
| Leaked secrets | Repo | No secrets needed; Gitleaks in pre-commit and CI | Secrets job |
| Vulnerable or malicious dependency | CI, desktop build | Actions pinned by SHA; Tauri CLI pinned; Dependabot with a 7-day cooldown | Dependencies job; Dependabot |
| Agent misled by prompt injection | Agent sessions | Guard hook, sandbox, owner-only guardrails, git hooks | Template hook tests in CI |

## Out of scope
- Signing the desktop executables until P24 is done (see R-001 in [RISKS.md](RISKS.md)).
- Protecting a drawing left in browser storage on a shared computer: the browser's own profile protection applies.
