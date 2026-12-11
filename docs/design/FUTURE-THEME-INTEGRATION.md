# Future Daily Ledger design integration roadmap (documentation only)

No current common theme, default, import, broad CSS refactor, route change or automatic preference migration. Current module designs and print/native controls govern. This roadmap links to the exact annotated token/fixture evidence in [ORBIS-DESIGN-BASELINE.md](ORBIS-DESIGN-BASELINE.md) and the [machine-readable registry](future-theme-integration.json). The companion display inventory provides individual screen states and canonical controls; this document groups candidate future presentation boundaries, not pixel alignment.

## Feasibility and existing theme compatibility

- **Existing behavior:** App.tsx data-theme/data-font/data-view/data-android-local; use-theme.ts glass default and saved blue/smart; theme.tsx choice & khata-theme event; font-preference.ts independent lottery-classic/khata-classic/orbis-modern local choice, khata-font + storage event.
- Actual local keys: `orbis.khata.theme.v1`, `orbis.khata.font.v1`. Do not reuse those keys for silently opting a module or existing customer into a new theme. Preserve load/error fallback and font selection independently of appearance.
- App CSS already has scoped variants, e.g. smart appearance sets #2456a5 brand/#193454 ink/#edf3fb surface while neutral Daily Ledger has its own white shell. The route/container exposes integration scoping, not active shared V1 tokens. The CSS cascade includes multiple local and native overrides.
- **Future architecture, requires separate approval:** semantic aliases per route/module to a versioned gated token set, not global default selectors; preserve per-module/native, table density, print and high contrast/focus overrides. Make component chrome pure/presentational via slots, with navigation/authorization/accounting passed by current owners. Prefer CSS logical properties and stable responsive/touch/keyboard behaviors. New token names remain proposed only.
- **Rollback:** turn off the explicit adopter scope and restore prior versioned aliases, leaving old preference keys, accounting/network state, source refs and approved evidence intact. No database or session migration is part of the theme.

## Sequenced owner decisions and verification

- **F0 Freeze and crosslink:** No visual changes; establish source/approval map, opt-in requirements and deterministic pixel/geometry fixtures first.
- **F1 Inactive scoped assets in isolated preview:** Separate owner implementation approval; derive tokens as data only and prove no default/public style changes. Test legacy keys and old snapshots.
- **F2 One Daily Ledger donor extraction:** Exact visual-equivalent code extraction (including overrides, safe areas, focus); no re-theme. A separate approved pilot scope and rollback.
- **F3 Selected overlap adopter pilot:** One owner-chosen reversible module slice (e.g. opt-in Settings shell) with frozen module references, non-goal exclusions and regression evidence.
- **F4 Individually approved module tranches:** Select Khata, Lottery Books, Results and Customer View independently. Designs/controls/translation/print/authorization preserved unless explicitly approved. No automatic rollout.
- **F5 Native/PWA and cross-platform release acceptance:** Separate authority, real device and browser matrices, persisted-preference and rollback evidence. No VDCG/OMAIR mandatory gate change without approval.

Across each separately approved tranche require 320/360/390/430/600/768/800/1024/1280/1366/1440/1920px, narrow viewports/split-screen and landscape, real rotation/keyboard/safe areas, zoom and expanded text, bn/en/hi, focus/input-mode/release, disabled/error/loading, page/table scroll and legacy appearance/font parity. Deterministic approving fixtures match installed/browser engine, language, font and viewport; do not imply every named module already has an approved equivalent screenshot. Native PDF/IME and tablet accessibility are independent acceptance, and missing golden remains a report-only gap. Preserve existing OMAIR/coverage and Date+money/restore/security gate evidence; no altered financial rules, production output, VDCG governance or Sync activation.

## Migration bindings

17 scoped future bindings. Each includes actual source files to inspect and existing regression entry points; anchor examples are source declarations, not computed screenshot certification. The A–Z display map retains screen-specific route states and ids; maps join using existing feature IDs and must not alter 899 control dispositions or 31 physical deferrals.

