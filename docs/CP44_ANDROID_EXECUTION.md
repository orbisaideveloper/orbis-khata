# CP44 Android execution map

EXTEND the existing Quality Centre. The registry supplies the exact flow for each ID. The following references name executable subsets or supporting tests. They do not grant acceptance. All candidate physical results start NOT_RUN. Missing permission means BLOCKED, interrupted or missing evidence means INCOMPLETE and a violated assertion means FAIL. Record PASS only for the exact verified scope. Never repeat the owner run per row.

## Evidence boundaries

One approved Test upgrade, one Run All and one Export full report cover all in-app rows. Keep the existing eight runs and both missing historic receipts. Do not reset, uninstall, change the primary actor, provision keys or activate sync. Simulated control receipts are in isolatedControls.rows. Accounting checks are in isolatedControls.logical. Both use synthetic inputs and remain separate from nativeLedger, nativeControls and the 226-case catalogue. The latter retains physical gaps.

## Closure procedures

### Instrumentation

Run the listed AndroidJUnit4 methods on a clean synthetic emulator for this source. Keep per-method XML, API, package and artifact digest. Fake Play is limited to the injected manager.

### Tenant

Requires separate owner permission and an isolated authenticated tenant. Use only synthetic parties with no customer links. Execute the registry flow, compare expected totals and scoped record counts before and after reopen. For delivery require isolated sender and recipient, one delivery, identical revision and ACK. Discovery never proves delivery. For read-only discovery issue no send or ACK.

### Device

Use an authorized disposable synthetic profile. Capture build, API, screen dimensions, locale, IME and insets. Perform the registry flow in both orientations and navigation modes where relevant. Compare fixed amount, IDs and counts before and after reopen. Record cold-start and save timings against an approved same-device baseline. Missing baseline stays incomplete.

### Sync

BLOCKED until explicit sandbox and protocol authorization. Never enable Sync V2 here. With a dedicated fixture queue only, compare operation IDs across offline save, reconnect, exact duplicate and conflicting retry. Require one posting and no conflict mutation.

### Backup

BLOCKED for real OS picker, credentials and Drive. With separate authorization use a disposable profile and empty isolated account. Export synthetic bytes, cancel before restore and check no writes. Verify damaged and foreign copies rejected, preview counts and restore twice with exactly one insert set. Compare stable IDs and balances. Never export keys.

### Browsers

Separate browser matrix. Require matching source and three engine receipts for the registry flow. No Android inference.

### Upgrade

After separate signing approval, install over the same Test package without clearing data. Run All once and export once. Compare retained digests and counts, legacy fixture IDs, original failed-receipt status and no duplicate posting. Missing historical evidence stays incomplete. Use synthetic upgrade fixtures only.

### Play

Keep ordinary Play separate. Require owner approval, eligible isolated account and lower Play-installed ordinary version. Follow docs/PLAY_UPDATE_ACCEPTANCE.md. A fake manager or QA sideload cannot close this gate.

### Run All

After authorized signed Test upgrade use the same Run All and full JSON export. Match package, exact source, version, seed, check values and unique IDs. Require cleanup and original receipts for historical certification.

## Exact cases

