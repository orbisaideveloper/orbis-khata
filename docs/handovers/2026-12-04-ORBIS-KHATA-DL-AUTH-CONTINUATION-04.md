# ORBIS WORK Setup 01 · Continuation 04

**Execution source** CODEX CLOUD · ORBIS-KHATA-DL-AUTH-20261204
**Start** 2026-12-04 18:53:47 IST · **Source verification snapshot** 2026-12-04 21:47:17 IST (173m 30s elapsed).

| Repository | Starting main | Starting checkpoint and tree | Reviewed source and tree |
|---|---|---|---|
| Khata | `8491359a0c911186d00be91b1f6d95e335cddf44` | `2e6246a5dbc53cc1a42d38c19c90423de0669d37` / `8b5293145525d146aceaea54d10e8b0ef189683c` | `335679f1db3d8c852cf43413183ec4a28f26e53e` / `2838737d09443edb6ade0a6e361b9502e1857f3e` |
| Admin | `6d7f0859eac58e93b8e1fb59863400f6fd9921c6` | `0744ab26e524b60417ceffb1468a5f587182e7de` / `d799af90d02de80ef6462616baa6aa38922025a2` | `65f1ca15fd43cc08b75160747f367cf2330ba3e3` / `e15a6291bbc951e8c98dcfcd50e8211ec3bc04d6` |

