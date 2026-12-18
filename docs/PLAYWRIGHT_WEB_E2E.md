# Khata Full Web E2E · Setup 01

The existing workflow runs on every main push, manual dispatch, and at 02:00 IST nightly (20:30 UTC). GitHub can delay a scheduled start. It certifies its registered isolated scope. It uses the lockfile on Node 24. Quality, SonarCloud, security and Android workflows remain separate.

| Suite | Registered cases | Environment |
|---|---:|---|
| Central | 64 | Browser, synthetic central/API protocol |
| Daily Ledger | 21 | Compiled HTTP fixture, mobile/tablet/desktop |
| Google | 6 | Browser with synthetic provider and central contracts |
| Guest | 3 | Development-only guest mode |
| PostgreSQL | 12 | Disposable PostgreSQL 16. Includes Chromium → loopback HTTP → real gateway → RLS schema and independent SQL reconciliation. |

Only the mobile viewport simulation is declared non-applicable on tablet and desktop. It accounts for two browser skips. The gate rejects undeclared skips, changed discovery, duplicate registrations, non-executed cases, retries/flaky outcomes, failures or missing reports. PostgreSQL CI requires the browser round trip, its exact registered Vitest cases, and the seeded reconciliation evidence. The Google provider remains mocked even when the product gateway and schema are exercised.

## Acceptance records

- [Browser scenario register](../scripts/web-e2e/acceptance.json) lists stable task IDs, spec titles, device profiles, dependencies and reports. [PostgreSQL register](../scripts/web-e2e/database-cases.json) covers the isolated database suite.
- [Feature map](../scripts/web-e2e/features.json) records positive, negative and boundary evidence and exits for the major journeys. It is a partial mapping of implemented behavior.
- [JSX inventory](../scripts/web-e2e/controls.json) fingerprints functional candidates and counts repeated equivalents. It includes conditional candidates and distinguishes known native entrypoints. Capturing a JSX event does not establish acceptance or identify dynamically rendered and external UI. CI fails if the inventory drifts. For a planned UI change, inspect the diff, add or update assertions and feature links, then regenerate with `node scripts/web-e2e/inventory.mjs --record`. Do not re-record merely to clear CI.
- The job annotation and GitHub Actions status are the single failure signal per run. The workflow does not send separate email or create duplicate issues. External notification depends on GitHub subscriptions.


### Coverage boundaries

Keep three distinct evidence sets: source-control dispositions, compiled-browser scenarios, and installed-Android acceptance. The source inventory scans `src/` TSX only; it does not certify the vendored Lottery interface, Android-native PDF/update/restore controls, or rendering states. A registered control, screenshot, or mock does not on its own demonstrate that an installed device passes. Record gaps separately instead of relabelling them as covered.

For a shared shell or layout regression, add a negative check against the old production build and a positive check against the same compiled entry point. Cover the affected screens, short and tall content, rotation, safe areas, notice banners, scrolling, and the supported language and font modes as relevant. Keep the containing app's integrated checks separate from standalone previews. The Android register check also rejects duplicate IDs, missing source paths and stale browser-scenario references; it does not run native instrumentation.

## Test-with-Change

Run `node scripts/web-e2e/test-with-change.mjs BASE_SHA --run-tests` with the full ancestor SHA. CI selects the previous push SHA, PR target base or merge-base with main for a manual feature run. Nightly reruns the complete registered suites. Pull requests reuse this workflow.

For each changed product path, record `blob` (from `git hash-object -- path`, or `deleted` for a removed path), `behavior`, `scenarios`, optional existing Vitest `tests`, `syncImpact`, and `syncReason` under `files` in `scripts/web-e2e/change-evidence.json`. If mapped test paths did not change, add a `reuse` rationale that names the relevant existing assertions. CI checks paths and IDs, runs mapped component tests, and checks browser and database evidence. A new control needs a browser mapping even if the inventory was regenerated. Existing known gaps remain tracked. A removed control must disappear from the register. API contracts and native/offline changes need executable component or contract tests. Tests requiring physical hardware remain separately documented.