### T01 Shell: startup, launch, public Welcome and logout
- Current route and values: lazy EntryApp → welcome; private logout → signed-out Welcome. Global root #152347 on #edf2ff; dark Welcome with 26–38px clamped heading and blue/paper art; welcome changes layout at 600px.
- Correspondence/reuse: V1 shell background/content/container and entry/back contract. shell surface, localized top bar, safe-area gutter.
- Future files/dependencies: `src/main.tsx`, `src/EntryApp.tsx`, `src/App.tsx`, `src/App.css`, `src/index.css`, `src/responsive-shell.css`, `index.html`.
- Keep: Keep brand/illustration and logged-out controls; preserve cold-start fallback, explicit language selection and logout. Do not replace splash assets.
- Risk and acceptance owner gate: Lazy hydration paint, signed-out data leakage, truncation with enlarged bn/hi, duplicate live-region focus and native safe-area ownership. Separate opt-in Welcome design decision; no current equal-fixture golden.
- Sequence: F0 → F1 → F4 → F5. Canonical features: ROOT-ROUTES, GUIDE-LOCALE, OFFLINE-PWA, OFFLINE-ANDROID.
- Existing regressions: `src/EntryApp.test.tsx`, `src/App.test.tsx`, `e2e/smoke.spec.ts`, `e2e-central/account.spec.ts`, `e2e-central/pwa.spec.ts`.

### T02 Login, signup, recover, Google and visibility controls
- Current route and values: login view / AccountForm states; account-recovery flow. Login form retains input size 16px; 44px password reveal, #556985; Google #1f1f1f on #fff with 8px radius and scoped 400px form max.
- Correspondence/reuse: V1 shared form field spacing/labels and focus; not a spec for credentials or Google UI. FormField/ActionButton styling adapter (not credential logic).
- Future files/dependencies: `src/App.tsx`, `src/auth/AccountForm.tsx`, `src/auth/GoogleAccountButton.tsx`, `src/auth/account-password.css`, `src/App.css`, `src/responsive-shell.css`.
- Keep: Preserve Google branding, password visibility, modes, signup, recovery, session states, accessibility labels and current viewport orientation patterns.
- Risk and acceptance owner gate: Narrow width/keyboard clipping, disabled/loading precision and accidentally resetting draft/account identity. Owner decides future visual treatment per form; managed Google behavior and physical WebView require real acceptance.
- Sequence: F0 → F1 → F4 → F5. Canonical features: AUTH-SESSION, AUTH-GOOGLE, AUTH-RECOVERY.
- Existing regressions: `src/auth/AccountForm.test.tsx`, `src/auth/GoogleAccountButton.test.tsx`, `src/auth/AppSession.test.tsx`, `e2e-central/account.spec.ts`, `e2e-google/account.spec.ts`.

### T03 Account and module chooser / shared launcher
- Current route and values: workspace; module menu and CompanyGate. Workspace identity panel has #193c78→#3265bb→#5876cf gradient, 22px corner; cards 18px/90px minimum, mobile <=380px compacts.
- Correspondence/reuse: V1 scoped Modules control and local expandable menu; no approval to remove launcher cards. Several reusable menu button/heading and menu focus behaviors, not selection policy.
- Future files/dependencies: `src/App.tsx`, `src/WorkspaceCards.tsx`, `src/WorkspaceMenu.tsx`, `src/WorkspaceGreeting.tsx`, `src/ModulePicker.tsx`, `src/auth/CompanyGate.tsx`, `src/App.css`, `src/workspace-cards.css`, `src/responsive-shell.css`.
- Keep: Preserve account and company boundaries, real ORBIS ID, sign-in checks, module visibility/role and distinct Back/Main Home.
- Risk and acceptance owner gate: Different ownership context across module changes; keyboard navigation and reopened menu focus; Android launcher-specific display overrides. Owner approves future launcher appearance, identity panel and any token exceptions.
- Sequence: F0 → F1 → F4 → F5. Canonical features: ROOT-ROUTES, KB-COMPANY, GUIDE-LOCALE.
- Existing regressions: `src/WorkspaceCards.test.tsx`, `src/WorkspaceMenu.test.tsx`, `src/ModulePicker.test.tsx`, `src/auth/CompanyGate.test.tsx`, `e2e-central/account.spec.ts`.

