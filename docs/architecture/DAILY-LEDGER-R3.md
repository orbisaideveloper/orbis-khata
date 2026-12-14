# Daily Ledger R3 integration and historical controls

The owner-approved reference HTML SHA-256 is `0b11b136e482e7ab516d626b95f1b586eb1ffbca966df0f61d53355daf0dc7ac`. Header, footer and balance use byte-identical approved texture files from its verified manifest. Latest header instruction: three-line menu left and Back right. The money engine, account stores, backup format, migrations and Sync V2 are unchanged.

R3 chrome is scoped to Daily Ledger. Same existing shell dialog keyboard handling, Home/History/Budget/People handlers, existing pending/receipt and correction mechanisms. Additional unrepresented controls are in More options. Existing Reports/Export/Business routes are not new writers. Account pills select a balance view, not another company; period income/outgo use the existing projection restricted to postings in the selected wallet; obligations retain their canonical cross-wallet meaning. Plain personal income/expense does not have a party-specific storage/policy contract. Linked dues use verified party IDs. Existing custom category/subcategory association behavior is preserved; no automatic unreviewed party-based categorization is introduced.

Prototype amounts, sample data, debit/credit logic and local storage are not copied. Static control mapping is not evidence of actual runtime execution; refer to the verified comparison and test pack. Removed or replaced physical affordances preserve history below. The current active registry is generated against actual source candidates.

## Replaced control fingerprints

- `src/daily-ledger/DailyLedger.tsx#e99b2962137cb7b0`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"priorInventory":{"id":"e99b2962137cb7b0","tag":"select","occurrences":1,"classification":"functional candidate"},"featureAssociation":{"control":"src/daily-ledger/DailyLedger.tsx#e99b2962137cb7b0","features":["DL-DUES"],"sourceLine":252}}
- `src/daily-ledger/DailyLedgerShell.tsx#22eefb085c08703b`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"priorInventory":{"id":"22eefb085c08703b","tag":"ModuleCard","occurrences":1,"classification":"functional candidate"},"featureAssociation":{"control":"src/daily-ledger/DailyLedgerShell.tsx#22eefb085c08703b","features":["DL-SHELL","DL-BUDGET"],"sourceLine":194}}
- `src/daily-ledger/DailyLedgerShell.tsx#54c38b30c751edd0`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"priorInventory":{"id":"54c38b30c751edd0","tag":"ModuleCard","occurrences":1,"classification":"functional candidate"},"featureAssociation":{"control":"src/daily-ledger/DailyLedgerShell.tsx#54c38b30c751edd0","features":["DL-SHELL","DL-BIZ-RECEIVE","DL-BIZ-PAYMENT"],"sourceLine":197}}
- `src/daily-ledger/DailyLedgerShell.tsx#f014b075a5b62a4e`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"priorInventory":{"id":"f014b075a5b62a4e","tag":"ModuleCard","occurrences":1,"classification":"functional candidate"},"featureAssociation":{"control":"src/daily-ledger/DailyLedgerShell.tsx#f014b075a5b62a4e","features":["DL-SHELL","DL-DUES"],"sourceLine":196}}

- `src/module-shell/ModuleShell.tsx#12b633bf561438fe`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"featureAssociation":{"control":"src/module-shell/ModuleShell.tsx#12b633bf561438fe","features":["DL-SHELL","DL-BUDGET","DL-DUES","DL-BIZ-RECEIVE","DL-BIZ-PAYMENT"],"sourceLine":149},"reason":"Only used by the superseded Daily Ledger shell; no other runtime consumer."}

- `src/module-shell/ModuleShell.tsx#4e9ced838b8087f7`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"featureAssociation":{"control":"src/module-shell/ModuleShell.tsx#4e9ced838b8087f7","features":["DL-SHELL"],"sourceLine":65},"reason":"Only used by the superseded Daily Ledger shell; no other runtime consumer."}

- `src/module-shell/ModuleShell.tsx#6a9be3a599a1867a`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"featureAssociation":{"control":"src/module-shell/ModuleShell.tsx#6a9be3a599a1867a","features":["DL-SHELL"],"sourceLine":63},"reason":"Only used by the superseded Daily Ledger shell; no other runtime consumer."}