Changes to Khata money/date rules need independent minor-unit calculations and persisted reconciliation. The disposable PostgreSQL job runs `DB-KHATA-01` and `DB-KHATA-02` in addition to the Daily Ledger matrix. The report requires exact-SHA changed-scope evidence on push, PR and manual runs. CI checks that evidence exists and tests pass. Reviewers decide whether assertions substantively cover each change; branch protection settings are managed separately.

## Running and debugging locally

Use repo-installed browsers or set `KHATA_CHROMIUM_EXECUTABLE` to a compatible local Chromium. Use unique suite output paths for concurrent runs.

```sh
node --test scripts/web-e2e/*.test.mjs
node scripts/web-e2e/check-register.mjs
node scripts/web-e2e/inventory.mjs
mkdir -p web-e2e-reports
PLAYWRIGHT_JSON_OUTPUT_FILE=web-e2e-reports/central.json npx playwright test -c playwright.central.config.ts --reporter=list,json
PLAYWRIGHT_JSON_OUTPUT_FILE=web-e2e-reports/ledger.json npx playwright test -c playwright.ledger.config.ts --reporter=list,json
PLAYWRIGHT_JSON_OUTPUT_FILE=web-e2e-reports/google.json npx playwright test -c playwright.google.config.ts --reporter=list,json
PLAYWRIGHT_JSON_OUTPUT_FILE=web-e2e-reports/smoke.json npx playwright test -c playwright.config.ts --reporter=list,json
node scripts/web-e2e/evidence.mjs web-e2e-reports
```

Run the database suite only against a fresh loopback database named `khata_daily_ledger_test`. Use the fixture administrator connection through `KHATA_DAILY_LEDGER_TEST_URL`, `KHATA_WEB_BACKEND_BROWSER=1`, and set `KHATA_E2E_DB_EVIDENCE_FILE` to a new file called `reconciliation.jsonl` in the report directory. The browser test starts a test Vite server bound to 127.0.0.1:4194 and checks the real HTTP gateway, PostgreSQL RLS, save, edit, second-owner isolation, rejected expired auth and reload. It does not connect to live Auth or data. Run:

```sh
mkdir -p web-db-reports
npx vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts --reporter=default --reporter=json --outputFile.json=web-db-reports/database.json
node scripts/web-e2e/database-evidence.mjs web-db-reports
```

Default deterministic seed is `20261205` for 24 operations. Nightly uses the IST date as the seed and expands to 96 operations. To reproduce, set `KHATA_ACCOUNTING_SEED` to the recorded integer and `KHATA_NIGHTLY_ACCOUNTING=1` for expanded runs. Expected totals use independent BigInt arithmetic, and SQL sums persisted postings by account and date.

## Reporting and retention

Browser JSON and logs, PostgreSQL evidence, and browser traces/screenshots are retained on GitHub for 14 days. The aggregated sanitized report records exact SHA, branch, IST time, trigger, run URL, per-case disposition, seed and reconciliation for 30 days. Raw traces remain in GitHub. The Drive uploader sends only the sanitized manifest to the dedicated Playwright folder and checks SHA-256 on readback. It stays off unless the repository variable `KHATA_E2E_DRIVE_ARCHIVE` is `enabled` and a valid short-lived OAuth bearer is supplied as `KHATA_E2E_DRIVE_ACCESS_TOKEN`. A secure recurring token provisioner and folder authorization are required before enabling nightly archival. The current session did not configure live archival.

## Acceptance boundaries

Managed Google and email verification, real business test tenants, the complete functional control map, approved pixel baselines, and multi-device/physical Android acceptance remain separate. Use isolated synthetic accounts for any future managed verification. Do not use customer accounts or production databases. A browser run does not certify a signed Android bundle or a release.