### T04 Khata shell, dashboard, metrics and bottom navigation
- Current route and values: khata → home/dashboard → accounts sections; nested BooksNavigation. Khata has green gradient #07574c→#0b776b, #f4f8f6 shell, sticky 66px header. At ≥600px up to 1200px and sticky toolbar; ≥900px four metrics.
- Correspondence/reuse: V1 header, content scrolling, summary metrics and footer techniques. Header, semantic numeric metrics and ActionBar contracts (slots), not a shared route list.
- Future files/dependencies: `src/App.tsx`, `src/BooksBottomNav.tsx`, `src/demo/DemoWorkspace.tsx`, `src/demo/Dashboard.tsx`, `src/demo/DashboardMetrics.tsx`, `src/accounting/OverviewDetails.tsx`, `src/demo/design.css`, `src/accounting/accounting.css`, `src/responsive-shell.css`.
- Keep: Preserve Khata’s own metrics and navigation placement; distinguish intended selected state vs input-mode hover and keyboard focus.
- Risk and acceptance owner gate: Desktop sticky toolbar must not become mobile footer by inheritance; aliases must not move totals or shortcut logic. Owner approves any future full appearance change or desktop navigation change.
- Sequence: F0 → F1 → F4 → F5. Canonical features: KB-COMPANY, KB-REPORTS, KB-RECEIVE-PAY.
- Existing regressions: `src/demo/Dashboard.test.tsx`, `src/accounting/OverviewDetails.test.tsx`, `e2e-central/overview.spec.ts`, `e2e-central/dashboard-details.spec.ts`.

### T05 Khata purchase/sale, receipt/payment, record correction and expense
- Current route and values: khata Books: purchase/sale/payment/receive/expense; detail/edit/reverse. Books --ink #162440, --muted #65748e, --edge #dce5f1, --accent #344dd8; 46px fields; dense memo table wraps; 420px form wrapping and 360px memo rules.
- Correspondence/reuse: V1 Business directional form, matching input styling and toolbar geometry, not its data fields or cash semantics. Field control density, supplemental balance label and modal framing adapters.
- Future files/dependencies: `src/demo/InvoicePage.tsx`, `src/accounting/Accounting.tsx`, `src/accounting/PaymentEntry.tsx`, `src/accounting/RecordDetail.tsx`, `src/accounting/RecordLines.tsx`, `src/accounting/Expenses.tsx`, `src/expense-profiles/ExpenseProfiles.tsx`, `src/accounting/accounting.css`, `src/demo/design.css`, `src/design.css`.
- Keep: Preserve invoice columns, review confirmation/reverse/zero handling, advances, stock posting, modal behavior and no forced draft defaults.
- Risk and acceptance owner gate: Do not substitute Daily Ledger cash accounting, strip actually required invoice fields, or change amounts/sign/permissions/dedup. IME, small widths and validation. Policy remains unchanged; owner approves future form structure and mandatory-field annotations, not a new financial model.
- Sequence: F0 → F1 → F4 → F5. Canonical features: KB-SALE, KB-PURCHASE, KB-RECEIVE-PAY, KB-CORRECTION, KB-EXPENSES, KB-FISCAL-NUMBERING.
- Existing regressions: `src/accounting/Accounting.test.tsx`, `src/accounting/PaymentEntry.test.tsx`, `src/demo/InvoicePage.test.tsx`, `e2e-central/bill-advance.spec.ts`, `e2e-central/optional-expenses.spec.ts`.

### T06 Khata masters and party ledger
- Current route and values: khata → masters / party activity / receivable-payable and outstanding. Books dense party list uses edge dividers; linked-party block has #f2f8ff→white gradient, #c6dceb edge, 14px radius and 40px controls.
- Correspondence/reuse: V1 searchable suggestion, detail row, card label and shared divider illustrative styles. SearchField, list/detail frame, dialog layout.
- Future files/dependencies: `src/demo/Masters.tsx`, `src/demo/PartyActivity.tsx`, `src/demo/PartyPhone.tsx`, `src/accounting/PartyLedger.tsx`, `src/accounting/LedgerExplorer.tsx`, `src/accounting/OutstandingPreview.tsx`, `src/customer-view/MasterPartyLink.tsx`, `src/accounting/accounting.css`, `src/demo/design.css`, `src/customer-view/customer-view.css`.
- Keep: Maintain stable IDs, edit/delete confirmations, contact actions, permission boundaries and authorized shared account links.
- Risk and acceptance owner gate: Matching by visual name rather than identity would be invalid; preserve language wrapping, callbacks and two-step actions. Future master styling approval; no conversion of master actions into Daily Ledger Business rollout.
- Sequence: F0 → F1 → F4 → F5. Canonical features: KB-MASTERS, KB-REPORTS, CUST-RELAY.
- Existing regressions: `src/demo/Masters.test.tsx`, `src/accounting/PartyLedger.test.tsx`, `src/customer-view/MasterPartyLink.test.tsx`, `e2e-central/masters.spec.ts`, `e2e-central/overview.spec.ts`.

