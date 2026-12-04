# ORBIS WORK handover · Google Drive import

**Setup 01 · Codex Cloud**
**Task** ORBIS-KHATA-DL-AUTH-20261204
**Project** ORBIS Khata · Daily Ledger and Google Authentication
**Date** 4 December 2026 IST
**Repository** orbisaideveloper/orbis-khata
**Target branch** main
**Verified starting SHA** `8491359a0c911186d00be91b1f6d95e335cddf44`

## 1. Executive summary

Local Ledger repairs and verification cover clipped mobile summaries, stable person navigation, journal-backed editing and deletion, and transaction history export. Google Sign-in and account linking remain blocked on the shared identity work. Main delivery is gated. The final response records the recovery checkpoint and remote verification.

## 2. Root causes and evidence

- A fixed three-column grid compressed monthly bills on mobile. The audit screenshot showed a clipped amount. The People summaries allowed arbitrary breaks inside currency amounts. The repaired summaries use flexible columns and keep currency together.
- History resolved a person's display name but discarded their stable ID. History now retains the identity of the referenced person, including when the posting comes from a repayment or reversal.
- Party statements offered viewing and export without actions on the authoritative journal. Party Edit and Delete now reuse the existing Ledger form, store, receipt reconciliation and reversal model. History and Party Ledger share the same Delete confirmation.
- Account sign-in delegates to ORBIS Admin. Its current customer auth routes exchange email/password with the shared Supabase project and create the canonical session. Khata's backup authorization is separate.

## 3. Acceptance register

| ID | Status | Implementation and evidence |
|---|---|---|
| DL-001 | PASS for tested amount/profile | Responsive People cards keep the amount on one line. The Chromium test checks that ₹2,59,140.00 fits without clipping across three profiles. Existing amount formatting retains exact minor units. Extreme supported amounts can still scroll inside their amount cell. |
| DL-002 | PARTIAL | Ledger reserves viewport height on short pages. The complete contrasting mobile boundary has no approved screenshot baseline. |
| DL-003 | PARTIAL | The content grid aligns at the top and reserves the bottom row for navigation. Physical Android viewport and keyboard still need a device test. |
| DL-004 | PASS for sampled screens | Home summary cards use a responsive grid with equal columns and stretch. The previously clipped bill figure is visible in the candidate screenshot. |
| DL-005 | PARTIAL | Shared Ledger layout and five navigation destinations were exercised in Chromium. Full aesthetic comparison in all locales, themes, and native screens is pending. |
| DL-006 | PASS | Person name leads the History description. Notes/classification remain in details and search. Non-person rows and money columns retain their existing meaning. |
| DL-007 | PASS for tested routes | Name and applicable Credit/Debit values open the existing statement by ID. The same-name regression checks both links and the return action. |
| DL-008 | PARTIAL | Party Edit uses reversal plus linked replacement, including the original date. Cancel after a successful reversal leaves an audit entry and the reversal in force, as stated in the UI. Party Delete uses the same journal. Regression and disposable PostgreSQL tests cover the scoped flows. Full native restart, sync and production parity for this candidate are unverified. |
| DL-009 | PASS in History and Party Ledger | Delete opens one confirmation with transaction details, amount and applicable person. Cancel writes nothing. Confirm records one reversal. Tests check effective history and retained audit evidence. Other pre-existing bill/settlement surfaces keep their existing actions. |
| DL-010 | PARTIAL | Sticky mobile/tablet navigation and pointer/scroll checks pass. Wide layouts retain the existing sidebar. Physical keyboard/safe-area behavior is unverified. |
| DL-011 | PARTIAL | Transaction History adds XLSX download and share, alongside print. The existing party export remains available. Chromium opens the downloaded workbook and checks entries and totals. Legacy Accounting Party Ledger already calls the common PDF/XLSX/share exporter. Household settlement detail has an existing CSV action and bill print layout. Reports expose monthly sharing only where configured. App-wide export parity and on-device share/print remain pending. |
| DL-012 | BLOCKED | No Google button or token exchange added. The canonical Admin/Supabase auth service needs a verified Google provider and a supported central session bridge. Web Google Identity Services and Android Credential Manager need isolated and real account tests. |
| DL-013 | BLOCKED | No linking behavior added. Existing-account proof and conflict handling must be implemented and tested at the central identity boundary. A verified email claim alone must not link a pre-existing account. |

## 4. Accounting and security

Changes reuse immutable journal operations, stable IDs, exact minor units, and the existing save/retry reconciliation. Normal history shows effective rows while audit history retains originals and reversals. Existing settled obligations are guarded against unsafe reversal. The candidate introduces no auth, dependency, SQL migration or Edge change.

## 5. Google Login and external requirements

The supplied Google Console screenshots were summarized by the owner. They were not independently accessible in this session. Verify the intended web origin and client, Play App Signing SHA-1, branding state and any exact callback selected by the central auth architecture. The application already serves Privacy Policy and account deletion pages. Confirm any required Terms URL with the owner before linking it. Keep the login identity scope separate from the existing `drive.appdata` backup scope. A trusted backend must verify issuer, audience, signature, expiry, nonce or replay controls where applicable, verified claims and stable provider subject. Existing-account linking needs explicit existing-session proof, uniqueness, conflicts and rollback tests. No passwords, OAuth secret, production config, Google Console setting or existing OAuth client was changed.

## 6. Changed files