If KNIP fails with the known raw-transfer allocation error, use `KNIP_DISABLE_RAW_TRANSFER=1 npm run quality:knip`. The compiled Daily Ledger inline fallback is local only and cannot certify HTTP, service-worker, real Auth or database behavior.

## Portable synthetic PWA storage checks (OP-23)

From a clean checkout with locked dependencies and Chromium, run
`node tests/local-db/pwa-vault-browser-test.cjs` and
`node tests/offline-integration/pwa-atomic-browser-test.cjs`.
Both discover the repository from their script location. An optional argument
selects another Khata checkout with its own dependencies. An independently
verified local Chromium from the same Playwright revision may be selected with
`KHATA_CHROMIUM_EXECUTABLE`. These are local synthetic IndexedDB/WebCrypto
checks with disposable profiles, not a hosted gate or Sync v2 activation.

The compiled Lottery relay scenario also checks the primary Customer View tabs. A server-accepted publication appears under its exact seller organization in Sent by me, and a locally saved incoming snapshot appears under its supplier in Sent to me. Opening either row reads that snapshot only; no other party or draft is displayed. Recipient acknowledgement remains a separate state from publication and does not cause a duplicate. Owner changes and last-twenty running-balance boundaries are covered by focused component tests. Installed-device acceptance remains separate.

The Lottery Save → Same Copy scenario uses a genuine posted Customer Sale through the application and the actual accounting service behind the synthetic gateway. No empty first delivery, no unposted draft trigger, no duplicate publication or cross-organization row; neither an existing pre-seeded incoming statement nor an ACK alone counts as a successful end-to-end test. The independently signed-in second browser must store and open the exact transmitted revision, then reopen it after reload. The registry maps this to the existing Android acceptance plan without claiming device execution.

Lottery QR: the pinned ZXing loop re-attempts 200 ms after a failed frame (previously 500 ms). The timer-only unit test uses the real scan loop: two misses account for 400 ms of scheduled waiting instead of 1,000 ms, without claiming camera or device speed. The dedicated mobile/desktop Results case decodes a generated QR from a previously blank synthetic stream and asserts exact values, camera teardown and no result lookup. Real Android focus, CPU/battery and printed-ticket success still require physical acceptance.

Lottery QR follow-up: continuous focus and exposure are optional capture preferences. The 200 ms retry remains, with normal center and full-frame reads first. Only after normal failure, a low-contrast center may get a single extra decode per second at a bounded size. A generated barely contrasting QR has an explicit normal-decoder negative and an exact recovered payload; a flat/noisy frame does not produce a ticket. Compiled browser proof requires exact numbers, camera release and no result lookup. Physical focus/latency and behavior in dim conditions still require Android testing.

### Khata business report and overview control evidence

The named Khata home card opens the expected company. Cash rejects a second page from a different journal revision without showing partial movements. Explicit Retry reads the same company and date and restores the complete view. Account choices are cash-only; selecting Reserve cash filters movements and shows its closing balance; All accounts restores the complete movements and closing balance. The launcher callback is proven only for Khata. The recovery case uses a synthetic protocol fixture, not a live tenant.

The overview scenario asserts receivable and cash movement drill-down by exact party IDs, Back to list restores the original scope, and Back to home reopens the overview. The business reports scenario checks Today and both custom bounds against the exact read request, plus ordinary expense category, subcategory, payee, date, reference and note against the posted command. The exact ledger fixture remains synthetic. Shared control IDs are not a claim that every caller, all date presets, or a physical Android device was tested.

Batch 09 adds 12 previously unmapped controls from optional expenses and stock transfer. Chromium mobile and desktop in English, Bengali and Hindi verify stored schedule mode and dates, saved-profile list/edit/cancel, bank posting, exact stock transfer route/date/quantity, destination reset/exclusion and source/destination counts. This is synthetic browser evidence, not physical-device acceptance.

