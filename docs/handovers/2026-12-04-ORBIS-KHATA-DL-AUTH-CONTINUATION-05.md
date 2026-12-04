# ORBIS WORK Setup 01-D · Continuation 05

CODEX CLOUD · ORBIS-KHATA-DL-AUTH-20261204. Start 2026-12-04 22:30:42 IST. Evidence snapshot 2026-12-04 22:39:38 IST (8m 56s elapsed).

| Repo | Starting checkpoint and tree | Candidate delivered to existing PR and tree | Observed main |
|---|---|---|---|
| Admin | `c60956dc141d083ddbe45199a172c2a37242ce3b` / `67e499cdb3278af61e7804aadb5a86316c3c644f` | `0ffb0588defdb3e376e2f1bceb823a15ee04a8ad` / `ca14fcee905ef3feffafffd1bc8252e99e6bbd88` | `6d7f0859eac58e93b8e1fb59863400f6fd9921c6` |
| Khata | `8a541c1aabdbd3dda44239b77167f1dbd19736c5` / `121adb93d47d3e1c73e4424d849706c2f314bd99` | `f7d93fbff725285858463ff24a9d20a5288c1085` / `09a256bf749d5c9f91dcace9c394c0de024f3661` | `8491359a0c911186d00be91b1f6d95e335cddf44` |

