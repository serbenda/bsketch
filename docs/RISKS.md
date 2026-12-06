# Risk register

> The bar for release is not "everything is coded" but "no High risks open".
> States: `OPEN` → `MITIGATED` (fixed and covered by tests) → `CLOSED` (validated in the real world).

| ID | Risk | Impact | Probability | State | Mitigation | Phase |
|---|---|---|---|---|---|---|
| R-001 | Unsigned desktop executables are blocked or flagged on company computers | Medium | High | ACCEPTED | The owner decided not to sign (2026-12-02): on company computers the portable HTML file is the way; it needs no signature | P24 |
| R-002 | Untested on Firefox, Safari and real phones: something may break there | Medium | Medium | MITIGATED | Firefox (Gecko), WebKit (Safari) and an emulated iPhone pass the device checks with Playwright (P19, 2026-12-02), and the macOS app by hand; a real phone and Windows: the owner | P19 |
| R-003 | The Linux AppImage bundles its own WebKitGTK, which doesn't update with the system | Medium | Medium | OPEN | Rebuild on every release; Dependabot keeps the Tauri crates current | — |
| R-004 | Snowlog's copy of the engine drifts from sketch | Low | Medium | MITIGATED | `scripts/update-sketch.mjs` in Snowlog copies a given commit; updated in Snowlog's own migration with the new file names | P01 |
| R-005 | The browser storage is the only copy of an unsaved drawing | Low | Medium | MITIGATED | "Save" downloads a `.sketch` file; the e2e checks the old storage key is migrated, not lost. Since P30: the page asks the browser for persistent storage and warns when it can only keep drawings in memory; a drawing that can't be read is shown read-only and never saved over; a copy saved to localStorage during a slow start comes back as "Recovered". Left: a tab still running an older version can save over a damaged drawing | P01, P30 |
| R-006 | bsketch shares its origin (`bendi.dev`) with the rest of the site: a compromised page elsewhere on it could read the drawings kept in the browser or put scripts in the offline cache | Medium | Low | MITIGATED | bsketch has its own origin, https://bsketch.bendi.dev (bendi.dev/bsketch and the GitHub Pages address redirect to it), so no other page of the site shares its storage or offline cache. HTTPS enforced in Pages (owner, 2026-12-02) | P25 |

## How to use it
- Any phase that touches data, authentication, dependencies or deployment reviews this table.
- A `MITIGATED` risk needs a test or check that proves it, linked in *Mitigation*.
- Security risks are cross-checked with the `security-audit` skill (see [SECURITY_GUIDE.md](SECURITY_GUIDE.md)).