- `DailyLedger.tsx`, `ledger-rows.ts`, `HouseholdPanel.tsx`, `PersonStatementActions.tsx` and `copy.ts` under `src/daily-ledger`.
- `src/daily-ledger/daily-ledger.css` for shared Ledger layout and responsive amounts.
- `src/daily-ledger/DailyLedger.test.tsx` and `e2e-ledger/accounting.spec.ts` for regressions.
- This handover.

## 7. Environment and commands

Node 24.22.3, npm 11.19.1, Chromium, Playwright, and JDK 21. The installed npm dependencies and tracked lockfile were reused. Android SDK/adb and a physical test device were unavailable. The Docker fixture used official PostgreSQL 16 Alpine pinned by digest, a loopback port, synthetic data and a disposable database. It was stopped after testing.

```sh
npm run typecheck
npm run build
npm test -- --maxWorkers=2 src/daily-ledger src/accounting/ledger-export.test.ts tests/daily-ledger
npm test -- --maxWorkers=2 src/auth/useAccount.native.test.tsx src/native/share-file.test.ts src/daily-ledger/AndroidDailyLedger.test.tsx src/accounting/server-gateway.test.ts
node_modules/.bin/oxlint src/daily-ledger/{DailyLedger.tsx,DailyLedger.test.tsx,HouseholdPanel.tsx,PersonStatementActions.tsx,copy.ts,ledger-rows.ts} e2e-ledger/accounting.spec.ts
npm audit --audit-level=high
KNIP_DISABLE_RAW_TRANSFER=1 npm run quality:knip
npm run quality:jscpd
KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node node_modules/@playwright/test/cli.js test -c playwright.ledger.config.ts
git diff --check
```

## 8. Test results and original sandbox audit

The candidate passed 148 focused tests in 25 files, with nine isolated database tests skipped on that invocation. All six local HTTP Playwright cases passed across mobile, tablet and desktop. Nine loopback PostgreSQL tests passed separately with `KHATA_DAILY_LEDGER_TEST_URL` set only for the disposable fixture. Existing native/auth contract tests passed 37 checks. Build/PWA and npm audit were green, with zero reported vulnerabilities. KNIP passed with two nonblocking existing configuration hints. JSCPD reported zero clones.

The baseline audit ran 527 accounting/ledger/offline tests and 64 central mock-browser tests, all passed. Local Chromium home rendered with no page errors or horizontal overflow at 320, 390, 768 and 1366 CSS px. A fresh local browser context observed about 599 KB transfer across 25 resources and 0.57–0.70 seconds until the page was ready in this sample. This is a loopback sample. It does not establish production or physical-device speed.

| Local model | Result |
|---|---|
| 1,000 simultaneous HTML requests | 1,000 passed, p95 463 ms |
| 2,000 simultaneous HTML requests | 2,000 passed, p95 635 ms |
| Startup assets, 100 simultaneous simulated clients | 2,600/2,600 HTTP requests, p95 client 2.15 s |
| Startup assets, 200 simultaneous simulated clients | 5,200/5,200 HTTP requests, p95 client 3.39 s |

HTML waves did not exercise browser rendering, login or writes. Asset waves requested 26 same-origin resources per client from the isolated build and did not simulate the network or render. Live 1,000–2,000-user capacity remains unverified. A test deployment should measure session verification, gateway admission, database pool wait, latency and write integrity under distinct synthetic users with representative history. Ledger has two PostgreSQL pool slots per runtime instance, owner-scoped write serialization, a five-second statement timeout and history-dependent validations for some household writes. Measure those under a representative mix before judging capacity. Vite also reported a pre-existing Lottery public JSON import warning. Lottery browser tests in the baseline passed with isolated fixtures.

## 9. CSS parser gate

Command `node /workspace/scratch/khata-dl-auth/check-css.cjs src/daily-ledger/daily-ledger.css src/responsive-shell.css preview/daily-ledger/preview.css`. PostCSS parsed rule and at-rule ancestry, and CSSTree split and normalized selector lists. Comparison was between the starting SHA and the candidate. There were 26 pre-existing same-context repeated selectors in Ledger, three in the shared shell and zero in preview CSS. Zero repeated selector counts increased. Existing cascade order and specificity were preserved apart from the intentional layout/style changes. This is separate from JSCPD.

## 10–12. Checkpoint, push and Actions

The recovery artifact is a Git bundle with a checksum and a verified restore, plus an isolated owner-authorized checkpoint if the remote accepts it. See the final response for exact commit, tree and ref verification. Main was gated by the incomplete authentication, universal export and device checks. For eventual main delivery, the modified source and Playwright files match relevant Quality, Full Web E2E and Android candidate triggers. Candidate hosted CI is not yet checked.

## 13–16. Release, blockers, recovery and next action

The Ledger candidate requires a future web deployment and new Android build to reach users. It changes no SQL, Edge, Render config or release settings. Google Sign-in needs work in the central identity service with an isolated OAuth environment and approved ownership-linking rules. Run the remaining native and export acceptance before shipping. Recover from the verified checkpoint or Git bundle onto the recorded base, then review the diff. Preserve published source and journal data. Reverse only an eventually deployed source commit through the normal reviewed Git workflow.

## 17. Google Drive destination

Canonical ORBIS Khata Daily Ledger, authentication and testing documentation under ORBIS WORK / Setup 01. **Google Drive sync not performed in Codex.** Drive tools and private SOP/Index documents were unavailable. The owner-supplied adapter and versioned repository instructions guided the task.