- `src/module-shell/ModuleShell.tsx#cfa90ef55602c081`: {"priorDisposition":["central-daily-shell-01","central-daily-shell-02"],"featureAssociation":{"control":"src/module-shell/ModuleShell.tsx#cfa90ef55602c081","features":["DL-SHELL","DL-PERSONAL","DL-BUDGET","DL-DUES","DL-EXPORT","DL-BIZ-RECEIVE","DL-BIZ-PAYMENT"],"sourceLine":131},"reason":"Only used by the superseded Daily Ledger shell; no other runtime consumer."}

## Owner follow-up: one period picker in the Home row

The left period selector stays in place and opens the Monthly or date-range dialog immediately. The middle of that row displays the committed month name or start/end dates and reopens the same dialog. Today's date remains readable; All time has no date picker. Cancel, invalid input and future dates do not commit a new period. Wallet filtering, opening balances, date-based projections, business navigation and persisted commands retain their established boundaries.

R3's greeting already uses the device's local clock and refreshes on visibility change and every minute. Chromium fixtures compare Kolkata and Dhaka at the same instant and check the foreground refresh. Device locale controls wording through the app language, not through geolocation. No location permission or forced timezone was added. The greeting font grows slightly at each existing breakpoint without changing clock or accounting logic.

Historical period control transitions (OP-09 / OP-11 / OP-22, DL-SHELL, central-daily-shell-01):
- `bb54c46e9d7c2873` → `519d05c02ccfa633`: below-row picker button moves inline and displays the selection.
- `4f80c636baaf202a` → `5682bdc4bb8f6abe`: exact date form callback now commits Home mode on valid Apply.
- `fd9d6846cecdbffa` → `60986e4b6f239e3b`: same date validation form, explicit month/range rendering.

Owner visual refinement: use a compact calendar-picker label with a downward cue, not underlined link text. Preserve the control name, focus ring, target, committed period and all filter contracts.

## Corrective audit follow-up — 13 Dec 2026

- KC-01 withdrawn by the owner: keep the approved three-line hamburger and right Back arrow.
- The period ending on an earlier date shows a dated closing balance; the current period identifies the selected cash/bank wallet. Income and expense labels follow the existing projection, not the prototype's gross money movements. An all-account dues note accompanies a wallet selection. No allocation means no progress percentage.
- Bengali money uses Bengali digits on screen; existing report, history and statement documents retain their prior digits. No parsing, export routing, accounting, storage, permissions or Sync V2 change.
- Quick entries put amount and date together, followed by the existing categories and wallet. The category master is grouped only when the exposed hierarchy is usable; children appear only for a parent with applicable children. The internal category ID still uses the existing assignment path. Preview validates existing form input without writing or setting a pending entry. Edits clear the preview.
- Prototype-only generic party links, persisted party/category defaults, save-and-add variants and unsupported party totals are not copied. Loan flows retain immutable party IDs, available outstanding summaries and authorization. Live Settings, Backup, Help and Business HOLD controls override demo placeholders or sample data.
- The merged menu/form control snapshot supersedes DailyLedger.tsx#578ff7734e056814 (former submit-only form, evidence ledger-accounting-01) with #b73793b14773e18a (same submission plus preview invalidation, adds central-daily-shell-01). The historical display inventory is not runtime evidence.
- Visual evidence must distinguish equivalent states from diagnostic prototype differences. Installed Android upgrade and isolated restore from an authorized real owner backup remain separate release qualifications.

## Sequential owner review: Receive/Paid payment-entry page

Quick entries have a top searchable, immutable-ID party picker, a compact, direction-aware outstanding card and small Received/Paid controls. A party preview alone cannot attach to or convert an ordinary income/expense. Posting to a party requires deliberately selecting People and then an existing authorized loan/repayment action; date or party changes invalidate stale obligation selection. Switching a modified draft requires confirmation; pending input and retry remain protected. No new writer, stored party default, generic party association, backup schema, authorization, release or Sync V2 change.

The frozen HTML remains unchanged. Top picker position and the approved header differ intentionally. The app retains its existing entry kind, category, canonical preview/save and other required controls, instead of copying the demo writer or its Add another behavior. A real on-device approval and remaining R3 screens are separate. The prior 012B display snapshot is historical, not rewritten.

