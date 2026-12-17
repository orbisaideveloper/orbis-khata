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