| ID | Closure | Execution source or scoped assertion |
|---|---|---|
| KH-AND-001 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidUserJourneyTest.java · opensLoginAndAllowsPasswordVisibilityToggleWithoutSubmittingCredentials |
| KH-AND-002 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidPublicFlowsTest.java · signupAndForgotPasswordScreensRequireNoBackendWrites |
| KH-AND-003 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidPublicFlowsTest.java · languageSelectionPersistsWhileNavigatingWelcomeAndLogin |
| KH-AND-004 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidPublicFlowsTest.java · legacyOnboardingLeavesHindiLoginQuietAndAndroidBackReturnsToWelcome |
| KH-AND-SELLER-FINAL-001 | Tenant | src/lottery/service.test.ts · lottery.seller.direct-post + lottery.seller.offline-reopen |
| KH-AND-PDF-001 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/LotteryPdfRendererInstrumentedTest.java · viewerOffersShareButNoDownloadOrExternalFallback |
| KH-AND-005 | Tenant | src/HighlightTour.test.tsx |
| KH-AUTH-001 | Tenant | KH-AND-OQE-ORACLE-AUTH-01 |
| KH-COMP-001 | Tenant | src/quality-centre/android-logical.ts KH-COMP-001 |
| KH-MAST-001 | Tenant | src/quality-centre/android-logical.ts KH-MAST-001 · e2e-central/masters.spec.ts · KH-AND-OQE-ORACLE-MASTERS-01 |
| KH-BILL-001 | Tenant | src/quality-centre/android-logical.ts KH-BILL-001 · KH-AND-OQE-ORACLE-KHATA-01 |
| KH-LEDG-001 | Tenant | src/quality-centre/android-logical.ts KH-LEDG-001 |
| KH-INV-001 | Tenant | src/quality-centre/android-logical.ts KH-INV-001 · KH-AND-OQE-ORACLE-STOCK-01 |
| KH-PROD-001 | Tenant | src/quality-centre/android-logical.ts KH-PROD-001 · e2e-central/production.spec.ts |
| KH-LOT-001 | Tenant | e2e-central/lottery.spec.ts · lottery.stockist.return + lottery.seller.combined-receipt + KH-AND-OQE-ORACLE-LOTTERY-01 |
| KH-EXP-001 | Tenant | src/quality-centre/android-logical.ts KH-EXP-001 · KH-AND-OQE-ORACLE-EXPENSE-01 |
| KH-REP-001 | Tenant | src/quality-centre/android-logical.ts KH-REP-001 · KH-AND-OQE-ORACLE-DOC-01 |
| KH-OFF-001 | Device | src/quality-centre/android-logical.ts KH-OFF-001 |
| KH-SYNC-001 | Sync | src/quality-centre/android-logical.ts KH-SYNC-001 · CompanySyncPreview + lottery.customer.reconnect-replay |
| KH-BAK-001 | Backup | src/quality-centre/android-logical.ts KH-BAK-001 · 24 simulated backup controls + eight repository probes + KH-AND-OQE-ORACLE-BACKUP-01 |
| KH-UI-001 | Device | src/daily-ledger/DailyLedgerShell.test.tsx |
| KH-VIS-001 | Device | Missing dedicated executor |
| KH-BROW-001 | Browsers | Missing dedicated executor |
| KH-PERF-001 | Device | src/quality-centre/metrics-sampler.ts (process observations only) |
| KH-SEC-001 | Tenant | src/quality-centre/android-logical.ts KH-SEC-001 |
| KH-AND-LIVE-001 | Tenant | android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidAuthenticatedAcceptanceTest.java · reviewerLoginAndIsolatedLocalMasters (Main skipped) |
| KH-AND-DAILY-001 | Device | src/daily-ledger/DailyLedgerShell.test.tsx |
| KH-AND-DAILY-002 | Device | KH-AND-OQE-NATIVE-01 (repository subset) |
| KH-AND-LOT-002 | Tenant | src/customer-view/MasterPartyLink.test.tsx |
| KH-AND-LOT-003 | Device | src/lottery/ledger-layout.test.tsx |
| KH-AND-LOT-004 | Device | src/lottery/ledger-layout.test.tsx |
| KH-AND-DUAL-QA-001 | Tenant | src/quality-centre/relay-synthetic.ts · khata.ledger.fixture-reopen + lottery.customer.reconnect-replay |
| KH-AND-FULL-QA-001 | Upgrade | src/quality-centre/khata-full-synthetic.ts · 10 fixtures + 13 oracles |
| KH-AND-FIXTURE-HISTORY-01 | Upgrade | src/quality-centre/fixture-history.ts · QualityCentreEntry.test.tsx synthetic eight-run replay |
| KH-AND-LEGACY-SELLER-RECOVERY-01 | Upgrade | src/lottery/seller-recovery-phone.test.ts |
| KH-AND-OQE-NATIVE-01 | Run All | src/quality-centre/native-ledger-quality.ts |
| KH-AND-OQE-LINK-READ-01 | Tenant | src/quality-centre/link-readback.ts |
| KH-AND-OQE-ORACLE-KHATA-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-PRICE-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-STOCK-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-DAILY-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-SBA-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-MASTERS-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-DOC-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-LOTTERY-01 | Run All | src/quality-centre/advanced-oracle.ts |
| KH-AND-OQE-ORACLE-BUDGET-01 | Run All | src/quality-centre/extended-oracles.ts |
| KH-AND-OQE-ORACLE-DEBT-01 | Run All | src/quality-centre/extended-oracles.ts |
| KH-AND-OQE-ORACLE-EXPENSE-01 | Run All | src/quality-centre/extended-oracles.ts |
| KH-AND-OQE-ORACLE-AUTH-01 | Run All | src/quality-centre/extended-oracles.ts |
| KH-AND-OQE-ORACLE-BACKUP-01 | Run All | src/quality-centre/extended-oracles.ts |
| KH-AND-SELLER-RECEIPT-RECOVERY-CP32 | Upgrade | src/lottery/native-receipt-ui.test.tsx |
| KH-AND-PLAY-UPDATE-001 | Play | android/app/src/test/java/com/orbisaideveloper/khata/PlayUpdatePolicyTest.java |
| KH-AND-PLAY-UPDATE-FAKE-01 | Instrumentation | android/app/src/androidTest/java/com/orbisaideveloper/khata/PlayUpdatesInstrumentedTest.java · 6/6 exact fake provider instrumentation cases · noUpdateOrImmediateOnlyNeverShowsFlexiblePrompt · offerLaterThenDownloadWhilePausedThenInstallLaterAndComplete · downloadFailureShowsRetryNotInstallAndClearsPromptOnPause · completeUpdateTaskFailureShowsRetryAndAllowsNextForegroundInstall · delayedInstallFailureShowsRetryAndLeavesNoInstallDialog · lateProviderFailureReplacesStaleOfferButNotAlreadyVisibleRetry |
| KH-AND-PLAY-UPDATE-LIVE-01 | Play | docs/PLAY_UPDATE_ACCEPTANCE.md |
| KH-AND-LOTTERY-OWNER-DAY-CP35 | Tenant | src/lottery/owner-day-correction.test.tsx |
| KH-AND-DL-BIZ-MASTER-LIFECYCLE | Device | src/quality-centre/android-logical.ts KH-AND-DL-BIZ-MASTER-LIFECYCLE · tests/daily-ledger/repository.test.ts |

### R3 — UTF-8 test-runner isolation (25 Dec 2026 IST)
GitHub Test run 51760871490 attempt 1 at eced20a30017a37740df107c8bb23c669f4cb754:
all 11 local OQE checks and 934 tests passed; the central browser suite passed
240/244 profiles. Bengali invoice and customer-statement PDF download names
were reported as "download" instead of their .pdf names in both views.
The new sterile environment used env -i without LANG/LC_ALL, selecting POSIX.
A real Chromium minimal download reproduces this exact filename loss under
POSIX; C.UTF-8 preserves the same original Bengali filename and ASCII name.
Pin UTF-8 without inheriting secrets and check actual ASCII/Bengali/Hindi PDF
names and bytes before running all registered browser/DB suites. Retain every
existing assertion and gate. Product code, accounting, persistence, Sync v2,
customer data and package version remain unchanged. Full certification and
signed V13 still require an approved fresh CI attempt on corrected source.