### Quick-entry control fingerprint transitions
- `src/daily-ledger/DailyLedger.tsx#17e18796ae2ddb35` → `src/daily-ledger/DailyLedger.tsx#b6c16f6ac8357e0a`; previous disposition {"occurrences":1,"kind":"unmapped"}.
- `src/daily-ledger/DailyLedger.tsx#ae88a2c4aa8f757e` → `src/daily-ledger/DailyLedger.tsx#23728592d2e822f8`; previous disposition ["ledger-accounting-07"].
- `src/daily-ledger/DailyLedger.tsx#b73793b14773e18a` → `src/daily-ledger/DailyLedger.tsx#967511d9de112ebd`; previous disposition ["ledger-accounting-01","central-daily-shell-01"].
- `src/daily-ledger/DailyLedger.tsx#86d942a9ef55a31b` → `src/daily-ledger/DailyLedger.tsx#c2f5678913f63187`; previous disposition {"occurrences":1,"kind":"unmapped"}.
- `src/daily-ledger/DailyLedger.tsx#dc867dc0adea506d` → `src/daily-ledger/DailyLedger.tsx#9072860d0f253805`; previous disposition {"occurrences":1,"kind":"unmapped"}.
- `src/daily-ledger/DailyLedger.tsx#693f0cd01cb1a6b9` → `src/daily-ledger/DailyLedger.tsx#0511a6f88a42c990`; previous disposition {"occurrences":1,"kind":"unmapped"}.

## Payment-entry owner's full layout follow-up

The shared Receive/Paid quick form follows the R3 field hierarchy: party and summary, direction, amount/date, category, account, description, then preview and aligned Cancel/Preview/Save. Existing secondary payment modes and category-master actions remain accessible as inline disclosure panels. A collapsed invalid field can be focused through its reopened disclosure. Preserve the actual posted fields and exact pending/retry/receipt behavior. No prototype Add another writer, financial rules, or other screen changes.

- `src/daily-ledger/DailyLedger.tsx#967511d9de112ebd` → `src/daily-ledger/DailyLedger.tsx#e5d3f5cb24a690cd` (DOM presentation or callback placement; behavior retained).
- `src/daily-ledger/DailyLedger.tsx#0a0b340af1adad2c` → `src/daily-ledger/DailyLedger.tsx#353fc82e2f33ac79` (DOM presentation or callback placement; behavior retained).
- `src/daily-ledger/DailyLedger.tsx#6b6a1759bed59591` → `src/daily-ledger/DailyLedger.tsx#d2c23d77c93620e0` (DOM presentation or callback placement; behavior retained).

## Owner's exact party-row correction

The later owner direction restores the frozen HTML order: selected-party summary, Received/Paid, then one inline Party name control with the approved person icon and add affordance. The exact R3 SVG arrow paths and three-language party-card copy are used. Name/phone search is inside the single input; there is no separate search box. Pointer, Arrow/Enter, Escape and clear-selection use stable IDs, and typing alone never selects or posts. Existing plain-vs-linked mode and existing payment writers are unchanged. Where the demo adds unsupported behavior, including Add another, keep the existing application actions rather than invent a writer. No other screen or release activity.

- `src/daily-ledger/DailyLedger.tsx#46ac469b19d058c3` → `src/daily-ledger/DailyLedger.tsx#ebbdc41659983807`: restored R3 placement/copy, existing action preserved.
- `src/daily-ledger/DailyLedger.tsx#bbf1cbbe587492e6` → `src/daily-ledger/DailyLedger.tsx#17c55166b31ae912`: restored R3 placement/copy, existing action preserved.
- `src/daily-ledger/DailyLedger.tsx#f95f2dba2c298b44` → `src/daily-ledger/DailyLedger.tsx#6975b35a3e763138`: restored R3 placement/copy, existing action preserved.

## Latest R3 payment action and routing correction

The owner approved route-bound entry: Quick Receive/Paid posts only ordinary income/expense even with a selected read-only party summary. No Other payment options or obsolete People-link note in this form. Dedicated dues and bill modes retain their existing writers. One live preview displays amount through the existing minor-unit parser and never writes. The approved Cancel, Add another and Save glyphs use the frozen R3 paths. Add another requests the same canonical save, waits for the exact receipt, preserves the same pending ID on retry, then keeps the direction and selected read-only party but remounts an empty draft. The compact category/subcategory area is the explicit owner-permitted exception. No extra journal, storage, account migration, Sync V2 or release action.

