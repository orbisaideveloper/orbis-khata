# ORBIS WORK Setup 01 · Continuation 03

Execution source **CODEX CLOUD** · ORBIS-KHATA-DL-AUTH-20261204. Request received 2026-12-04 17:45:41 IST. Source and local verification ended 2026-12-04 17:57:09 IST (approximately 11 min 28 s).

| Repository | Starting main | Starting checkpoint | Starting tree | Final application commit | Final application tree |
|---|---|---|---|---|---|
| Khata | `8491359a0c911186d00be91b1f6d95e335cddf44` | `d64c97bc1661e516a66b795eb53b4441b50606fd` | `f2144af6d229d11aba677d8c501d74ead62e56fc` | `2155e4718abdccc28b9599b482a05ec448ac297f` | `aa2d9b1e5fe452355e2fd4bd4d78520a8a478dee` |
| Admin | `6d7f0859eac58e93b8e1fb59863400f6fd9921c6` | `31161d848fb85459eaf2f6ab447d9d8b2f2fcda3` | `009a615f111cecaef69d39e98971ba77d7bd19da` | `8f78be5831f7cd04b2a8048af494af41bc53704f` | `772b23a5ca6fa930550a519febeecd2de426c3c3` |

- Khata [application commit](https://github.com/orbisaideveloper/orbis-khata/commit/2155e4718abdccc28b9599b482a05ec448ac297f) and [checkpoint handover](https://github.com/orbisaideveloper/orbis-khata/blob/codex/checkpoint/khata-dl-auth-cont03-20261204/docs/handovers/2026-12-04-ORBIS-KHATA-DL-AUTH-CONTINUATION-03.md).
- Admin [application commit](https://github.com/orbisaideveloper/orbis-admin/commit/8f78be5831f7cd04b2a8048af494af41bc53704f) and [checkpoint handover](https://github.com/orbisaideveloper/orbis-admin/blob/codex/checkpoint/khata-dl-auth-cont03-20261204/docs/handovers/2026-12-04-ORBIS-ADMIN-CUSTOMER-GOOGLE-CONTINUATION-03.md).
- The previous branches `codex/checkpoint/khata-dl-auth-continuation-20261204` are retained. Recovery is possible with `git fetch origin codex/checkpoint/khata-dl-auth-cont03-20261204` and `git switch --detach FETCH_HEAD`. Verify `git rev-parse HEAD HEAD^{tree}` and the parent source commit above. The continuation delivery commit adds this handover and has a separate tree.
- Main delivery decision. Khata checkpoint retained pending the Daily Ledger correction and universal document gates below. Admin is eligible for protected PR review of disabled-by-default source. Main requires required checks and the protected PR process. Production settings, databases, Edge, Render, Google Play and existing customer sessions are outside this source delivery.

## Acceptance register

| Requirement | Evidence and remaining acceptance |
|---|---|
| DL-001 | Scoped pass. Browser profiles include large formatted balances. |
| DL-002 | Scoped pass. Compiled browser shell fits short and long pages. |
| DL-003 | Scoped pass. Navigation, reduced height and viewport changes. Physical keyboard and safe areas pending. |
| DL-004 | Scoped pass. Home cards and balances retained. |
| DL-005 | Partial. English, Bengali and Hindi navigation through both theme settings on mobile, tablet and desktop. Long/short and empty history, resized viewport and pointer tests. Physical keyboard, insets and complete visual sign-off pending. |
| DL-006 | Scoped pass. Person drill-down remains stable. |
| DL-007 | Scoped pass. Same-name person regression evidence retained. |
| DL-008 | Party Edit local pass. PostgreSQL fixture, SQLite/repository and Chromium correction paths. Legacy History edit for unlinked entries opens the existing reversal flow before replacement. A separate reversal/replacement can stop midway, so app-wide correction safety remains open. |
| DL-009 | Scoped pass. Confirmation and delete/cancel behavior retained. |
| DL-010 | Scoped pass. Mobile bottom navigation, tablet and desktop browser layouts. |
| DL-011 | Partial. Scoped print, download and share expanded. Remaining inventory and acceptance below. |
| DL-012 | Central Google integration implemented. Provider-mocked API, browser fixture and PostgreSQL verified. Managed authentication pending. |
| DL-013 | Existing password sessions and explicit authenticated Google linking are preserved in source and regression fixtures. Actual managed Web and physical Android acceptance pending. |
| DL-014 | Direct signup implemented behind an additional disabled-by-default server flag. Local SQL and provider-mocked tests pass. Isolated managed Google signup, recovery and customer provisioning acceptance pending. |

## Central identity source and provisioning

Admin API verifies Google signature, audience, issuer, expiration, verified email, nonce and stable subject. A one-time server-side challenge authorizes only a previously unused email and subject; the new GoTrue user and identity must be bound in the same transaction. The provider identity is checked against the exact returned auth user before normal central session/bootstrap. A fresh nonce on retry can find the identical subject and recover bootstrap without a second canonical account. Existing email collision gives a password-first, explicitly authenticated linking route. Provisioning reuses the current customer contract and does not synthesize a password, phone, membership, paid entitlement or administrator role.

Admin files: `apps/api/src/customer/{google.ts,google.test.ts,service.ts}`, `apps/api/src/routes/customer.ts`, `database/migrations/20261204122100_customer_google_signup.sql`, `database/tests/customer-google-signup.sql`.

## Accounting, export and layout

| Surface | Download / share | Print and scope |
|---|---|---|
| Daily History | XLSX and PDF share with download fallback | Shared print document. Browser verified selected search rows while preserving labelled whole-period totals. |
| Daily People statement and linked settlement | Existing PDF/XLSX and sharing; settlement now has scoped document actions | Selected person and settlement; person fixture verifies output data. |
| Daily Bills / single household bill | Scoped workbook and PDF sharing | One bill and its repayments, unit-tested with unrelated bill excluded. |
| Daily Ledger Reports | Workbook and PDF sharing | Uses the displayed report data. Full generated document matrix pending. |
| Accounting trade and expense-party ledger | PDF/XLSX and share | Same rows, opening and closing as the loaded ledger. |
| Item stock and movements | Workbook and PDF share | Stock is labelled current and movements carry the selected report dates. |
| Business reports, bills and payments | Workbook and PDF share | Export follows selected report, dates and summary totals. UI reconciliation covered by browser test. |
| Overview cash, bank, liquidity, dues and expenses | Workbook and PDF share | Full account group includes opening/closing; a single account export carries only selected movements and totals until authoritative per-account opening and closing are available. |
| Accounting voucher / expense and inventory transaction detail | Existing sale/purchase PDF is available through BillShare; remaining detail actions require implementation | No full detail-level three-action matrix. Inventory and invoice still have legacy page print in some paths. |
| PDF/invoice composer | Existing selected invoice PDF and platform share | Existing Web print; Android print for this independent composer is pending. |
| Budget, Home previews and settings | Home previews link to full history/statements. A standalone budget export decision/implementation remains open | These screens were not accepted as complete document surfaces. |

The shared exporter is loaded on demand. It escapes document values and prints only the generated iframe body in Web. Android uses system PrintManager and a dedicated WebView with network, file and content access disabled. It shares only the selected PDF through the supported native sharing bridge. Real Android print/share destination and each surface's generated files still require acceptance.

Khata files: `src/accounting/{BusinessReports,ItemStatement,LedgerExplorer,OverviewDetails,PartyLedger}.tsx`, `src/accounting/ledger-export.ts`, `src/native/ledger-print.ts`, `android/app/src/main/java/com/orbisaideveloper/khata/{MainActivity,OrbisLedgerPrint}.java`, `src/auth/GoogleAccountButton.tsx`, `src/daily-ledger/{HouseholdPanel,HouseholdPanel.test,LedgerDocumentActions,PersonStatementActions}.tsx`, `src/daily-ledger/daily-ledger.css`, `e2e-ledger/accounting.spec.ts`, and `vite.daily-ledger-preview.config.ts`.

CSS parser audit split selector lists and evaluated nested condition contexts. Daily Ledger 20 → 17, shared responsive 2 → 2, preview 0 → 0. Three safe table selector groups consolidated. Remaining findings include deliberate shared bases and later overrides for navigation, cards, wallet layout, typography and responsive sizing. Print and breakpoint contexts stay independent.

## Evidence

- LOCAL PASS · Khata `npm run typecheck`. `node_modules/.bin/vitest run --maxWorkers=2 src/daily-ledger src/auth src/accounting/ledger-export.test.ts src/accounting/ledger-download.test.ts src/native/share-file.test.ts tests/daily-ledger/repository.test.ts` passed 263. `KHATA_DAILY_LEDGER_TEST_URL=<loopback fixture> node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts` passed 10.
- LOCAL PASS · `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node_modules/.bin/playwright test --config playwright.ledger.config.ts` passed 13, with 2 mobile-only cases skipped in other profiles. `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e -- account.spec.ts business-reports.spec.ts` passed 14.
- LOCAL PASS · Admin API focused Vitest passed 74. `npm run type-check && npm run lint && npm run build && npm run check:deadcode:ci && npm run check:duplicates:ci` succeeded. On standalone PostgreSQL 16, `psql -v ON_ERROR_STOP=1 -f database/tests/customer-google-signup.sql` passed both fresh migrations and denied unauthorized, mismatched, reused and cross-transaction Google proofs. A separate two-client synthetic race against the candidate signup implementation yielded exactly one user/subject.
- HOSTED CI · Android SDK 36, Java 21, Node 24. `npm run build`, `npm run android:sync`, and `./gradlew --no-daemon :app:assembleDebug :app:lintDebug` succeeded on native source candidate `63c7d8ce580f4ddf3a25bcfd260453349ad10b42` via verification-only workflow commit `4fc077b956df2b9574a86bee9be8311908a6cbdf`. Continuation changes after that candidate affect web source/tests/CSS only. [GitHub Actions run](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47333584900).
- LIVE AUTHENTICATION · A sanctioned isolated managed project and Google configuration were unavailable. PHYSICAL DEVICE ACCEPTANCE · Emulator, Play-signed physical first login, share, print and viewport/insets remain pending. Load/concurrent real users were outside this continuation's acceptance.

## Release, rollback and next steps

1. Run protected Admin PR checks. Before activation, test both ordered Admin migrations in an authorized isolated managed Supabase project, including trigger ownership and the supported GoTrue ID-token transaction. Verify Web GIS origins, nonce settings, correct Google audience and Android OAuth registration for the final package and Play signing certificate. Store provider credentials in provider configuration.
2. Use synthetic users to exercise first signup, repeated login, email collision then password-authenticated explicit linking, concurrent attempts and failed-bootstrap recovery. Verify exact canonical identity, role, tenant, company and entitlement outcomes.
3. Close Khata's legacy unlinked History atomicity and document gaps, then recheck source-main eligibility. Validate all financial exports and Android flows on representative supported devices. Deploy compatible Admin before activating the Khata client only following separate release approval.
4. Roll back by switching off `ORBIS_CUSTOMER_GOOGLE_SIGNUP` and disabling the Admin Google client configuration and Khata `VITE_KHATA_GOOGLE_SIGN_IN` as appropriate. Keep database guards until the provider is disabled. Use the pinned checkpoint and a non-force revert for any authorized source rollback.
