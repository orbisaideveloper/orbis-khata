# ORBIS Khata quality repair · Setup 01

**Execution source** Codex Cloud. **Scope** Khata only. Work resumed 2026-12-04 23:59:11 IST; verification recorded 2026-12-05 00:11:35 IST (12m 24s).

- Starting GitHub main `4452ee62423aadd76def0d38e851f4a37fa13486`.
- [Failed Khata Quality run](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47393585694), job `145253085014`. GitHub's step API confirmed local-equivalent gates, mobile smoke and standard Sonar all succeeded. Strict Overall Sonar Metrics failed. Supplied measurements were 17 open issues, 89.8% coverage, zero duplication and zero unreviewed hotspots. The Cloud network returned 403 on the signed Actions artifact and full log download, so historical line-by-line LCOV and the complete workflow log could not be read back. A detached checkout at the failed SHA supplied the comparable local baseline.
- Sonar's configured source and LCOV boundaries remain unchanged. Strict Sonar requires at least 90% overall coverage, zero duplicated lines, zero open issues and zero unreviewed hotspots. Existing Vitest thresholds are preserved.

## Root causes and fixes

| File | Verified issue count | Repair |
|---|---:|---|
| `src/accounting/OverviewDetails.tsx` | 2 | Separate snapshot fetching, cash rendering, account movement scoping and balance reconciliation. Replace the nested opening-balance ternary. |
| `src/daily-ledger/DailyLedger.tsx` | 9 | Extract the existing persistence operation, entry input and field rendering, and page render paths. Replace nested ternaries in submit, history links and budget dates. Preserve all data selection and arithmetic. |
| `src/auth/GoogleAccountButton.tsx` | 2 | Use native `output` status semantics and keep the existing paragraph layout. |
| `src/daily-ledger/party-correction.ts` | 1 | Use an optional chain for the same fail-closed precondition. |
| `src/daily-ledger/server-service.ts` | 1 | Dispatch validated actions with a switch and keep correction inside the same transaction. |
| `src/daily-ledger/web-contract.ts` | 1 | Share object and revision checks with the same allowlists. |
| `src/native/ledger-print.ts` | 1 | Use a script-disabled sandboxed iframe with `srcdoc`, print after load and remove it on completion or failure. The Android plugin payload and path stay unchanged. |

## Changed-area coverage and verification

- Scope-matched V8 baseline (seven affected implementation files, existing tests and disposable PostgreSQL) measured 90.36% lines, 82.15% branches, 86.67% statements and 83.91% functions. The candidate adds tests for atomic correction validation and half-replay, strict gateway permissions and payload shapes, cash and bank statement scope, annual/monthly budget and report exports, draft navigation, report error recovery, and print sandbox/lifecycle.
- PASS · 226 tests in 32 files, including the disposable PostgreSQL contract suite. Scoped coverage was 95.01% lines, 86.87% branches, 92.20% statements and 91.13% functions, above the configured Vitest thresholds. Relative to the scoped baseline, 71 more executable lines and 41 more branches were covered. This is local changed-area evidence. Full overall Sonar coverage remains an Actions result.
- Scoped test command: `KHATA_DAILY_LEDGER_TEST_URL=<disposable local PostgreSQL> node_modules/.bin/vitest run --coverage --coverage.include='src/{accounting/OverviewDetails,daily-ledger/{DailyLedger,party-correction,server-service,web-contract},auth/GoogleAccountButton,native/ledger-print}.{ts,tsx}' src/daily-ledger src/auth/GoogleAccountButton.test.tsx src/accounting/OverviewDetails.test.tsx src/native/ledger-print.test.ts src/billing/bill-print.test.ts tests/daily-ledger/repository.test.ts tests/daily-ledger/web-postgres.test.ts preview/daily-ledger`.
- `npm run typecheck`, `npm run lint`, `npm run build`, `npm run quality:knip`, `npm run quality:jscpd`, and `git diff --check`. Lint and KNIP produced existing warnings/hints and JSCPD found no clones. No stylesheet changed, so a new CSS parser gate was unnecessary.
- Local SonarJS published rules with threshold 15 reproduced all 13 complexity and nested conditional findings at the original SHA and reported zero of those on the candidate. The browser-accessibility, optional-chain and deprecated print cases were explicitly reviewed and covered by targeted tests. The hosted Sonar gate has not assessed this candidate.
- `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node_modules/.bin/playwright test --config playwright.ledger.config.ts` passed 16 with two intentional non-mobile skips. It exercised exact balances, responsive navigation, scoped real-browser print content, generated PDF/XLSX and atomic Edit. Android bridge behavior was verified by the mocked native contract tests. Physical print/Share and Android release were outside this run.

## Delivery

The owner waived the canonical Drive pre-push write and readback for this single main push on 2026-12-05. Drive write/readback, START HERE and Master Log remain unverified. Eight additional opening-dues request cases passed without changing the measured scope coverage. The central account and business reports browser suite also passed 14 cases.

Existing accounting, immutable corrections, auth, tenant and offline contracts were kept. No quality threshold, coverage exclusion, Actions workflow, database, deployment setting, release or Play Console changed. Exact changed files are the seven implementation paths above, the corresponding changes to `OverviewDetails.test.tsx`, `DailyLedger.test.tsx`, `category-server.test.ts`, `party-correction.test.ts`, `web-store.test.tsx`, `ledger-print.test.ts` and this handover.

After the single non-force push and remote SHA verification, the owner reviews GitHub Actions and the strict overall Sonar result. The local verification report and this versioned handover are available for canonical Drive import.
