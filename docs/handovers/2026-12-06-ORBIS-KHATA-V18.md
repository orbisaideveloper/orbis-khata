# ORBIS Khata V18 source checkpoint

6 December 2026 IST. Base main `cefbc3f583a5dba27c5a951845cc8e7c3fbb6d69`, tree `949d2971aa4d757bd7470a7e7138d6f5e248a9f8`. The containing commit is the candidate. The private recovery package records its SHA/tree and branch readback. Base hosted [Quality](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47618700333), [Full Web E2E](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47618700381) and [Android Candidate](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47621915281) passed. Candidate hosted results require independent confirmation.

## Priority delivery

- The main workspace menu uses the approved flat order, localized names and inert build version footer. Account & Profile no longer nests application navigation or legal/sync content. Security, Backup, Synchronization, Appearance, About and Help are independent destinations. Existing platform/module actions remain. About uses the existing Privacy and Deletion links; there is no supplied canonical Terms URL.
- The settings shell uses shared sans styling. ORBIS Modern adds a third saved choice using system sans with bundled Noto Bengali/Devanagari fallback. Older preference values and theme independence remain. Print templates keep their own font rules.
- Backup & Restore on Android uses the existing authorized Drive recovery path. Live authorization and last verified account are labeled distinctly. The last-success time advances after byte-for-byte Drive readback only. Manual backup, preview before restore, confirmed restore, history and the persisted foreground automatic setting remain. The advanced Daily Ledger local-file recovery is reachable there, and the large panel is absent from Daily Ledger Home.

| # | Status | Scope and remaining acceptance |
| --- | --- | --- |
| 01 | PARTIAL | Daily Ledger Home and settings navigation exercised with Android mocks. Real-device function/build acceptance remains. |
| 02 | VERIFIED, fixture | Google signup, collision and linking browser regressions; no auth code change. |
| 03 | DEFERRED | Central profile lacks provider-verified linked identities. Drive authorization is scoped to backup and is separate. |
| 04 | VERIFIED, Chromium | Canonical header and back-to-origin route. Profile has a back button without a duplicate menu. |
| 05 | PARTIAL | Browser menu bounds and Escape tested. Physical Android safe-area/zoom acceptance remains. |
| 06 | VERIFIED, fixture | Actual fixture-backed profile values and edits preserved. |
| 07 | VERIFIED, fixture | Existing Google button preserved. Managed provider style on physical Android remains untested. |
| 08 | PARTIAL | Canonical Lottery Appearance entry/back and module navigation regression. Cross-module bottom-nav restyle remains. |
| 09 | DEFERRED | Verified linked Google enumeration needs the Central identity contract. |
| 10 | PARTIAL | Standalone sign-out-before-sign-in destination; advanced selection and multi-account linking deferred. |
| 11 | PARTIAL | Flat menu and profile separation implemented. Verified multi-account rows deferred with #09. |
| 12 | PARTIAL | Independent Security, Backup, Sync, Appearance and About. Existing deletion/privacy verified. Security page shows supported lock information; no new app lock. Canonical Terms URL unavailable. |
| 13 | PARTIAL | Third font and bundled fallback wired. Real Android WebView, offline glyph/zoom and all print formats need acceptance. |
| 14 | VERIFIED, Chromium | Existing fonts retained and third choice persists independently from theme. |
| 15 | VERIFIED, Chromium | Existing multilingual numeric preview and type labels preserved. |
| 16 | PARTIAL | Help & Tutorials now has its own route. Keyboard journey retained. Control highlighting and full localized module matrix remain. |
| 17 | PARTIAL | Independent Customer View retained; disposable protocol and quota regressions pass. |
| 18 | OPEN | Durable intent for every committed party-linked Khata/Lottery create, correct, void and retry still requires writer-level integration. |
| 19 | VERIFIED, isolated | 30-day policy, durable-save/ACK boundary and late-ACK behavior retained. |
| 20 | VERIFIED, isolated | Owner-level 20 distinct recipients, retry and reservation release retained. |
| 21 | PARTIAL | Local relay/client and SQL regressions. Two Android devices, managed Google and physical offline/restart remain. |
| 22 | PARTIAL | Central UI and local-file restore implemented. Financial archive covers the native Khata snapshot and Lottery workspace events. Daily Ledger uses a separate encrypted journal/category archive and Drive staging gate. Physical Drive recovery and a coordinated production all-module archive are pending. |

## Verification

- Central Playwright: 20 passed, including Lottery and Production. Google provider fixture: 6 passed. After tightening menu row spacing, both browser profiles passed the focused version-footer visibility and route checks.
- Test-with-Change: 11 product paths, 50 mapped tests passed, including Android route simulation and native archive/recovery fixtures. Separate accounting, relay, crypto and app regressions: 82 passed. Test groups can overlap. Gate self-tests: 21 passed.
- Disposable Customer View quota and relay SQL passed. Typecheck/build/PWA check and lint passed, with existing lint advisories. CSS parser found zero new duplicate selectors. Current inventory: 818 occurrences, 34 mapped fingerprints, 769 known gaps. No coverage gates changed.
- Archive evidence distinguishes desktop/mobile Chromium and simulated native routing from real-device tests. No private design input or real account identifiers enter version control.

## Backup boundaries and deployment

- Native financial archive uses the existing AES-GCM format and owner checks. Clean-device restore/export tests cover a synthetic Khata company and Lottery workspace event; this does not certify every Lottery business operation. Existing conflict handling on non-empty devices stays fail-closed. Daily Ledger local recovery retains key/preview/confirm and newer-row protection. Its pre-existing separate Drive build gate remains staging-only, and its foreground schedule runs only with the Ledger or Backup page open. No background guarantee.
- The financial auto preference, status and last verified email are owner-scoped. The stored email records the last authorized Drive result after a successful archive readback. The app does not use the profile email as proof of Drive authorization.
- No new database migration, Edge deployment or Render action is needed for this source change. The previously applied customer quota migration must not be replayed. Sync v2 remains OFF at `170fa66e9260914226e54773903165edbafa0219`. No financial writer, operation, receipt, tombstone, feed or projection change. Existing encrypted format and current safe restore contract unchanged. No Play upload, signed AAB or release-version increment was performed. Release code 18/name 1.0.17 remain a separate owner build choice after checking Play Console.
- Before production release, verify candidate hosted checks and perform real Android smoke on the intended bundle: Profile, Daily Ledger, all three fonts, authorized Google Drive backup/readback/history and confirmed recovery using a disposable account. Complete cross-module backup and remaining release scope before claiming full V18 acceptance.