- `src/daily-ledger/DailyLedger.tsx#c2f5678913f63187` → `src/daily-ledger/DailyLedger.tsx#86d942a9ef55a31b`: scoped action/routing change; unrelated existing context preserved.
- `src/daily-ledger/DailyLedger.tsx#353fc82e2f33ac79` → `src/daily-ledger/DailyLedger.tsx#a7f37a2e49459fa0`: scoped action/routing change; unrelated existing context preserved.
- `src/daily-ledger/DailyLedger.tsx#e5d3f5cb24a690cd` → `src/daily-ledger/DailyLedger.tsx#53609596fc10f083`: scoped action/routing change; unrelated existing context preserved.
- `src/daily-ledger/DailyLedger.tsx#0511a6f88a42c990` → `src/daily-ledger/DailyLedger.tsx#fa19d2905b260b12`: scoped action/routing change; unrelated existing context preserved.

## Owner two-line category and first-action dropdowns

Quick Receive/Paid now uses one primary Category line and one Sub-category line only for a selected parent with children. Previously separate visible built-in and custom selectors share the same underlying command fields. Existing built-ins retain their exact key; a custom choice sends the existing default base category plus its stable master/child assignment (never infer a mapping by display name). Legacy label options are retained where the old label picker applied. Parent changes clear stale child selections. Add category/Add sub-category open the existing authorized category-store operation without posting money; selected parent and new category IDs remain stable. A root without children exposes Add sub-category in its primary list, not an extra row. The Party dropdown is one wide input and arrow; Add party is first inside and reuses existing person creation. No external Plus or More categories. Specialized or unauthorized modes are unchanged; the Add category choices require existing category-master and assignment capabilities.

- `src/daily-ledger/DailyLedger.tsx#f0bd0801b6700d18` → `src/daily-ledger/DailyLedger.tsx#82abcf7e19a16cad`.
- `src/daily-ledger/DailyLedger.tsx#af6f001a35d5fa04` → `src/daily-ledger/DailyLedger.tsx#086ff1809259eadc`.
- `src/daily-ledger/DailyLedger.tsx#9066792b9ea0f86f` → `src/daily-ledger/DailyLedger.tsx#f88dda92a4fbd2e8`.
- `src/daily-ledger/DailyLedger.tsx#917dcb7d3be1d3c7` → retired (former More categories disclosure).
- `src/daily-ledger/DailyLedger.tsx#1cbcaf194e03b865` → retired (former More categories disclosure).
- `src/daily-ledger/DailyLedger.tsx#fa19d2905b260b12` → `src/daily-ledger/DailyLedger.tsx#9b9a53ef4efc1d7b`.

### Selected-party statement review (14 December 2026 IST)
The existing immutable-ID party row includes the closing/directional amounts and opens the same party (no new routing or calculation). Compact preview uses the existing wallet, DD/MM/YY, received/paid, top closing and icon-only guarded actions. Opening balances without a wallet retain the actual opening-operation label. Full selected-party paper retains notes, running balance, range and totals; the filename belongs to the selected party. Existing permission, reversal confirmation, correction eligibility and privacy boundaries continue. No production, Play, push or Sync V2 changes.
Replaced row-button presentation fingerprints only: `a758b1710f9cee96` and `ca9620e3252ef242` (both previously `ledger-accounting-02`). The active replacements retain that scenario and add `central-daily-party-statement-01`; `HouseholdPanel.test.tsx` proves exact edit/delete IDs, guard, settlement arithmetic and isolation.

### Account-first statement heading (14 December 2026 IST)
Owner accepted the exact compact phone view and requested an export-only heading. Account name is read through the existing Central profile contract on explicit output and checked against the active signed-in ledger owner before and after lookup. Only the name is included; never email, phone, internal ID or a prior owner's name. Missing offline profile is stated explicitly without blocking authorized offline export; stale ownership stops export. Print and PDF share the same heading order (account, selected party, period); profile details never alter the selected-party source rows or filename. It identifies the source account label, not a signed proof of who later forwarded the PDF. Other books' statement writers and interfaces remain untouched in this checkpoint.

## Budget visual review — 14 Dec 2026 IST

