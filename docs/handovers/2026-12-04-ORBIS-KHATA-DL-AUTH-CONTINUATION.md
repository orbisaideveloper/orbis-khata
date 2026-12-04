# ORBIS WORK · Daily Ledger and Google authentication continuation

Execution source: CODEX CLOUD. Task ORBIS-KHATA-DL-AUTH-20261204. Start: 4 December 2026, 17:20:44 IST (attachment receipt). Local branch work. Starting checkpoint `9571ccfcf2bf95958599f45a5db14dd736b6c6de`, tree `8f1e9266f9aa7bc9dcc08c92851dc03132a5c249`. Remote main `8491359a0c911186d00be91b1f6d95e335cddf44`. Exact checkpoint commit, tree and end time are recorded in the final handover.

## Findings and changes

Party Edit previously saved its reversal before the replacement form was opened. It now opens the prefilled correction without writing. Valid Save submits a stable pair of operation IDs to the native SQLite transaction or the owner-locked PostgreSQL transaction. Both use the existing household rules and journal. Cancel and invalid Save leave the original intact. Both stores reject half-applied replays. If a response disappears after commit, the UI only accepts recovery after matching both immutable commands. The UI refreshes from the same journal before showing replacement balances. Old web gateways omit the new capability, so they do not expose atomic Party Edit. Legacy non-party correction flows retain their prior behavior.

The Daily Ledger shell now fills the available viewport beneath the existing header. Chromium checked navigation visibility and clickability with both long and filtered-empty history, portrait, a simulated height reduction and landscape. The desktop sidebar remains. The shared exporter now covers History, selected bill statements and monthly/yearly Daily Ledger reports. The History workbook explicitly distinguishes whole-period opening/closing and flow totals from search-filtered totals. Chromium opened the actual workbook and checked numbers and filtering. Existing party export and specialized native sharing remain in their original paths.

Google buttons use Google Identity Services on Web and Android Credential Manager on native. Login and explicit account linking go through the central session client and preserve the ORBIS ID. Disabled by default. Keep the Google Drive backup grant separate. Owner-supplied Google configuration was not independently inspected. See the [Admin checkpoint handover](https://github.com/orbisaideveloper/orbis-admin/blob/codex/checkpoint/khata-dl-auth-continuation-20261204/docs/handovers/2026-12-04-ORBIS-CUSTOMER-GOOGLE.md).

## Acceptance

| ID | Status | Evidence or remaining work |
|---|---|---|
| DL-001 | PASS | ₹2,59,140.00 fits the People summary across three browser profiles. |
| DL-002–003 | PASS for browser cases | Shared shell reserves remaining height. Short/long and resized mock viewport checks passed. Physical keyboard/safe-area acceptance remains separate. |
| DL-004 | PASS for tested profiles | Home card and amount regression retained. |
| DL-005 | PARTIAL | Shared screens tested in compiled Chromium. Full theme/language and real-device visual sign-off remain. |
| DL-006–007 | PASS | Stable person navigation and same-name regression retained. |
| DL-008 | PASS for isolated accounting | SQLite rollback/reopen/retry, PostgreSQL rollback/concurrent replay/isolation, and UI Cancel/lost response tests passed. Physical Android persistence acceptance remains. |
| DL-009 | PASS | History and Party delete/confirmation browser regressions passed. |
| DL-010 | PASS for browser cases | Mobile sticky nav with short, long, portrait, reduced height and landscape. Tablet and desktop regression passed using approved layouts. |
| DL-011 | PARTIAL | History, selected bills and Daily Ledger reports now have export actions. History workbook verified. Native sharing/print, every app-wide surface and report output remain unverified. |
| DL-012–013 | PARTIAL | Central Admin and Khata source implemented, with provider-mocked and PostgreSQL fixture verification. Live managed provider, certificate and physical-device acceptance are blocked. |

## Changed files

Android: android/app/build.gradle and MainActivity.java, OrbisGoogleIdentity.java. Application: src/App.tsx, src/auth/AccountForm.tsx, GoogleAccountButton.tsx, client.ts, customer-session.ts and customer-session.test.ts. Daily Ledger: AndroidDailyLedger.tsx, DailyLedger.tsx, DailyLedger.test.tsx, HouseholdPanel.tsx, LedgerDocumentActions.tsx, copy.ts, daily-ledger.css, ledger-store.ts, party-correction.ts, repository.ts, server-service.ts, web-contract.ts and web-store.ts under src/daily-ledger. Other shared source: src/native-local/runtime.ts and src/responsive-shell.css. Fixtures: preview/daily-ledger/preview.css and sample-store.ts, e2e-ledger/accounting.spec.ts, tests/daily-ledger/repository.test.ts and web-postgres.test.ts, vite.daily-ledger-preview.config.ts. Documentation: this handover.

## Verification commands and limits

- `npm run typecheck`, `npm run build`, `git diff --check`, and changed-area Oxlint.
- `node_modules/.bin/vitest run --maxWorkers=2 src/daily-ledger src/auth src/accounting/ledger-export.test.ts tests/daily-ledger/repository.test.ts`: 250 passed before the final lost-response and central-client regression updates. Final focused rerun of customer-session, DailyLedger and repository was 89 passed. Counts overlap.
- `KHATA_DAILY_LEDGER_TEST_URL=<disposable loopback test URL> node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts`: 10 passed using official PostgreSQL 16 Alpine, with synthetic owners only.
- `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node node_modules/@playwright/test/cli.js test -c playwright.ledger.config.ts`: compiled HTTP, seven passed and two mobile-only cases intentionally skipped on other profiles.
- `npm audit --audit-level=high`: zero reports. `KNIP_DISABLE_RAW_TRANSFER=1 npm run quality:knip` and `npm run quality:jscpd`: passes and zero clones, with existing KNIP ignore hints.
- CSS: `node /workspace/scratch/khata-dl-auth/check-css.cjs src/daily-ledger/daily-ledger.css src/responsive-shell.css preview/daily-ledger/preview.css`. PostCSS and CSSTree parsed conditions and individual selectors. Ledger repetitions 26 → 20, responsive shell 3 → 2, preview 0 → 0, zero added. Consolidated grouped form/grid defaults, wallet margins, ring declaration, narrow filter and welcome action declarations. Remaining repeats include shared component typography, layout variants and overrides with deliberate cascade order. No blanket suppression.
- Native build was not run: canonical Android runner gated the work branch and Android SDK 36 / adb are absent. No real Google credential, signing certificate, device, release bundle, production link or Drive synchronization was tested here.

## Delivery and recovery

Deliver the new Khata Edge contract before the compatible Web client and Android release so account holders on old code keep working. Atomic correction uses existing journal tables and requires no new Khata migration. Google must remain disabled in Khata (`VITE_KHATA_GOOGLE_SIGN_IN` unset) until the separately approved managed Admin migration and Google provider configuration are verified. Roll back by disabling the client feature flag and keeping the central link guard in place while Google is enabled. Reverse or redeploy source only through reviewed release procedure. The checkpoint branches and verified Git bundles provide recovery without rewriting the earlier checkpoint or main. No production deploy or write. Google Drive import was not performed in Codex.