### T07 Stock, transfers and company production
- Current route and values: khata → inventory/stock-transfer, production mode. Books grids, compact responsive filters; stock tables and internal horizontal scrolling; production save 48px/15px/700.
- Correspondence/reuse: V1 compact list, filters and form frame only. Filter bar and scroll containment with content exceptions.
- Future files/dependencies: `src/inventory/Inventory.tsx`, `src/inventory/StockWorkspace.tsx`, `src/inventory/StockTransfer.tsx`, `src/inventory/StockTable.tsx`, `src/production/Production.tsx`, `src/accounting/accounting.css`, `src/demo/design.css`, `src/App.css`.
- Keep: Preserve warehouse/location IDs, stock valuation, quantities/unit formats, warehouse transfers, optional godown and milk cost semantics.
- Risk and acceptance owner gate: Do not flatten an intentionally horizontally scrolling table into viewport overflow or obscure columns; print and safe actions separate. Owner approves shape per dense table while retaining needed information.
- Sequence: F0 → F1 → F4 → F5. Canonical features: KB-INVENTORY, KB-PRODUCTION.
- Existing regressions: `src/inventory/Inventory.test.tsx`, `src/inventory/StockTransfer.test.tsx`, `src/inventory/StockTable.test.tsx`, `src/production/Production.test.tsx`, `e2e-central/stock-transfer.spec.ts`, `e2e-central/production.spec.ts`.

### T08 Khata reports, bills, print, preview and file sharing
- Current route and values: khata → reports, report tabs, invoice document and print/share. Report grids and #d8e3ec shortcut frame; print paper separate (720px screen, 190mm print, 260mm minimum; exact print colors); three document templates.
- Correspondence/reuse: V1 shell menus/period controls/summary dividers; no V1 PDF/A4 or print design target. Period picker and screen-only report chrome; explicitly exclude paper tokens.
- Future files/dependencies: `src/accounting/BusinessReports.tsx`, `src/accounting/DateRange.tsx`, `src/accounting/ProfitSummary.tsx`, `src/demo/BillDesign.tsx`, `src/demo/PaperPreview.tsx`, `src/billing/BillShare.tsx`, `src/billing/memo.css`, `src/billing/paper.css`, `src/demo/design.css`, `src/App.css`.
- Keep: Protect print templates, effective date ranges, summary/ledger reconciliations, table scrolling and exported PDF layout/content.
- Risk and acceptance owner gate: Leaking global CSS into print, wrong report period, clipped multilingual cells, changed signed totals or export data. Separate owner print and PDF baseline approval if print is ever in scope.
- Sequence: F0 → F1 → F4 → F5. Canonical features: KB-REPORTS, KB-PRINT.
- Existing regressions: `src/accounting/BusinessReports.test.tsx`, `src/demo/PaperPreview.test.tsx`, `src/billing/BillShare.test.tsx`, `e2e-central/business-reports.spec.ts`, `e2e-central/bill-share.spec.ts`, `e2e-central/profit-reconciliation.spec.ts`.

