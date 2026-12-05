# ORBIS Khata Full Web E2E · Setup 01

Codex Cloud · repository `orbisaideveloper/orbis-khata`. Base commit `351ddd3d31457d80e124b3d314fd2c6f3918846c`, tree `b17df8b482fdd46199953cd2dc6c1f544ee582a1`. This handover is committed with the candidate. Its pinned GitHub URL identifies the delivered commit. Start and evidence snapshot timestamps are in IST.

Local browser evidence snapshot: 5 December 2026, 3:54 pm IST.

## Recovery and implementation

The canonical and original Google Drive archive downloads returned a Cloud HTTP 403 before any bytes could be checked. GitHub could not resolve the supplied candidate tree `d146db710dc147f163c4ad25b08e9c4ba0bcc985`. No Drive connector was available. The 93-case ZIP, its SHA and the later claimed 97-case source were unavailable for restoration, so the candidate reconstructs the missing portions from the verified main tree. It reuses all existing tests and adds distinct Google and year-boundary cases. The archive mentioned in the request is not this delivery's recovery package.

- Main discovery was 84 cases (64 Central, 18 Ledger, 2 guest). Candidate discovery is 93 cases from 44 stable scenario IDs (64 Central, 21 Ledger, 6 mocked Google, 2 guest). Two documented Daily Ledger cases are mobile-only and non-applicable on tablet and desktop.
- An 807-candidate TypeScript JSX inventory spans 81 files. It fingerprints repeated equivalents, conditional and known native candidates. Fourteen feature group mappings link actual positive, negative and boundary scenarios and explicitly list remaining gaps. CI rejects structural inventory drift and unexpected Playwright discovery. The complete distinct-control mapping remains partial.
- Root causes uncovered during local execution included a stale guest logo selector after the app switched from SVG markup to an image, a shared Playwright output directory that let concurrent suites remove each other's traces, and fixture assertions that assumed React development mounts issue a single initial Google challenge. The repaired tests assert the current logo and real disabled actions, use suite-specific artifact directories, and require the actual issued nonce on each exchange. App production source was unchanged.
- The real HTTP adapter points Chromium at the isolated PostgreSQL gateway and its RLS. The browser uses synthetic centrally verified fixtures. It saves, edits, reloads, verifies an independent owner and rejects an expired actor. SQL sees an exact 9,901 paise cash balance, balanced income and exactly one reversal among three immutable events. Concurrent idempotency, pagination, owner isolation and rejected partial writes remain covered by the database suite.
- Seeded verification derives cash, bank, income and expense in independent BigInt arithmetic and checks persisted SQL postings by account and date. Nightly is scheduled at 02:00 IST and extends deterministic 24-operation runs to 96 with an IST date seed. The gate rejects missing, duplicate, skipped, failed or flaky browser outcomes and missing database case/reconciliation evidence. Failure annotations identify the gate, commit and run. GitHub notifications depend on subscriber settings. No separate notification service was configured.

## Local evidence

- Browser: 91 passed, 2 documented non-applicable skips, 0 failures and 0 flakes across 93 registered cases. Central 64, Ledger 19 passed and 2 skips, Google 6, guest 2.
- Database: 12 passed, including Chromium browser integration and 96 seeded operations. Critical regression: 49 passed. Evidence and Drive uploader: 15 passed.
- Typecheck, lint, build, lockfile clean installation, Knip, duplication, npm audit and whitespace checks passed. Existing lint and package installation warnings were observed.

Unit/regression scope includes `tests/daily-ledger/repository.test.ts`, `src/auth/GoogleAccountButton.test.tsx` and invoice, profit and overview tests. PostgreSQL test and evidence commands plus browser report commands are in [the runbook](../PLAYWRIGHT_WEB_E2E.md). Runbook lists exactly which operations are test-only. Dependency smoke confirms installed DOMPurify 3.5.1 and Playwright 1.63.0 match the current lock. Workflow installation uses `npm ci`.

## P01–P14

| Gate | Status | Evidence / blocker |
|---|---|---|
| P01 | IMPLEMENTED — EXECUTION PENDING | Workflow runs the exact registered scopes on push, manual and schedule. Inspect exact-SHA hosted status after delivery. |
| P02 | BLOCKED | Managed Google and email verification have no approved isolated tenant/provider credential in this session. Browser protocol mocks pass. |
| P03 | VERIFIED PASS | Chromium → localhost HTTP → real Daily Ledger gateway → disposable PostgreSQL RLS. Twelve integration tests; hosted real business endpoint verification remains separate. |
| P04 | PARTIAL | Lottery formulas, split payments, basic persistence and results tests are registered. Bulk winners/PWD, duplicate-resolution and large historical data matrix remain. |
| P05 | PARTIAL | Business transactions, reports, masters, dairy output and stock tests. Delivery, cattle, corrections and all production data scenarios remain. |
| P06 | PARTIAL | Core Ledger money, History, atomic corrections, date boundaries, reports and real SQL. Full feature matrix remains. |
| P07 | BLOCKED | Installed Android + Web with an approved isolated tenant and paired devices not available. |
| P08 | PARTIAL | Offline shell, synthetic retry/idempotency and statement durability. Complete backup/restore and cross-device recovery require acceptance. |
| P09 | PARTIAL | Three viewport profiles, locale/theme and resize tests. Approved pixel baselines and a complete keyboard/focus audit remain. |
| P10 | BLOCKED | No physical device acceptance in this run. |
| P11 | VERIFIED PASS | Local expanded synthetic run of 96 persisted operations with seed 20261205; scheduled hosted trigger unobserved. |
| P12 | BLOCKED | Safe uploader tested with mocked HTTP, including idempotency and readback. Needs folder permission and a secure short-lived bearer provisioner. No Drive files were written. |
| P13 | PARTIAL | One consolidated Actions failure annotation plus ordinary Actions subscriber notifications. External notification delivery unverified. |
| P14 | BLOCKED | Release requires independent managed auth, physical Android, complete feature mapping and hosted evidence. |

## Delivery, recovery and next action

A complete Git bundle, binary patch, changed-file inventory, machine-readable registers, local evidence and SHA-256 manifest are preserved with the task artifacts. Fresh clone verifies the candidate tree and patch replay from the original commit verifies the file set. Use the pinned GitHub handover for a later chat or recovery. Drive archival and canonical START HERE/Checklist readback were unavailable, so the user-authorized GitHub handover fallback is used.

Release settings did not change. No deployment, managed mutation, signed AAB or Play release. Verify the new workflow's exact-SHA result, exercise the remaining feature groups, and enable approved scoped Drive archival only after credential provisioning. Android candidate testing can be done separately against the reviewed SHA; it cannot satisfy Google, multi-device or physical gates without their own evidence.