[Admin PR #30](https://github.com/orbisaideveloper/orbis-admin/pull/30) · [Khata PR #6](https://github.com/orbisaideveloper/orbis-khata/pull/6). Both existing PR refs were advanced non-force. The original PR heads were independently preserved under `codex/checkpoint/khata-dl-auth-cont04-pr30-original` and `codex/checkpoint/khata-dl-auth-cont04-pr6-original` in their respective repositories. GitHub candidate commit/tree pairs and previous source ancestry were checked. The documentation-only handover branch in each repository is `codex/checkpoint/khata-dl-auth-cont05-handover-20261204`.

[Admin Continuation 05 handover](https://github.com/orbisaideveloper/orbis-admin/blob/codex/checkpoint/khata-dl-auth-cont05-handover-20261204/docs/handovers/2026-12-04-ORBIS-ADMIN-CUSTOMER-GOOGLE-CONTINUATION-05.md) · [Khata Continuation 05 handover](https://github.com/orbisaideveloper/orbis-khata/blob/codex/checkpoint/khata-dl-auth-cont05-handover-20261204/docs/handovers/2026-12-04-ORBIS-KHATA-DL-AUTH-CONTINUATION-05.md).

## Admin Sonar and SQL

- Owner's independent Sonar evidence pinned the original failure at 4.8% new SQL duplication and repeated test literals (plsql:S1192). The trigger body was replaced twice with 14 repeated lines per migration. Direct Sonar issue API and GitHub job log download returned 403 in Cloud. Both migrations are absent from main, and previous handovers record no managed apply. Managed migration history could not be queried. Confirm both migration versions are unapplied in the target before activating this revision. If the earlier signup migration is recorded as applied there, require a forward-only reviewed migration for that environment.
- The first migration stays byte-identical. The second migration binds only an already validated same-transaction, same-subject, same-user signup grant. PostgreSQL trigger ordering runs this before the existing explicit identity guard, which retains exclusivity, locking, replay protection and update protection. Tests use named expected literal values. No thresholds or exclusions were changed.
- The first repair's [hosted run](https://github.com/orbisaideveloper/orbis-admin/actions/runs/47382782809) passed the standard Sonar scan/gate and failed the stricter ORBIS gate. The follow-on commit surfaces exact policy metrics and issue descriptions through escaped GitHub check annotations without changing the gate. GitHub annotations for the next run showed one residual TypeScript issue, S6582, at the token payload check. The optional-chain correction preserves the nonce test. The previous strict run reported no further duplication threshold failure. Current exact-head Admin result: Staging Verification Gate IN_PROGRESS, Build, Test & Safety Audit IN_PROGRESS.
- PASS · PostgreSQL 16 `psql -v ON_ERROR_STOP=1 -f database/tests/customer-google-identity.sql` and `psql -v ON_ERROR_STOP=1 -f database/tests/customer-google-signup.sql` on separate fresh disposable databases. Separate two-client synthetic race committed exactly one auth user and one Google subject. Verified no unsolicited link, wrong subject, same-email collision, replay, cross-transaction reuse or partial commit.
- PASS · `node_modules/.bin/vitest run apps/api/src/customer/google.test.ts apps/api/src/routes/customer.test.ts` — 24. `npm run type-check`, `npm run lint`, `npm run build`, `npm run check:deadcode:ci`, `npm run check:duplicates:ci`, and `python3 -m py_compile scripts/sonar-strict-gate.py` passed. Full coverage is hosted.

## Khata accounting, documents, and quality

- The statement still lists effective transactions. Opening and closing remain sourced from the journal. It shows closing minus opening, net of the listed transactions, and the actual difference when it is nonzero. The same values travel into XLSX, PDF and print. No balancing entry is synthesized. When account opening is unavailable the UI suppresses reconciliation instead of deriving an artificial balance. Account selection is bound to company, dates, revision and account kind so a previous scope cannot leak into a new statement.
- PASS · `node_modules/.bin/vitest run --maxWorkers=2 src/accounting/{OverviewDetails,AccountBreakdown,ledger-export,ledger-download,record-drill,BusinessReports}.test.* src/billing/{bill-print,BillShare}.test.* src/daily-ledger/HouseholdPanel.test.tsx tests/daily-ledger/repository.test.ts` — 57. The selected-account XLSX included ₹100 opening, ₹110 closing, ₹25 listed net and −₹15 difference. It excluded another account's receipt. `KHATA_DAILY_LEDGER_TEST_URL=<isolated PostgreSQL 16> node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts` — 10.
- PASS · `KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium node_modules/.bin/playwright test --config playwright.ledger.config.ts` — 16 passed, 2 mobile-only checks skipped on other viewport profiles. Verified History Print scope, atomic Edit, generated Budget XLSX, and actual generated PDF bytes via unsupported Web Share fallback.
- PASS · `npm run typecheck`, `npm run lint` (existing warnings), `npm run build`, `npm run quality:knip` (existing configuration hints), and `npm run quality:jscpd` (zero clones). Existing parser `node /workspace/scratch/khata-dl-auth/check-css.cjs src/daily-ledger/daily-ledger.css src/responsive-shell.css preview/daily-ledger/preview.css` reported unchanged counts 17 / 2 / 0. Both `npm audit --json` reports listed zero findings. `git diff --check` passed in both repositories.
- [Exact-head hosted Web E2E](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47383238672): in_progress. The existing quality workflow is push-to-main or manual dispatch and its overall Sonar verifier explicitly requires `main`. Existing manual Full Web E2E supports a PR head without changing the protections.
- [Android debug and lint](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47383504436): in_progress. Verification-only child of the Khata candidate, with the same application sources. Previous Android evidence remains valid for the unchanged bridge. Signed bundle, emulator acceptance and physical device acceptance are separate.

## Acceptance register

| ID | Status |
|---|---|
| DL-001 | PASS scoped, formatted large balances. |
| DL-002 | PASS scoped, available viewport height. |
| DL-003 | PASS scoped, sticky navigation and orientation. |
| DL-004 | PASS scoped, Home cards and balances. |
| DL-005 | PARTIAL, mobile/tablet/desktop layouts and both themes in three languages. Device keyboard, insets and target-device appearance pending. |
| DL-006 | PASS scoped, person drill-down. |
| DL-007 | PASS scoped, person identity isolation. |
| DL-008 | PASS scoped, previous atomic Edit source preserved and targeted SQLite, PostgreSQL and browser regression pass. |
| DL-009 | PASS scoped, confirmed cancellation and audit behavior. |
| DL-010 | PASS scoped, navigation across tested profiles. |
| DL-011 | PARTIAL, reconciled account XLSX contents, selected History XLSX/print and Budget XLSX/PDF verified. Existing export surfaces in Continuation 04 include people, loans, bills, business reports, party, item, vouchers, inventory and invoices. Full generated content matrix and actual platform share/print destinations pending. |
| DL-012 | LOCAL PASS, central verified Google exchange and canonical identity. Managed provider verification pending. |
| DL-013 | LOCAL PASS, existing password accounts and explicit linking, checked against duplicate email or subject. Managed confirmation pending. |
| DL-014 | LOCAL PASS, direct first-time Google sign-up without password, stable retry and same-transaction identity. Default is off; live testing pending. |

## Delivery blockers and release steps

1. Finish required Admin PR strict quality review. Verify Render Auto-Deploy in each affected service before merging. The Cloud API connection was denied with 403 and the managed browser could not open the dashboard inspection. Current deployment mode is unverified, so no main merge or deployment was attempted. Preserve feature flags until managed acceptance.
2. Verify central project `https://aqcwhqdzniruvoqwfsij.supabase.co`, and check application history for `20261204115400_customer_google_identity.sql`, then `20261204122100_customer_google_signup.sql`. Validate exact hosted GoTrue behavior on approved isolated infrastructure before provider changes. Use Google Cloud project `orbis-khata-backup` and Web Client ID `1062364502715-r36q21d1q9ehmgua7tp2lds6u593ulih.apps.googleusercontent.com`. Enable provider nonce validation and explicit authenticated linking only through approved configuration. GIS Web origin is `https://orbis-khata.onrender.com`. This ID-token flow does not use a browser redirect callback. Keep Drive Backup OAuth separate.
3. Admin uses `ORBIS_CUSTOMER_AUTH=enabled`, `ORBIS_CUSTOMER_SUPABASE_URL`, `ORBIS_CUSTOMER_PUBLISHABLE_KEY`, server-only `ORBIS_CUSTOMER_SERVICE_KEY`, and `ORBIS_CUSTOMER_ORIGINS` including the exact approved Web origin and Android `https://localhost`. After isolated acceptance, set `ORBIS_CUSTOMER_GOOGLE_CLIENT_ID` to the Web Client ID and `ORBIS_CUSTOMER_GOOGLE_SIGNUP=enabled`. Deploy Admin first under separate approval. Deploy the compatible Khata Edge contract next, with existing central verification and `KHATA_ORIGINS`. No new Khata migration in this continuation.
4. For Android, verify the Google OAuth client **ORBIS Khata Android Play** and the Play App Signing SHA-1 for `com.orbisaideveloper.khata`. Confirm the exact reviewed values for `VITE_ORBIS_CUSTOMER_API_URL` and `VITE_KHATA_DATA_URL` in GitHub Variables. Use the existing `VITE_KHATA_DAILY_LEDGER=enabled` for that Android feature and `VITE_KHATA_GOOGLE_SIGN_IN=enabled` only after managed acceptance. Check the highest ever used Play version code. From reviewed main, run **Khata Android candidate** manually with `signed_release=true`, a strictly greater unused `version_code` and the owner's `version_name`. Keep the existing upload keystore and private workflow secrets. Obtain and verify the signed AAB artifact without issuing a Play upload in Codex.
5. Internal Testing with synthetic data covers existing password login; new/repeat Google signup; collision followed by explicit linkage; offline Edit and restart; retry, sync and balances; supported BN/HI/EN UI, keyboard and insets; and real selected document downloads, Share and Print. Open Testing follows Internal pass and Console eligibility. Recheck new installs and upgrades, crashes/ANRs, store declarations and tester feedback before owner-controlled production rollout.
6. Roll back by disabling signup and the client Google flag, with database guards present while the provider is active. A reviewed Git revert can restore source. Recover with `git fetch origin codex/checkpoint/khata-dl-auth-cont04-20261204` and compare candidate commit/tree or use preserved original refs. No provider activation, authorized production data write, deployment, signed AAB or Play upload was performed.

## Changed files

- Admin: `database/migrations/20261204122100_customer_google_signup.sql`, `database/tests/customer-google-identity.sql`, `database/tests/customer-google-signup.sql`, `scripts/sonar-strict-gate.py`, `apps/api/src/customer/google.ts`, and this continuation handover.
- Khata: `src/accounting/OverviewDetails.tsx`, `src/accounting/OverviewDetails.test.tsx`, `e2e-ledger/accounting.spec.ts`, and this continuation handover. The isolated Android verification workflow lives only on its separate verification ref.