### T09 Lottery account, companies, journal, seller/PWD, TDS and reports
- Current route and values: lottery → dashboard/journal/seller/PWD/cash/reports/settings/print. Lottery #f6fcff→#eaf2f7→#f7fcfa, 1200px wrapper; own sticky header, contextual metric colors, dense 5-column period switches and theme overrides.
- Correspondence/reuse: V1 header/menu, filter and semantic table ideas; not an equivalent Lottery design or data mapping. Menu/sidebar shape, FilterBar and numeric text adapter.
- Future files/dependencies: `src/lottery/LotteryPage.tsx`, `src/lottery/LotteryPreferences.tsx`, `src/lottery/LotteryWorkspaceHistory.tsx`, `src/lottery/LotteryCashDetails.tsx`, `src/lottery/SellerReceipt.tsx`, `src/lottery/CommissionStatement.tsx`, `src/lottery/lottery.css`, `src/App.tsx`, `src/responsive-shell.css`, `src/appearance.css`.
- Keep: Keep Lottery-specific ledger, draw dates, PWD/cash/corrections, seller receipts, recurring bill persistence and independent org IDs; preserve manual dialogs.
- Risk and acceptance owner gate: Dense historical columns and signed amounts subject to finance/inventory/ledger constraints; accidental recast of selected vs pressed paint. Owner-approved standalone Lottery appearance must not change until a distinct reviewed integration tranche.
- Sequence: F0 → F1 → F4 → F5. Canonical features: LOT-ORG, LOT-JOURNAL, LOT-REPORTS, LOT-SELLER.
- Existing regressions: `src/lottery/LotteryPage.test.tsx`, `src/lottery/ledger-layout.test.tsx`, `src/lottery/LotteryWorkspaceHistory.test.tsx`, `src/lottery/SellerReceipt.test.tsx`, `e2e-central/lottery.spec.ts`.

### T10 Lottery Results, publication, ticket/QR, live and PDFs
- Current route and values: results → result sheet/date/public document/ticket/scanner/live modal; native PDF activity. Results gradient #f5faff→#87a8cd; inner max 1000px; thresholds ≤360/≥760px; #315eac 3px focus; 44px header and special camera/player/dialog/print.
- Correspondence/reuse: V1 picker/back arrangement and dialog motion only; do not apply to result/state palette, disclaimer, viewer or native PDF. Nonmarketing header control adapters and focus behavior, no camera/PDF skin.
- Future files/dependencies: `src/lottery-results/LotteryResults.tsx`, `src/lottery-results/ResultSheet.tsx`, `src/lottery-results/TicketSearch.tsx`, `src/lottery-results/TicketScanner.tsx`, `src/lottery-results/LiveDraw.tsx`, `src/lottery-results/native-pdf.ts`, `src/lottery-results/results.css`, `android/app/src/main/java/com/orbisaideveloper/khata/LotteryPdfActivity.java`, `android/app/src/main/java/com/orbisaideveloper/khata/LotteryPdfPageView.java`.
- Keep: Preserve B layout scoped to Results, draw date/slot, QR validation, native PDF without escape to a browser, legal links, viewer size/caching and blocked cases.
- Risk and acceptance owner gate: Global theme cannot control PDF page or system-owned camera; distinguish publication latency, offline and no-result states. Owner must explicitly approve any Results design replacement; retain platform viewer contract.
- Sequence: F0 → F1 → F4 → F5. Canonical features: LOT-RESULTS, LOT-TICKET, LOT-LIVE, LOT-PUBLISH.
- Existing regressions: `src/lottery-results/LotteryResults.test.tsx`, `src/lottery-results/ResultSheet.test.tsx`, `src/lottery-results/TicketSearch.test.tsx`, `e2e-central/lottery-results.spec.ts`, `android/app/src/androidTest/java/com/orbisaideveloper/khata/LotteryPdfRendererInstrumentedTest.java`.

### T11 Customer View/public shared statement and relay
- Current route and values: customer → own links, period, balance and scoped statement; relay. Customer #f3f7fc; wrapper max 1280px; statement gradient #153f72→#2769a4; 1180px long table intentionally inner-scrolls; ≤420px compaction.
- Correspondence/reuse: V1 period picker/date, summary typography and thin separators conceptually; no approved equivalent statement layout. Read-only numeric summary and PeriodPicker adapters, optional scroll hint.
- Future files/dependencies: `src/customer-view/CustomerView.tsx`, `src/customer-view/StatementView.tsx`, `src/customer-view/ShareList.tsx`, `src/customer-view/relay/RelayPanel.tsx`, `src/customer-view/relay/RelayStatement.tsx`, `src/customer-view/customer-view.css`, `src/App.tsx`.
- Keep: Preserve state scoping, message/link redaction, separate own books/profiles, request/replay semantics and current hierarchy.
- Risk and acceptance owner gate: Privacy leakage from reusing unrelated launcher/session UI. Deliberate table overflow must not be removed; long bn/hi labels, empty/denied/error. Approve future Customer View version explicitly; never include cross-party data or unredacted screenshots.
- Sequence: F0 → F1 → F4 → F5. Canonical features: CUST-RELAY.
- Existing regressions: `src/customer-view/CustomerView.test.tsx`, `src/customer-view/StatementView.test.tsx`, `src/customer-view/relay/RelayPanel.test.tsx`, `e2e-central/customer-statement.spec.ts`, `e2e-central/statement-relay.spec.ts`.