Batch 10 adds four verified Daily Ledger controls from Debts & Dues. Fixed-context Receive rejects a cleared obligation without writing, then settles the exact receivable and moves fixture cash from ₹1,080 to ₹1,105. The party list toggles payable-only amounts, opens the selected statement, downloads its named PDF, and returns to the same list without writes. Both cases use authenticated synthetic records in Chromium mobile and desktop (development shell, compiled PDF); no physical Android acceptance.

Batch 11 maps the production form, type, item, receiving godown, quantity, note, Save and expandable history to the existing synthetic Chromium scenario. It checks exact output identity and values, a zero-quantity no-write, exactly one output write and history expansion/collapse. This is not physical device, production data, or accounting correction coverage.

Batch 12 exercises the exact production date, Edit after a definite rejection, and Retry after acknowledgement is lost. The synthetic gateway retains one posted record, and browser reload resumes the same immutable command without a duplicate write. The remaining Production report-read Retry is not covered by this evidence.

Batch 13 adds executable Masters mapping for item Edit, Cancel, code, rate and search. The shared search identity is promoted only after both Items and Parties hide a nonmatch and restore the matching row; neither search writes. The item proof asserts exact stable item/company identity, code and minor-unit price, zero writes on cancellation and persistence after reload. Synthetic compiled Chromium only.

Batch 14 maps the party address, email, credit-limit, credit-days and Cancel controls. On both compiled browser profiles, synthetic changes are first discarded without a write, then saved to the same exact party and company with the correct credit in minor units and no change to opening balance semantics. Reopen after reload proves persistence.

Batch 15 binds the party link in the voucher, nested ledger Back callback, and PDF/Excel controls to compiled browser evidence. The report request uses the actual voucher cutoff for the same company and party. The PDF input and actual downloaded file header, XLSX worksheet, in-scope amount, exclusion of a deliberately later entry, and no write on viewing/exporting/returning are verified in both viewports. Hosted and physical acceptance are separate.

Batch 16 / Quality #415: a slow transfer acknowledgement reproduces the old test failure because mocked stock changes before the UI refresh and an early filter selection is reset by the refresh. The regression now gates the interaction on the refreshed exact-company report showing both warehouse quantities, keeps the original UI assertions, and verifies stock search without another write. No timeout or application behavior changed.

- Batch 17 (stock recovery/detail): existing BN/HI/EN stock scenarios assert a failed scoped read never displays stale stock, Retry rereads the same scope without posting, Feed detail shows Main 3 kg and Shop 2 kg, and Back restores aggregate 5 without posting. Real device and hosted certification are separate.

- Batch 18 (Business Reports): mobile/desktop coverage for all six summary drill filters and totals, exact bill reference and payment movement drill-down, and read-only recovery after a mixed snapshot. Mutation callbacks for the embedded detail components remain open.

- Wide mapping checkpoint: reviewed exact source positions and handlers for the remaining registered scope before testing. Business reports, inventory and expense selector now verify inventory disclosure, actual item selection and the expense picker’s toggle, keyboard dismissal, focus exit, catalog-only add and option selection. No posting from these flows. Open controls remain open; static inventory is not acceptance.

- Quality #416 remediation: scope-preserving Customer View fallback and same-company/party deduplication; QR camera capture, error preservation, no unexpected result lookup. No check or threshold changed.

- Recipient recovery journey: save-before-ACK and offline view remain intact. The saved table scrolls independently while the Close link action remains in viewport. Same-link resync preserves copy; canceled revoke sends nothing and confirmed revoke hides the copy.

- Daily Ledger Household journey: summary open/close, one-off/recurring form cancellation, selected month/group, date-scoped settlement export and exact paise/obligation identity run on phone/tablet/desktop preview. No physical or production claim.

- Home date → History journey: freeze fixture on Jan 15. Previous month selects Dec 31 and exact backdated ₹12.34; cancel preserves it, invalid future date is rejected, Dec 30 shows zero, and returning to January shows Jan 15 and ₹2,062.34. Mobile/tablet/desktop preview; no financial writes from date controls.

