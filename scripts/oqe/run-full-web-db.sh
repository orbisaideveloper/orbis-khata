#!/usr/bin/env bash
# Full registered browser + database runner. No production credentials or external accounts.
# Intended as a single pre-sign CI stage with a fresh local PostgreSQL service.
set -euo pipefail
cd "$(dirname "$0")/../.."
reportdir="${1:?Supply the exact local OQE report directory}"
[[ "$reportdir" = /* ]] || { echo 'Absolute private report directory required' >&2; exit 1; }
[[ "${GITHUB_ACTIONS:-}" = true && "${GITHUB_REPOSITORY:-}" = orbisaideveloper/orbis-khata && "${GITHUB_REF:-}" = refs/heads/tablet-test/lottery-v2-relay-20261221 ]] || { echo 'Only the reviewed Test branch CI workspace is supported' >&2; exit 1; }
[[ "${KHATA_FULL_COVERAGE_DISPOSABLE:-}" = 1 ]] || { echo 'Fresh CI PostgreSQL service must be explicitly selected' >&2; exit 1; }
[[ "${GITHUB_RUN_ID:-}" =~ ^[1-9][0-9]*$ ]] || exit 1
sha="$(git rev-parse HEAD)"; tree="$(git rev-parse 'HEAD^{tree}')"
[[ "$sha" = "$GITHUB_SHA" && -z "$(git status --porcelain)" ]] || exit 1
[[ -s "$reportdir/local.json" && -s "$reportdir/local.json.oqe-durable-book.json" ]] || { echo 'Missing exact OQE receipts' >&2; exit 1; }
# Use only fixed disposable service identity and URLs; never inherit production connector env.
browser="$reportdir/full-browser"; database="$reportdir/full-database"
mkdir "$browser" "$database"
common=(env -i "PATH=$PATH" "HOME=$HOME" "TMPDIR=${TMPDIR:-/tmp}" LANG=C.UTF-8 LC_ALL=C.UTF-8 "CI=true" "GITHUB_SHA=$sha" "GITHUB_REPOSITORY=orbisaideveloper/orbis-khata" "GITHUB_RUN_ID=$GITHUB_RUN_ID" "GITHUB_EVENT_NAME=push" "GITHUB_REF_NAME=tablet-test/lottery-v2-relay-20261221")
# env -i otherwise creates a POSIX character locale, which silently converts Bengali
# and Hindi Chromium download names to "download". Prove the actual isolated browser
# preserves UTF-8 filenames before investing in the full registered suite.
[[ "$("${common[@]}" locale charmap)" = UTF-8 ]] || { echo 'UTF-8 locale required' >&2; exit 1; }
"${common[@]}" node scripts/oqe/verify-browser-locale.mjs > "$browser/locale-preflight.json"
for suite in central ledger smoke google; do
 cfg="playwright.$suite.config.ts"; [[ "$suite" != smoke ]] || cfg=playwright.config.ts
 "${common[@]}" "PLAYWRIGHT_JSON_OUTPUT_FILE=$browser/$suite.json" node_modules/.bin/playwright test --config "$cfg" --reporter=list,json
done
"${common[@]}" node scripts/web-e2e/evidence.mjs "$browser" > "$browser/evidence.json"
pg=("${common[@]}" PGHOST=127.0.0.1 PGPORT=5432 PGUSER=khata_test PGPASSWORD=disposable-fixture-only)
# Reject reused/non-fresh service databases. Deliberately do not DROP existing databases.
[[ "$("${pg[@]}" psql -XAt -d khata_daily_ledger_test -c "select count(*) from information_schema.tables where table_schema='public'")" = 0 ]] || { echo 'Nonempty fixture DB refused' >&2; exit 1; }
"${pg[@]}" createdb khata_e2e_production_test
"${pg[@]}" "KHATA_E2E_PRODUCTION_EVIDENCE_FILE=$database/khata-production.json" KHATA_E2E_PRODUCTION_TEST_URL=postgres://khata_test:disposable-fixture-only@127.0.0.1:5432/khata_e2e_production_test node scripts/verify-production.mjs
"${common[@]}" "KHATA_RELAY_EVIDENCE_FILE=$database/relay-policy.json" node scripts/verify-statement-relay.mjs
"${common[@]}" "KHATA_PARTY_SHARING_EVIDENCE_FILE=$database/party-sharing-policy.json" node scripts/verify-party-sharing.mjs
"${common[@]}" "KHATA_SELLER_FINAL_EVIDENCE_FILE=$database/lottery-row-storage.json" node scripts/verify-lottery-rows.mjs
"${common[@]}" KHATA_DAILY_LEDGER_TEST_URL=postgres://khata_test:disposable-fixture-only@127.0.0.1:5432/khata_daily_ledger_test KHATA_WEB_BACKEND_BROWSER=1 "KHATA_E2E_DB_EVIDENCE_FILE=$database/reconciliation.jsonl" KHATA_ACCOUNTING_SEED=20261205 KHATA_NIGHTLY_ACCOUNTING=0 node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts --reporter=default --reporter=json "--outputFile.json=$database/database.json"
"${common[@]}" KHATA_ACCOUNTING_SEED=20261205 KHATA_NIGHTLY_ACCOUNTING=0 node scripts/web-e2e/database-evidence.mjs "$database"
"${common[@]}" node scripts/oqe/full-coverage-receipt.mjs "$browser" "$database" "$reportdir" "$sha" "$tree" "$sha" "$tree" "$GITHUB_RUN_ID" "$GITHUB_RUN_ID" > "$reportdir/full-web-db-receipt.json"
echo 'All registered browser and database cases reconciled against the exact Test source.'