### T12 Daily Ledger Home, budgets, debts/dues, personal, categories and exports
- Current route and values: daily → Home/Budget/Debts/People/Monthly Bills/History/Reports/Export. Scoped white #fff/#202124, live .ms-content max 760px, title 19px/750, 4 fixed semantically stated actions, <=350/<=720 CSS compact conditions; PDF/preview separate.
- Correspondence/reuse: Normative Registry V1 Home/shared-shell; preserve existing Budget internal layout. Donor: ModuleShell/ModuleHeader/ShellDialog/money metric/buttons; promote aliases only.
- Future files/dependencies: `src/daily-ledger/DailyLedgerShell.tsx`, `src/daily-ledger/DailyLedger.tsx`, `src/daily-ledger/WebDailyLedger.tsx`, `src/daily-ledger/AndroidDailyLedger.tsx`, `src/daily-ledger/CategoryMasterPanel.tsx`, `src/daily-ledger/LedgerDocumentActions.tsx`, `src/daily-ledger/daily-ledger.css`, `src/module-shell/ModuleShell.tsx`, `src/module-shell/module-shell.css`, `src/responsive-shell.css`.
- Keep: Preserve three home cards, five metrics, four bottom controls, signed information, local/online separation, actual back history and OP-22.
- Risk and acceptance owner gate: Reference example 960px is not permission to override 760px live. Avoid coupling old inner budget/personal panels to business or replacing IME/cutout behavior. Use as future donor without re-skinning it; approval required for new tokens and owner-exact per-state fixtures.
- Sequence: F0 → F1 → F2 → F5. Canonical features: DL-SHELL, DL-PERSONAL, DL-BUDGET, DL-DUES, DL-CATEGORIES, DL-EXPORT, DL-DIALOG-FOCUS.
- Existing regressions: `src/daily-ledger/DailyLedgerShell.test.tsx`, `src/daily-ledger/DailyLedger.test.tsx`, `src/module-shell/ModuleShell.test.tsx`, `e2e-central/account.spec.ts`, `e2e-ledger/accounting.spec.ts`.

### T13 Daily Ledger Business overview/details and direction-aware forms
- Current route and values: daily → Simple Business Accounts → detail or Collection/Expense; shared Receive/Payment. Compact unboxed rows with dividers, current business-specific chooser/form style; summary semantic amounts/tabular numerals.
- Correspondence/reuse: Registry V1 Simple Business Accounts and Receive / Payment; illustrative integrated preview; six diagnostic differences retained. Donor: compact period/filter pattern, aligned labeled amount/balance, form field adapter and detail list.
- Future files/dependencies: `src/daily-ledger/DailyLedgerShell.tsx`, `src/daily-ledger/BusinessOverview.tsx`, `src/daily-ledger/BusinessEntryForm.tsx`, `src/daily-ledger/business-overview.css`, `src/daily-ledger/business-entry.css`, `src/module-shell/module-shell.css`.
- Keep: Preserve stable row/action IDs, edit/delete only when supported, HOLD, correction/carry-forward, no payment/stock/GST insertion and no cash duplication.
- Risk and acceptance owner gate: Prototype uses synthetic capabilities not authorized in rollout; no reconciliations reset and no hidden backup/sync change. No new business approval. Approve any screenshot parity policy gap or broader writer availability separately.
- Sequence: F0 → F1 → F2 → F5. Canonical features: DL-BIZ-RECEIVE, DL-BIZ-PAYMENT, DL-BIZ-PARTY, DL-BIZ-CATEGORY, DL-BIZ-SUBCATEGORY, DL-BIZ-EDIT, DL-BIZ-DELETE, DL-BIZ-MASTER-LIFECYCLE.
- Existing regressions: `src/daily-ledger/BusinessOverview.test.tsx`, `src/daily-ledger/BusinessEntryForm.test.tsx`, `src/daily-ledger/DailyLedgerShell.test.tsx`, `e2e-central/account.spec.ts`, `e2e-ledger/accounting.spec.ts`.