**Daily Ledger base-preview budget journey** (`ledger-accounting-09`): Home Budget chart and focus return; month/year selectors including a prior-year expense; disabled future year month; real January detail at ₹350 versus December at ₹42.25. This does not certify R3-specific controls or Android.

**Daily Ledger R3 Budget master taxonomy** (`central-daily-r3-category-master`): cancel, explicit parent vs subcategory shortcut, historical ID preservation on rename, retirement confirmation and immediate active picker refresh. Synthetic authenticated Central only; no journal writes.

**Party statement export** (`central-daily-party-statement-01`): disabled exports with an empty party, exact PDF and share-download fallback, and selected-party print with verified issuer and closing ₹70.00. Browser print is intercepted at the print boundary; no OS sharing/printing, journal write, or physical Android implied.

**Base-preview Home shortcuts** (`ledger-accounting-07`): direct People and Bills cards select the proper lists, Home keeps ₹2,050 at baseline, and date/Recent callbacks reach the verified historic receipt and range. R3/native shortcuts are separate.

**Household bill exact selection and search**: `ledger-accounting-08` verifies the nested bill, selected bill’s initially empty print table, case-insensitive settlement search, empty-result export guard and canceled reversal. The shared search signature also has the independent People instance in `central-daily-party-statement-01`.

**Lottery Customer View sent/received parity:** flat ordered list -> scoped ledger -> day card. The same published bytes drive both parties; one receipt has no number, multiple receipts are separate, unavailable historical splits are not assumed, and old clients receive the v1-stripped envelope. Local Edge implementation requires separate approved deployment; no SQL migration or Sync v2.

### Workspace menu return boundary

`central-workspace-menu-return-01` exercises the compiled Khata Boi and Lottery module menus on phone-sized and desktop Chromium. Enter opens the menu, Escape closes it and returns focus without switching modules, and Main home explicitly returns to the launcher with the same central customer identity (no logout or create). The Books routes and demo-only tutorial toggle are not inferred to be covered.

**Official Gazette on the web** (central-lottery-results-gazette-web-01): mobile and desktop Chromium verify a pending slot has no action, the Sikkim button POSTs the exact selected date and Download fields, and the direct Gazette link opens by GET. Official endpoints are intercepted; live publication and native PDF handling are separate.

**Legacy Customer View statement pages** (central-customer-statement-01 to -03): the exact same party and date range are requested at offsets 0, 100 and 0, on mobile and desktop Chromium in Bengali, Hindi and English. End-of-list controls are disabled correctly; row 101 retains the ₹111.00 closing balance. This is not the newer synced statement card path or hosted acceptance.

**Legacy Customer View invitations** (central-customer-legacy-invitations-01): two same-agency pending links are tested individually; pending and outgoing data do not open statements, and only exact accepted or declined IDs change in the browser fixture. Reload does not repeat a mutation. Hosted and current relay authorization remain separate.

**Results broadcast** (central-lottery-broadcast-lifecycle-01): current-draw metadata gates the player, iframe load clears the loading state, fallback opens the exact verified ID, and Escape/Close unmount playback. Mobile and desktop browser fixtures do not contact YouTube or certify real broadcasts.

**Scanner exit paths** (central-lottery-scanner-exit-01): manual fallback and Escape both release synthetic browser camera tracks, restore focus, preserve manual ticket fields and draw, and make no lookup request. This does not replace physical Android camera acceptance.

**Lottery master account links** (central-lottery-01): normalize the typed Orbis ID, invite the exact seller, cancel without sending, confirm one exact link revocation, and reopen with the link gone. An unrelated pending link remains pending; the seller is still present and subsequent daily and payment totals reconcile. Browser fixture only, not live or native relay certification.