The Budget page keeps the approved R3 textures and real monthly totals. Month, Date and existing Year controls select projections. Date uses only signed expense effects on the selected day, including reversals on that day; the system has monthly allocation, not a daily allocation writer. Month/year reports and stored plans retain their existing meaning. Household (Food, Monthly bills, EMI, Education, Travel and previously tracked Home), Debts & dues, Other and Savings expand in place. Household detail uses existing category IDs and editing/report routes. Monthly bill obligations omit EMI and school, which open separately; historical expense-category attribution is not rewritten. The registry of actual bill types is unchanged: existing Other can hold household bill names such as maintenance or subscriptions. Savings reuses the recorded bank set-aside only (not a fabricated per-bank-account split); dues use existing outstanding projections and dedicated settlement route, and neither changes spending. Business entries and existing payment/PDF visual locks are untouched.

R3 detail dialog fingerprint `ed6c5d456a570069` (formerly unmapped, one occurrence) is superseded by `350efb5ebeb03196` with explicit `central-daily-budget-r3` evidence; no existing identity deleted from history. This budget is a local owner-review candidate; no publication or physical acceptance implied.

## Budget approved navigation and two entry points

Budget Spent amount opens category-level recorded spending; its separate action selects only eligible saved current-month bills by immutable ID or opens the existing ordinary expense form. A selected bill can also open the same payment form from its detail. Bank and expenses move only on the existing receipt path. Active non-EMI/non-school obligations for the chosen month are the planned split for Monthly Bills; they use the existing no-posting bill command, not a parallel plan database. Display actual recorded payment, configured bill allocation, and unallocated/shortfall separately. The existing amount and backup schemas, pending writer and approval gates are untouched. The separate Household card view uses Back to Budget, not the workspace home. The existing category master is a general management route; persistent arbitrary household child placement and separate allocations for ordinary expense subcategories are not implemented here. Changing an existing bill uses existing guarded correction, not a new editor. No publication.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#dba4f8ba3c0f1f85`. Original disposition retained in c5149c8; current replacements mapped to `central-daily-budget-r3`.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#350efb5ebeb03196`. Original disposition retained in c5149c8; current replacements mapped to `central-daily-budget-r3`.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#7344f16a8c374c02`. Original disposition retained in c5149c8; current replacements mapped to `central-daily-budget-r3`.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#9fea4edd9647eef9`. Original disposition retained in c5149c8; current replacements mapped to `central-daily-budget-r3`.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#b39cc084216f8ffe`. Original disposition retained in c5149c8; current replacements mapped to `central-daily-budget-r3`.

## Owner-reviewed Budget detail screens and first-page polish

Owner accepted the previous Household, monthly bill, exact bill and allocation/shortfall screens and the contents of the spending and payment panels. Only the overview changes: Plan Budget followed by a full-width payment/expense card, then unchanged spent/unused/status amounts. The amount controls display recorded spending or canonical per-category remaining below the same header; the separate card opens the existing payment selector there. At most one panel is exposed. No changes to any IDs, posting routes, scope, calculations, storage, backups, real records, or Sync V2. No push.
- Superseded overview control: `src/daily-ledger/DailyLedger.tsx#493d0d84177c1659`; prior identity retained in candidate f3c44da.
- Superseded overview control: `src/daily-ledger/DailyLedger.tsx#758b8d6693391a61`; prior identity retained in candidate f3c44da.
- Superseded overview control: `src/daily-ledger/DailyLedger.tsx#7fbd13d41812b017`; prior identity retained in candidate f3c44da.
- Superseded overview control: `src/daily-ledger/DailyLedger.tsx#830ba839124fea04`; prior identity retained in candidate f3c44da.

## Owner supersession: simple Food categories, no split allocation

Each month has only one Food budget. Groceries, Vegetables, Eating out and Other food are expense labels under Food using existing display-label storage. Food can also be recorded without a type; Description is optional and uses the same note field. Reuse one canonical Expense operation, financial projections, signed corrections, and existing backup/offline formats. The four subtotals include only matching Food records; other or unlabeled earlier expenses are separately shown under the same Food total, not rewritten. Quantity, item prices, stock, newly auto-created household cards and changes to other approved Budget views are not introduced.
- Historical budget control superseded: `src/daily-ledger/DailyLedger.tsx#5cd21dee5c73b006`, retained in 43d26d9.

## Food selected-category details and PDF