### T14 Profile, security, switch account, appearance and about
- Current route and values: settings profile/edit; security + set/change; switch-account; appearance; about. Flat Settings for profile/security; 44px heading/back; settings font --orbis-ui-font; current glass/blue/smart and individual font preferences remain.
- Correspondence/reuse: Only V1 header/forms/focus analogies; AP-001-R02, AP-002-R01, SEC-001-R03 and SEC-002-R01 govern actual designs. Scoped surface + header and form adapters; preference compatibility read-only until separate rollout.
- Future files/dependencies: `src/App.tsx`, `src/settings-routes.ts`, `src/settings-child-back.ts`, `src/profile/CommonAccountProfile.tsx`, `src/profile/account-settings.css`, `src/auth/SecuritySettings.tsx`, `src/theme.tsx`, `src/use-theme.ts`, `src/font-preference.ts`, `src/appearance.css`.
- Keep: Preserve existing locked references, read-only identity, single-account Google link, About release label, locale and event/key semantics.
- Risk and acceptance owner gate: Theme reset or flash, HTML password/autofill incompatibility, stale identity on account switch, local storage failure modes. Owner approves opt-in name/default/preference migration and updated approved Settings references; none now.
- Sequence: F0 → F1 → F3 → F5. Canonical features: AUTH-SESSION, AUTH-GOOGLE, AUTH-RECOVERY, ROOT-ROUTES, GUIDE-LOCALE.
- Existing regressions: `src/App.settings.test.tsx`, `src/profile/common-profile-ui.test.tsx`, `src/auth/SecuritySettings.test.tsx`, `src/theme.test.tsx`, `e2e-central/account.spec.ts`, `e2e-google/account.spec.ts`.

### T15 Backups, restore/history, manual exchange, synchronization and offline
- Current route and values: settings drive-backup/synchronization; native Daily recovery panes; corresponding web unavailable/preview. White flat Android backup child views; web encrypted-Drive unavailable copy; native-only preview, separate Daily surfaces.
- Correspondence/reuse: V1 ShellDialog/menus are generic examples; BR-001-R02/BR-002-R01/BR-003-R01 remain governing references. Shared state message/panel and safe modal chrome only.
- Future files/dependencies: `src/native-local/DriveBackupPanel.tsx`, `src/native-local/CompanySyncPreview.tsx`, `src/daily-ledger/AndroidLedgerDrive.tsx`, `src/daily-ledger/AndroidLedgerLocalBackup.tsx`, `src/profile/account-settings.css`, `src/daily-ledger/daily-ledger.css`, `src/PwaStatus.tsx`, `src/App.tsx`.
- Keep: Preserve actual provider permission/status, disconnected/retry, grouped Khata/Lottery vs separate Daily, receipt/version/SHA/owner checks, existing independent restore boundaries and Sync v2 OFF.
- Risk and acceptance owner gate: Never represent synthetic consent as real Google access, add per-module fake restore, change archive limits/format or leak data into screenshots. Owner-mediated provider/physical validation and scope decision for any future UI. Settings/secret changes out of scope.
- Sequence: F0 → F1 → F4 → F5. Canonical features: BK-KHATA-LOT, BK-DAILY, TRANSFER-MANUAL, SYNC-V2, OFFLINE-ANDROID, OFFLINE-PWA.
- Existing regressions: `src/native-local/DriveBackupPanel.test.tsx`, `src/native-local/CompanySyncPreview.test.tsx`, `src/daily-ledger/AndroidLedgerDrive.test.tsx`, `src/daily-ledger/AndroidLedgerLocalBackup.test.tsx`, `e2e-central/account.spec.ts`, `e2e-central/pwa.spec.ts`.

