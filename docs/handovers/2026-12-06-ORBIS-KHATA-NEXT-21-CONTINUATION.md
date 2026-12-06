# ORBIS Khata Next-21 continuation

6 December 2026 IST. This checkpoint extends main `493008d4eeca4519ff655942d2eeabeb19ab9b72` (tree `51dad7ff1af141fdaf91ee1706f94d8498cb3883`). The [original handover](2026-12-06-ORBIS-KHATA-NEXT-21.md) covers the prior implementation. The Git commit that contains this document identifies the continuation candidate. The accompanying recovery manifest records that commit and tree explicitly.

| # | Status | Result and remaining acceptance |
| --- | --- | --- |
| 01 | PARTIAL | Existing Android build forwards Daily Ledger flag. Local availability regression passed. Verify generated Android candidate opens Daily Ledger with intended release flag on a physical device. |
| 02 | VERIFIED, fixture scope | Preserved password and Google nonce/exchange/link paths. Verify managed Google web and physical Android separately. |
| 03 | BLOCKED | Central profile exposes contact email. Needs a contract for provider-verified linked identity and status. |
| 04 | VERIFIED, Chromium scope | Appearance has a labeled left back button and separate heading. Account & Settings retains its existing header controls. |
| 05 | PARTIAL | Existing responsive bounds preserved. Desktop and mobile-sized Chromium exercised. Tablet, zoom and device safe area need acceptance. |
| 06 | VERIFIED, fixture scope | Account summary and profile edit regression preserved. |
| 07 | VERIFIED, fixture scope | White native button, Google mark, translated divider and shared form width. Browser GIS fixture verifies width and nonce flow. Managed provider rendering remains to be verified. |
| 08 | PARTIAL | Existing route-based Khata Home indication preserved. Lottery active-state and style work remains. |
| 09 | BLOCKED | Verified linked account enumeration needs the Central identity contract. |
| 10 | BLOCKED | Existing same-account linking verified with a fixture. Multi-account selection and switching require provider and tenant-safe contracts. |
| 11 | PARTIAL | Existing Settings profile summary and layout preserved. Linked-account rows and approved final order remain open. |
| 12 | PARTIAL | Legal and account flows preserved. Approved final grouping and ordering are unfinished. |
| 13 | PARTIAL | Web theme and font persistence, balance sample, and shared font CSS exercised. Verify Android WebView, print and all modules. |
| 14 | VERIFIED, Chromium scope | Choosing a font persists through reload independently of theme. |
| 15 | VERIFIED, Chromium scope | Multilingual theme/font sample retained and exercised. |
| 16 | PARTIAL | Bengali, Hindi and English two-step guides for Login, Workspace, Khata, Lottery, Daily Ledger. Workspace keyboard entry, skip, finish and replay verified. Control-specific highlights and other route journeys remain. |
| 17 | PARTIAL | Independent existing Customer View preserved. Disposable relay policy and invitation protocol exercised. Live/device acceptance remains. |
| 18 | PARTIAL | Existing foreground relay coalescing retested. Durable writer intent for all party-linked Khata and Lottery mutations remains open. |
| 19 | VERIFIED, isolated scope | Disposable relay suite covers expiry, save/ACK, replay and late ACK. Device durability needs a real test. |
| 20 | VERIFIED, isolated scope | Disposable SQL passed 19/20/21 recipient boundary, retry, same recipient across scopes and reservation release. Previous native PostgreSQL concurrency evidence remains linked through the original handover. |
| 21 | PARTIAL | Relay SQL and client regressions exercised. Physical Android devices and deployed relay, plus full writer-path offline recovery, remain. |

## Quality and compatibility

The [previous Quality run](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47617005905) flagged Sonar `typescript:S6759` at `src/theme.tsx:16`. FontSettings now declares read-only props. Local typecheck/build passed. Hosted Sonar for this commit requires the new Actions run. Previous [Full Web E2E](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47617005814) and [Android candidate](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47617005809) results apply to the base commit.

Local results: 16 Central Playwright cases, 6 Google fixture Playwright cases, 7 mapped Vitest cases, 54 other targeted Vitest cases and 21 gate-script tests passed. Disposable statement relay and recipient quota passed. Typecheck/build, PWA worker check and lint exited successfully. Lint reported warnings, including the tutorial module Fast Refresh advisory. Parsed CSS showed zero new duplicate selectors. Test-with-Change covers six product paths. The acceptance register has 46 browser and 15 database scenarios. The static inventory records 814 candidates and 777 known gaps. Full Web certification remains Actions-owned. Desktop and mobile browser scenarios use synthetic accounts and mocked providers. Relay SQL uses a disposable database.

Sync v2 remains paused and default OFF at `170fa66e9260914226e54773903165edbafa0219`. `src/App.tsx`, `src/TutorialGuide.tsx`, `src/appearance.css`, `src/theme.tsx`, `src/auth/GoogleAccountButton.tsx` and `src/auth/account-password.css` change presentation, guide state and provider button sizing. No writer, API payload, contract, entitlement or storage change in this checkpoint. Financial operation IDs, receipt/feed and projection mappings are therefore inapplicable. The remaining durable Customer View intent must map committed create/correct/void operations and retry/tombstone behavior before touching writer paths.

## Release checklist

1. Verify new hosted Quality/Sonar, Full Web and Android candidate jobs at the exact commit.
2. For an authorized staging target, inspect the migration ledger. Verify `20261121182053_customer_statement_relay.sql` before the source-controlled `20261206123000_customer_sharing_free_limit.sql` if pending. Apply through the environment's reviewed migration process. Test recipient 20 and 21 and concurrency using synthetic accounts.
3. Identify the deployed statement relay Edge version and smoke-test compatibility with the migration and app. This continuation has no Edge source delta or new migration. Test issue, relay delivery, encrypted local save, ACK, deletion and offline reconnect on two test devices before any production change.
4. Finish provider-backed identity and durable publisher work above. Verify Android font/safe areas, real Google and device persistence before production acceptance. The continuation instructions prohibit production mutations and deployments.