Owner accepted the four-category Food overview and two optional-Description payment form examples before asking for separate selected-category detail views. Food root lists four labels and exports the selected period of all Food; leaf title Food / category and only signed records for that exact Food category. Leaf Back returns to Food without changing the selected period. Mobile hides Description on the leaf; tablet and desktop show its first line. Selected and all-Food outputs use the existing PDF/share/print mechanisms; the selected report includes first-line Description only, no sibling rows, and no underlying note mutation. Existing spreadsheet defaults outside Food are retained. No publication.
- Superseded Food/export control: `src/daily-ledger/DailyLedger.tsx#41f1016db3a5ec61`, preserved in c55e929.
- Superseded Food/export control: `src/daily-ledger/DailyLedger.tsx#9c4c3a4e82566ab0`, preserved in c55e929.
- Superseded Food/export control: `src/daily-ledger/DailyLedger.tsx#de10ba56734634e5`, preserved in c55e929.
- Superseded Food/export control: `src/daily-ledger/DailyLedger.tsx#a5d93b9bb35c0ed1`, preserved in c55e929.
- Superseded Food/export control: `src/daily-ledger/DailyLedger.tsx#c5741541edbd794a`, preserved in c55e929.
- Superseded Food/export control: `src/daily-ledger/LedgerDocumentActions.tsx#57a757cef7fa83a1`, preserved in c55e929.

## Final wide-screen Food detail adjustment

Owner accepted the phone Food detail and report content in fd90fff and requested only more space for Description at tablet/desktop width and the amount at the far right. Wide detail can grow within the viewport; the center takes remaining width and renders the first authored line clipped by available space, not the PDF character budget. Phone still hides Description. The printed/downloaded first-line snapshot and exact selected scope, saved notes, party statement and money writes do not change. Do not publish.

## Food full-width reports

Food PDF and print use full page width: first authored note line in a 66% center column, clipped only at the edge; Amount at the right. Food scope, totals, and mobile display stay unchanged. The earlier hard clipping is superseded for these exports only. Other reports and accounting writes are unchanged. No Sync V2 or publication.

## Shared R3 Home Budget statement layout

R3 Budget transaction statements reuse the Food layout for existing category labels and named bills. The center description uses only the first authored line, mobile omits it, and amounts align right in scoped A4 PDF and print. Named bills isolate immutable IDs and signed payments through the active cutoff; finance writers, stored notes and Sync V2 remain unchanged. Budget overview and yearly aggregate reports retain their numeric summary columns and right align the numeric fields. Day mode stays a read-only actuals view; unrelated Party and Business reports are unchanged.

## Household Add category: first remaining mismatch

The Plus control opens the original name dialog in place. The reserved owner-scoped Household budget group uses the existing category master and stable assigned expense IDs. A saved category card has no allocation until the existing monthly budget writer is used. Older readers still accept existing v1 command shape; the allocation uses an isolated custom-budget key, never overwrites built-in Other. No migration, altered journal writer, activated sync or publication. Retired/renamed metadata does not rewrite prior entries. Replaced control fingerprints: d0cf2a6af2074652, 32b4956c31324ba8.

## EMI card and monthly statements

The EMI card shows full selected-month scheduled instalments separately from actual spending. R3 budget views classify existing EMI bill payments and reversals solely in EMI by bill type; aggregate totals and stored categories do not change. Reuse existing fully scoped A4 and bill payment paths. The old inline shortcut control 2374bee62d203965 was retired in favor of the shared card. EMI has a presentation-only category keyed by immutable bill type; creation still uses the standard monthly-bill obligations writer and does not post money. Date/year summaries remain read-only; total actual expense is unchanged.

## Monthly bill amount and date correction

Unpaid manual Monthly bills can correct amount and due date only, using the existing owner-scoped atomic reversal/replacement, version 1 command shapes and no cash postings. Paid or recurring bills are not edited. Explicit web feature advertisement protects older gateways. New A4 reflects the confirmed latest bill. The UI is scoped to the selected Monthly bill; payroll/EMI rules and category assignments are not changed. If replacing an old bill would detach payments or change a recurring occurrence, surface an explanation rather than adjusting historical data. Prior bodies and IDs remain valid; same original creation day, bill type, category and note are checked under the owner transaction. A stale UI cannot override payment protections. No migration, release or Sync V2 activation.