### T16 Help & tutorials / overlays / public policy
- Current route and values: settings help and manual replay; public privacy, deletion and backup info. Manual-only tutorial overlay styled independently with reduced motion/static target behavior; standalone public pages and legal font stylesheet.
- Correspondence/reuse: V1 menu item and interaction outline ideas; later R02 manual help behavior still governing. Focusable dialog/help trigger/panel; separate legal primitive or no migration.
- Future files/dependencies: `src/TutorialGuide.tsx`, `src/HighlightTour.tsx`, `src/highlight-tour.css`, `src/highlight-steps.ts`, `src/privacy/PrivacyLinks.tsx`, `src/privacy/privacy.css`, `public/legal.css`, `public/privacy.html`, `public/delete-account.html`, `public/backup.html`.
- Keep: Preserve no auto-enablement, localized manual replay, full-target highlight and reduced-motion, legal URLs/copy/access.
- Risk and acceptance owner gate: A shared theme must not auto-show guidance, suppress focus, alter provider legal terms or use private screenshot geometry on public pages. Owner approves stop/start preview controls and any policy-page presentation separately.
- Sequence: F0 → F1 → F4 → F5. Canonical features: GUIDE-LOCALE, PRIVACY, ROOT-ROUTES.
- Existing regressions: `src/HighlightTour.test.tsx`, `src/privacy/PrivacyLinks.test.tsx`, `e2e-central/account.spec.ts`, `e2e-central/privacy.spec.ts`.

### T17 Native host, accessibility, PWA and isolated preview adapters
- Current route and values: native splash/WebView/root and Android back/insets; installed web shell; isolated Daily preview. Native launch #101b40; content rgb(248,250,252), WebView host owns system/cutout + IME padding; Daily web meta theme temporarily #ffffff. Installed web shell and native/PDF print behavior separate.
- Correspondence/reuse: V1 edge-to-edge safe area is a shell contract, not approval to recolor native splash/status everywhere. Inset/viewport responsibility document and opt-in telemetry-free scope boundary / future preview only.
- Future files/dependencies: `src/EntryApp.tsx`, `src/main.tsx`, `src/App.tsx`, `src/PwaStatus.tsx`, `src/native/platform.ts`, `src/responsive-shell.css`, `android/app/src/main/java/com/orbisaideveloper/khata/MainActivity.java`, `android/app/src/main/res/values/styles.xml`, `index.html`, `public/manifest.webmanifest`.
- Keep: Keep native host inset as primary owner where CSS env already applied; avoid double application; keep build flavor, clipboard/share/Back and accessibility; standalone preview cannot determine device features.
- Risk and acceptance owner gate: Web/browser width ≠ underlying physical display. API/IME/orientation differences need actual device acceptance; no APK or rollout. Physical first-open/rotation, IME, system bars, Back and public loading per supported OS; native launch approval separate.
- Sequence: F0 → F1 → F4 → F5. Canonical features: OFFLINE-ANDROID, OFFLINE-PWA, PLAT-ISOLATED-DL-PREVIEW, PLAT-PLAY-UPDATE, PLAT-NATIVE-SYMBOLS.
- Existing regressions: `src/native/platform.test.ts`, `src/EntryApp.test.tsx`, `src/PwaStatus.test.tsx`, `e2e-central/pwa.spec.ts`, `e2e-ledger/accounting.spec.ts`, `android/app/src/androidTest/java/com/orbisaideveloper/khata/AndroidPublicFlowsTest.java`.


## Canonical features with no separate customer theme target

- `ADMIN-FOUNDATION`: Upstream account and provider services cross this boundary; this registry maps local appearance, not Admin/Foundation UI. Keep their authentication and ownership contracts.
- `RELEASE-VDCG`: Private comparison workflow/evidence, report-only; not a customer UI theme target.
- `CI-REQUIRED-ENFORCEMENT`: Verification governance, not customer UI. No gate changes implied.
- `UI-CONTROL-ENFORCEMENT`: Inventory/governance, not additional visual surface; canonical IDs remain unchanged.
- `QA-LEGACY-PWA-HARNESSES`: Historical offline QA only; local PWA status/entry already mapped T01/T17. Do not theme test harness as product.