**Stock transfer lost acknowledgement** (central-stock-transfer-01 to -03): after the synthetic store commits once, drop the response. Retry sends the identical command, the report shows exactly 3 kg and 2 kg in the two godowns, and the item ledger opens and returns without another posting. Three languages and two browser profiles; this is browser request evidence, not hosted inventory persistence or native certification.

**Bill number retry and PDF share** (central-bill-share-01): repeat the exact purchase number request without posting, prepare on demand, and confirm the browser share fixture receives the same PDF digest as the download. Cancellation preserves the prepared file and does not create a second posting. Real browser/device share delivery is not asserted.

**Variable scheduled expense: actual bill and void** (central-optional-expenses-01 to -03): draft-to-list makes no write; a dated ₹80.25 bill creates due without a cash or expense posting. A separately dated ₹30.00 payment leaves ₹50.25 due. Canceling the second confirmation keeps that state; confirming void retains the payment and restores ₹30.00 advance without touching the other schedule. The real model runs in the synthetic browser gateway; no hosted mutation or Android certification.

**Expense disclosures and paging** (central-business-reports-01): open and close exact total/category breakouts; page through a 51-row synthetic ledger and verify search resets pagination. Open precisely scoped final-row payment and reversal drafts and cancel without posting; the only expense write remains the earlier intentionally saved bank expense.

**Company payment and invoice settings** (central-company-settings-01): open and close both panels; Cash and Bank types stay locked, and an unnamed new account emits no write. Save an exact company-scoped inactive custom cash account, invoice header and modern template, plus Sales/Purchase/Expense number modes and next serials. Return and reopen to verify values without invoices or accounting movement. Compiled mobile and desktop Chromium fixtures only.

**Accounting policy and company management** (central-company-policy-01): exact policy text for all eight sections expands and collapses, and Back returns to Settings. The company management disclosure opens and closes; two confirmations with a mismatched typed company name emit no retirement request. Successful retire/restore remains separately unmapped.

**Stored purchase bill detail** (central-bill-share-01): expand and collapse the exact printed bill, follow its item to the scoped ledger, and return to the same record. Edit quantity to 3 at ₹50.00, apply ₹5.00 discount and ₹40.00 settlement; remaining is ₹105.00. Escape leaves the original ₹100.00 and sends no correction.

**Stored expense lines and payee ledger** (central-khata-expense-line-correction-01): the linked payee ledger uses the exact company and original expense date, excludes later rows and never asks for inventory. Back returns to the same record with no write. Editing description, quantity and rate yields ₹105.00 gross; a ₹22.50 discount sends exactly ₹82.50 against the same original entry after both confirmations. The adjacent line-less correction remains separately tested.

### Optional profile details

The synthetic profile journey proves exact alternate phone, date of birth and privacy preference submission only on Save, then reads them back on the same ORBIS ID after reload. No production account is involved.

### Party identity and opening balance direction

The synthetic Masters journey checks reuse of the exact matching party without a duplicate write, explicitly saves a two-way party with a supplier opening balance on the same ID, and proves readback after reload. More menu coverage is scoped to Items, Parties and Themes.

**Khata item removal** (central-masters-item-removal-01): either confirmation can be canceled with no delete request. Accepting both submits one request for the exact item/company and the item remains absent after reload. Synthetic browser fixture, not physical Android or live deletion.

**Scheduled expense opening advance** (central-scheduled-opening-01): opening amount, direction and date survive disclosure collapse, one explicit save and reload. ₹250.75 advance is sent as -25075 minor units to the selected company; no journal posting occurs. Canceling a later edit leaves the amount unchanged. Compiled mobile and desktop fixture only.

**Seller statement parity** (central-seller-statement-parity-01): same posted ₹526.50 bill and ₹500 in two receipts; ₹26.50 day delta and ₹126.50 carry-forward closing in both views. Draft not shared; working owner ledger retains it. Customer 20-calendar-day view preserves prior balance, owner times are not sent, and Balance fits on phone. PDF is the scoped landscape export. Sales-only columns are asserted separately in central-lottery-01.