[Khata handover](https://github.com/orbisaideveloper/orbis-khata/blob/codex/checkpoint/khata-dl-auth-cont04-20261204/docs/handovers/2026-12-04-ORBIS-KHATA-DL-AUTH-CONTINUATION-04.md) · [Admin handover](https://github.com/orbisaideveloper/orbis-admin/blob/codex/checkpoint/khata-dl-auth-cont04-20261204/docs/handovers/2026-12-04-ORBIS-ADMIN-CUSTOMER-GOOGLE-CONTINUATION-04.md).

Milestones use independent remote refs. Khata retains `codex/checkpoint/khata-dl-auth-cont04-{atomic,documents,release}-20261204`. Admin retains `codex/checkpoint/khata-dl-auth-cont04-admin-qa-20261204`. The final handover commits use `codex/checkpoint/khata-dl-auth-cont04-20261204`. The table identifies source commits separately from the handover-only commit on top. Fetch these refs and confirm commit/tree with `git rev-parse HEAD HEAD^{tree}`. Restore as a detached checkout or new local branch and use a reviewed revert for main recovery.

## DL acceptance

| Requirement | Evidence |
|---|---|
| DL-001 | PASS scoped · Large amount and narrow layouts in compiled Chromium. |
| DL-002 | PASS scoped · App shell and available height on three profiles. |
| DL-003 | PASS scoped · Sticky mobile nav, orientation, short and long content. Physical keyboard and insets pending. |
| DL-004 | PASS scoped · Home amount and card regression. |
| DL-005 | PARTIAL · All three browser profiles, Bengali/Hindi/English and both theme settings tested. Physical keyboard and safe-area acceptance remains. |
| DL-006 | PASS scoped · Person drill-down and ledger. |
| DL-007 | PASS scoped · Person identity isolation including same-name fixtures. |
| DL-008 | PASS for atomic Edit path · SQLite rollback and retry, concurrent PostgreSQL retry and owner scope, browser prefilled Edit, no write on Cancel or invalid input, lost-response reconciliation and linked totals. Physical offline restart remains. |
| DL-009 | PASS scoped · Intentional Delete remains confirmation-controlled and appears in immutable audit. |
| DL-010 | PASS scoped · Responsive sticky mobile nav, tablet and desktop. |
| DL-011 | PARTIAL · Added source for remaining previously listed pages. History and Budget workbooks, History print and invoice markup have concrete document checks. Per-page PDF/share matrix, physical targets and reconciliation of effective row totals to historical opening/closing across reversals remain separate checks. |
| DL-012 | LOCAL PASS · Google verification and canonical sessions across Admin/Khata mocks. Isolated managed authentication unavailable. |
| DL-013 | LOCAL PASS · Existing password behavior, explicit authenticated linking and collision guards. Managed and Play-signed device acceptance pending. |
| DL-014 | LOCAL PASS · Direct first-time passwordless Google signup, provisioning and repeat identity. Disabled by default; managed acceptance pending. |

## Simple Edit

History opens the prefilled form for active supported income, expense, transfer, opening balance, bill/loan settlement and party entries. Both stores commit the reversal, replacement and applicable category assignment in the existing journal transaction. History lists one effective operation. Old gateways advertise only their supported scope. Cancelled audit rows and non-editable types remain protected. Existing date and settlement constraints apply. The stable operation pair is reused for retry, and reconciliation requires both commands plus any category assignment. An expense test verifies ₹75.00 cash and ₹25.00 spent after atomic replacement of ₹10.00 with ₹25.00 out of a ₹100.00 receipt.

## Document inventory

| Surface | Download / Share / Print |
|---|---|
| Daily History | Scoped XLSX, PDF/share, scoped HTML print. Filtered rows and separately labelled full-period totals covered. |
| Daily People, loan settlement, household bills and reports | Existing selected statement exporter and native-capable PDF sharing/print. |
| Daily Budget month/year and category drill-down | Scoped XLSX, PDF/share and print. Generated monthly workbook covered. |
| Accounting trade and expense-party, business summary, bills, payments, item stock and movement | Scoped shared exporter with report date and applicable totals. |
| Overview cash, bank, liquidity, dues and expenses | Scope includes selected account/date. Opening queries authoritative account balance at the previous day's close and closing queries the selected end date. Missing opening stays omitted. Totals describe displayed effective movements; historical corrections can make their sum differ from balance change. |
| Expense voucher and non-bill accounting voucher | Selected-record XLSX, PDF/share and print. |
| Inventory transaction detail | Selected transaction, lines, quantity/rate/value when applicable, origin and destination, XLSX/PDF share/print. |
| Invoice composer and posted sale/purchase | Existing selected PDF download/share and new scoped paper print via Android PrintManager or Web. Printed HTML copies whitelisted template structure and text only. |
| Home previews/settings | Home links to authoritative detail; unrelated settings have no exports. |

## Verification

- Khata `npm run typecheck`, `npm run lint`, and `npm run build` completed. Lint emitted existing repository warnings. `npm run quality:knip` emitted two existing ignore configuration hints. `npm run quality:jscpd` found zero clones. Both `npm audit --json` results reported zero known vulnerabilities. Diffs pass `git diff --check`.
- Khata `node_modules/.bin/vitest run --maxWorkers=2 src/daily-ledger src/billing/{BillShare,bill-print}.test.* src/accounting/{AccountBreakdown,OverviewDetails,record-drill,ledger-export,ledger-download,workspace}.test.* tests/daily-ledger/repository.test.ts` passed 173. `KHATA_DAILY_LEDGER_TEST_URL=<disposable loopback fixture> node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts` passed 10 on PostgreSQL 16.
- Khata `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node_modules/.bin/playwright test --config playwright.ledger.config.ts` passed 16 with two mobile-only skips in other profiles. Central account/business report command `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e -- account.spec.ts business-reports.spec.ts`: 14 passed.
- CSS parser `node /workspace/scratch/khata-dl-auth/check-css.cjs src/daily-ledger/daily-ledger.css src/responsive-shell.css preview/daily-ledger/preview.css` split selector lists and evaluated nested contexts. Daily Ledger 17, shared responsive 2, preview 0. Inspected existing common-rule/layout overrides. No new repetitions.
- Admin `npm run test:coverage` passed 711 with 100% in all four metrics. `npm run lint`, `npm run type-check`, `npm run build`, `npm run check:deadcode:ci` and `npm run check:duplicates:ci` completed. PostgreSQL 16 `psql -v ON_ERROR_STOP=1 -f database/tests/customer-google-signup.sql` passed. Sources tested exact protected branch baseline from PR #29 after adding coverage of malformed requests, missing handlers, missing persisted subject and failed anonymous challenge.
- Android `:app:assembleDebug :app:lintDebug` on SDK 36, JDK 21, Node 24: success. Verification-only workflow child `6ba60b00ef5fd0bed3a9c266ce3bddc6a6216d89` contains the final application/native files; subsequent changes affect only the signing workflow inputs and handovers. [Android workflow](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47344787489).

## Managed Google activation and AAB

1. Through the separately authorized managed change process, test the central schema and provider in isolation, then apply Admin `20261204115400_customer_google_identity.sql` followed by `20261204122100_customer_google_signup.sql`. The second binds the authorized new Google user to the exact transaction and verifies subject ownership before existing customer bootstrap.
2. On central Supabase `https://aqcwhqdzniruvoqwfsij.supabase.co`, use the Google provider's configured web client from project `orbis-khata-backup`, `1062364502715-r36q21d1q9ehmgua7tp2lds6u593ulih.apps.googleusercontent.com`. Keep nonce verification enabled. Explicit authenticated linking requires the provider manual-link setting. Browser GIS uses the exact authorized origin `https://orbis-khata.onrender.com`; the ID-token path uses no browser redirect callback. Register the provider dashboard's exact callback only if enabling a redirect OAuth flow. Verify Android OAuth client `ORBIS Khata Android Play`, package `com.orbisaideveloper.khata`, and its SHA-1 against Play Console App signing key certificate rather than the upload keystore.
3. Admin customer settings are `ORBIS_CUSTOMER_AUTH=enabled`, `ORBIS_CUSTOMER_SUPABASE_URL` as above, existing `ORBIS_CUSTOMER_PUBLISHABLE_KEY` and server-only `ORBIS_CUSTOMER_SERVICE_KEY`, and exact origins in `ORBIS_CUSTOMER_ORIGINS`, including approved Web origin and Android `https://localhost`. Set `ORBIS_CUSTOMER_GOOGLE_CLIENT_ID` to the public Web client ID only after the managed provider checks. Set `ORBIS_CUSTOMER_GOOGLE_SIGNUP=enabled` only after isolated success. Keep Google Drive Backup authorization independent.
4. Release Admin/backend first. Khata Edge must serve the updated atomic web contract before the new Web client, with existing central verification and exact `KHATA_ORIGINS`. No new Khata SQL migration is required by Continuation 04. Confirm the current reviewed Admin origin for `VITE_ORBIS_CUSTOMER_API_URL`. The repository-documented central service is `https://orbis-admin-staging.onrender.com`; confirm its deployment role before packaging. `VITE_KHATA_DATA_URL` is `https://gqyaxsczlmvppxuoqbox.supabase.co/functions/v1/orbis-khata-data` for the documented target. Use `VITE_KHATA_GOOGLE_SIGN_IN=enabled` only after provider acceptance and `VITE_KHATA_DAILY_LEDGER=enabled` for the Android test build. Check the existing web Daily Ledger grant/config before enabling `VITE_KHATA_DAILY_LEDGER_WEB`.
5. Android Gradle reads owner-confirmed `KHATA_ANDROID_VERSION_CODE` and `KHATA_ANDROID_VERSION_NAME`. Latest inspected successful GitHub dispatch on Dec 2 contained debug artifacts only; an earlier documented signed upload is version code 10 / 1.0.9. Current highest code across Play tracks is unverified. Check Play first, then supply a strictly higher unused version code and owner-confirmed display version. Main's **Khata Android candidate** workflow uses explicit reviewed URL repository variables for signed builds. From main choose **Run workflow**, set `signed_release=true`, and enter the version values. The workflow uses the existing private owner-keystore settings and validates the bundle. Signed bundle creation and Play publishing were not authorized for this Codex task. See [Android release runbook](https://github.com/orbisaideveloper/orbis-khata/blob/335679f1db3d8c852cf43413183ec4a28f26e53e/docs/ANDROID_RELEASE.md).
6. Internal Testing with synthetic accounts: verify password login on an existing account, new/repeat Google signup, same-email collision, explicit authenticated link, offline edit/reopen, no duplicate on reconnect, synced ledger balances, keyboard/insets, and actual PDF/XLSX Share/Print. Verify signed manifest, app ID, no debug/cleartext, certificate, and version. Open Testing after Internal acceptance and Console eligibility: exercise fresh install and upgrade, review ANRs/crashes and tester feedback, and verify store/privacy/data safety declarations before the owner controls rollout.
7. Rollback activation with signup flag off first and the Khata build feature disabled. Disable central Google access through the usual release process and retain database guards until provider access is off. For source rollback use the pinned checkpoint and reviewed revert. No production activation, database mutation, Edge/Render deploy or Play upload was performed.

## Exact changed-file inventory

**khata**

- `.github/workflows/android.yml`
- `docs/handovers/2026-12-04-ORBIS-KHATA-DL-AUTH-CONTINUATION-04.md`
- `e2e-ledger/accounting.spec.ts`
- `preview/daily-ledger/sample-store.ts`
- `src/accounting/AccountBreakdown.test.tsx`
- `src/accounting/AccountBreakdown.tsx`
- `src/accounting/ExpenseRecordDetail.tsx`
- `src/accounting/OverviewDetails.tsx`
- `src/accounting/RecordDetail.tsx`
- `src/billing/BillShare.tsx`
- `src/billing/bill-print.test.ts`
- `src/billing/bill-print.ts`
- `src/daily-ledger/AndroidDailyLedger.tsx`
- `src/daily-ledger/DailyLedger.test.tsx`
- `src/daily-ledger/DailyLedger.tsx`
- `src/daily-ledger/ledger-store.ts`
- `src/daily-ledger/party-correction.ts`
- `src/daily-ledger/repository.ts`
- `src/daily-ledger/server-service.ts`
- `src/daily-ledger/web-contract.ts`
- `src/daily-ledger/web-store.ts`
- `src/demo/InvoicePage.tsx`
- `src/demo/store.ts`
- `src/inventory/Inventory.tsx`
- `tests/daily-ledger/repository.test.ts`
- `tests/daily-ledger/web-postgres.test.ts`

**admin**

- `apps/api/src/customer/google.test.ts`
- `apps/api/src/routes/customer.test.ts`
- `docs/handovers/2026-12-04-ORBIS-ADMIN-CUSTOMER-GOOGLE-CONTINUATION-04.md`

## Verified delivery receipt

Recorded 2026-12-04 21:49:19 IST. The final source and handover checkpoint branch was pushed and GitHub verified commit `8a541c1aabdbd3dda44239b77167f1dbd19736c5` with tree `121adb93d47d3e1c73e4424d849706c2f314bd99`. Both local bundle restores matched their remote checkpoint and passed the SHA256 manifest. All previously pinned refs were preserved.

[Khata PR](https://github.com/orbisaideveloper/orbis-khata/pull/6) · [Admin PR](https://github.com/orbisaideveloper/orbis-admin/pull/30). This repository’s main was verified at `8491359a0c911186d00be91b1f6d95e335cddf44` when the candidate was delivered for review. GitHub check status at this receipt: no required PR checks reported.

Verify the current Render Auto-Deploy mode before updating Khata main. The repository requires confirmation that a source push cannot deploy to production. Replay any missing applicable document cases and confirm account exports against reversal and cross-period scenarios.
