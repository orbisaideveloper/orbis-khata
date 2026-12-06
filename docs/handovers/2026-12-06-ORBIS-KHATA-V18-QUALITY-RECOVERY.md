# ORBIS Khata V18 quality recovery and coordinated backup

6 December 2026 IST. Base main `abf86d0a750fa708a34fe244fffdb327f2a38b58`, tree `0a937c2595459de1f5d9b9c7681a76ffbbee48e0`. The Git commit containing this document is the candidate. The private package records exact commit/tree, test output and the recovery bundle.

## Quality failure

[Khata Quality #335](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47656718974) failed at the complete unit suite, before Sonar. The provided CI excerpt and local source identify `src/auth/AppSession.test.tsx` searching the main menu for the moved Show tutorial hints checkbox. The test now opens Help & Tutorials, toggles and verifies persistence, opens the actual guide, then returns to verify Profile access and session isolation. Dedicated restore tests now exercise Daily Ledger history, cancellation and explicit confirmation from the restore panel. Schedule and successful timestamp assertions run against the central scheduler. The earlier [Full Web E2E](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47656718913) and [Android Candidate](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47656718993) passed at the base. The candidate requires its own hosted analysis.

## Backup coverage and safeguards

| Module | Archive and proof |
| --- | --- |
| Khata | Existing encrypted financial snapshot carries companies, masters, entries, documents, relationships, expenses and inventory. Owner-bound decryption and versioned Drive readback preserved. |
| Lottery | Existing financial snapshot includes the native Lottery workspace events and stable record data. Native runtime and coordinated-archive tests exercise a synthetic Lottery snapshot. |
| Daily Ledger | Existing separate encrypted journal archive preserves journal/outbox, category masters and assignments. Upload checks readback, authenticated archive and matching digest. Newer local rows and restore confirmation remain protected by the existing workflow. |

The native Backup & Restore screen uses one manual upload and one automatic preference for all available modules. The Daily Ledger staging-only Drive condition was removed for builds that already enable native Daily Ledger with `VITE_KHATA_DAILY_LEDGER=enabled`. Daily Ledger Home keeps no backup panels. History and restore use the two compatible formats in the central destination; the user selects and previews each domain independently. Emergency encrypted local-file recovery remains accessible.

Only authorize through the user's existing Drive app-data access. Daily Ledger checks the same verified Central actor, Google address and recovery record as the financial export. Global success on a Daily Ledger build persists an owner-scoped, versioned receipt only after both archives verify. Legacy financial-only receipts cannot be misreported as complete. On partial failure, prior successful versions remain, the previous complete timestamp stays, and a retry can reuse the verified unchanged financial payload even though AES-GCM ciphertext changes with each new nonce. Financial and Daily Ledger versions are distinct files. They do not form an atomic cross-module restore transaction.

The central preference controls noon/midnight and catch-up using the existing foreground, connectivity and backoff checks. The old Daily-only automatic preference is not treated as consent to a new financial upload. Record selection, lock/credential checks and decryption remain intact. The native Google authorization bridge is activity-bound. No background worker was added, so a closed app does not run or guarantee a backup.

## Requirement outcomes

| # | Status | Outcome or remaining acceptance |
| --- | --- | --- |
| 01 | PARTIAL | Native owner isolation, Daily Ledger entry and backup-path simulation exercised. Physical functionality and bundle acceptance pending. |
| 02 | VERIFIED, fixture | Existing Google auth flow retained; no Central change. |
| 03 | DEFERRED | Central profile exposes contact email, not a provider-verified identity record. |
| 04 | VERIFIED, browser | Prior independent settings headers/back retained. |
| 05 | PARTIAL | Existing mobile/desktop settings geometry retained; real tablet, zoom and safe areas pending. |
| 06 | VERIFIED, fixture | Profile edit and owner isolation preserved. |
| 07 | VERIFIED, scoped/base | Google button style unchanged; actual managed provider remains untested. |
| 08 | PARTIAL | Existing active state stays; uniform bottom-navigation redesign remains. |
| 09 | DEFERRED | Requires Central provider-verified linked-account enumeration. |
| 10 | DEFERRED | Advanced switch needs an explicit Central account-selection and tenant-isolation contract. Existing sign-out/sign-in preserved. |
| 11 | VERIFIED, browser | Flat menu and profile-only page retained. |
| 12 | VERIFIED, scoped | Canonical settings pages and existing legal/deletion links retained. Official Terms URL unavailable. |
| 13 | PARTIAL | Existing three fonts, downloadable bundled fallbacks and theme separation retained; physical WebView and print matrix pending. |
| 14 | VERIFIED, scoped/base | Existing saved font behavior preserved. |
| 15 | VERIFIED, scoped/base | Existing font preview preserved. |
| 16 | PARTIAL | Quality regression exercises accessible Help, preference persistence and guide display; highlighting actual controls throughout the modules remains. |
| 17 | PARTIAL | Customer View protocol/DB retained. Physical sender and recipient acceptance pending. |
| 18 | OPEN | Store durable publisher intent atomically with every affected writer, including corrections and voids. Current foreground poll is not proof of a durable writer. |
| 19 | VERIFIED, isolated | Existing 30-day expiry and ACK-after-save regression. |
| 20 | VERIFIED, isolated | Existing 20-recipient boundary and concurrency regression. Existing production migration must not be replayed. |
| 21 | PARTIAL | Browser, unit, isolated SQL and native PostgreSQL relay regressions; physical two-device and complete writer coverage pending. |
| 22 | IMPLEMENTED, automated scope | One central manual/foreground schedule verifies both compatible archives and writes a complete-only receipt. Separate previews and local-file recovery. Real Android/Google Drive, process-kill and release acceptance pending. |

## Pre-push verification

- Full local coverage run with disposable PostgreSQL 17: 271 files, 1,672 tests passed and 1 skipped. Lines 94.16%, branches 86.91%, statements 90.53%, functions 90.77%. All configured thresholds passed.
- Test-with-Change: 7 product paths and 52 tests passed. Browser: 18 passed on desktop/mobile Chromium, including Help, secure profile navigation, and saved-before-ACK relay recovery. These used synthetic accounts.
- Build/typecheck, PWA worker, lint, Knip, duplicate-source check, dependency audit and gate self-tests passed. No CSS source changes or new duplicate selectors. Lint reported existing advisories.
- Full local SQL gate and relay/cache/scheduler checks passed. Disposable PostgreSQL concurrency checked financial commands, Lottery cache and relay. Official Sonar and exact-SHA hosted checks remain external.

## Sync, writer boundaries and release

- Unified Sync v2 stays paused/default OFF. Frozen branch `170fa66e9260914226e54773903165edbafa0219`. Changed storage is owner-scoped backup status metadata in `src/native-local/auto-drive-backup.ts`; no change to actual archives, financial entries, stable operation/child IDs, receipts, feed, projections or tombstones. `backup-set.ts` and `daily-drive-workflow.ts` reuse existing consent, Drive readback and native compatibility paths.
- Reviewed native commit and owner-journal boundaries in `src/native-local/runtime.ts`, Web Lottery commit around `khata_lottery_store_v2` in `supabase/functions/orbis-khata-data/index.ts`, Khata gateway/RPC and the existing foreground relay hook. They do not share a transactional Customer View publisher-intent writer. Rollout requires atomic party scope capture at committed create/correct/void boundaries, deterministic retry identity, revocation isolation and two-device proving. No financial writer was modified in this checkpoint.
- No migration, Edge or Render deployment accompanies this commit. Do not replay `20261206123000_customer_sharing_free_limit.sql`. Before release, wait for the exact-SHA CI and Sonar checks, then build the authorized Android candidate with Daily Ledger enabled and exercise a synthetic native account and Drive in backup, offline/reconnect, two archive restores, and sign-out isolation. Signed AAB and Play release are separate.
