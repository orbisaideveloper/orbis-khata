#!/usr/bin/env bash
# Local + scoped browser coverage only. No live relay or populated signed upgrade claim.
set -euo pipefail
cd "$(dirname "$0")/.."
test -x node_modules/.bin/vitest && test -x node_modules/.bin/playwright || {
  echo 'Install the locked project dependencies and the project Chromium runtime first.' >&2
  exit 1
}
baseline="${1:?Supply the full approved signed Play baseline SHA}"
changeBase="${2:?Supply the full reviewed previous Test branch SHA}"
for sha in "$baseline" "$changeBase"; do
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] && git merge-base --is-ancestor "$sha" HEAD || {
    echo 'Expected exact ancestor SHA.' >&2; exit 1;
  }
done
node scripts/oqe/product-parity.mjs "${KHATA_QA_MAIN_BASELINE:?Supply exact reconciled main SHA}" "$baseline"
reportDir="${KHATA_QA_REPORT_DIR:-$(mktemp -d)}"
mkdir -p "$reportDir"
printf 'Play baseline: %s\nChange base: %s\nCandidate HEAD: %s\n' "$baseline" "$changeBase" "$(git rev-parse HEAD)"
# Build actual configured ordinary assets without private QA environment or credentials.
# This additional release-parity gate runs before any signed Test build.
ordinaryDir="$(mktemp -d)"
trap 'rm -rf -- "$ordinaryDir"' EXIT
env -u VITE_KHATA_QA_CENTRE -u VITE_KHATA_QA_STATEMENT_URL -u VITE_KHATA_QA_CI_EVIDENCE \
    -u VITE_KHATA_SELLER_AUTOPOST_TEST \
    VITE_ORBIS_CUSTOMER_API_URL=https://admin.example.test \
    VITE_KHATA_DATA_URL=https://data.example.test/khata \
    node node_modules/vite/bin/vite.js build --outDir "$ordinaryDir" > "$reportDir/ordinary-bundle-build.log"
node scripts/oqe/product-parity.mjs --ordinary-bundle "$ordinaryDir" > "$reportDir/ordinary-bundle.json"
node scripts/oqe/run-local.mjs "$reportDir/local.json" "$changeBase"
# A populated old→new→old host source fixture supplements, never substitutes for signed Android upgrade.
# run-local has already exercised the pinned Play source. Preserve any additional requested baseline.
if [[ "$baseline" == 3706ce849d6266d9ea8fd40ebe7b703cc5d710bb ]]; then
  cp "$reportDir/local.json.upgrade.json" "$reportDir/host-populated-upgrade.log"
else
  node scripts/oqe/host-populated-upgrade.mjs "$baseline" > "$reportDir/host-populated-upgrade.log"
fi
# The full lane includes every previously scoped browser case and all registered DB cases.
# It is explicitly enabled for the next reviewed Test-only workflow, never normal product.
if [[ "${KHATA_QA_FULL_COVERAGE:-}" == 1 ]]; then
  bash scripts/oqe/run-full-web-db.sh "$reportDir"
  echo 'Full browser/database evidence passed; physical Android remains separate.'
  exit 0
fi
central=(e2e-central/lottery.spec.ts e2e-central/seller-statement-parity.spec.ts e2e-central/lottery-results.spec.ts e2e-central/oqe-controls.spec.ts)
ledger=(e2e-ledger/accounting.spec.ts)
PLAYWRIGHT_JSON_OUTPUT_FILE="$reportDir/central.json" node_modules/.bin/playwright test --config playwright.central.config.ts --reporter=list,json "${central[@]}"
node scripts/oqe/browser-receipt.mjs central "$reportDir/central.json" "${central[@]}" > "$reportDir/central-verified.json"
PLAYWRIGHT_JSON_OUTPUT_FILE="$reportDir/ledger.json" node_modules/.bin/playwright test --config playwright.ledger.config.ts --reporter=list,json "${ledger[@]}"
node scripts/oqe/browser-receipt.mjs ledger "$reportDir/ledger.json" "${ledger[@]}" > "$reportDir/ledger-verified.json"
echo 'Scoped local/browser checks passed. Populated signed Android upgrade and approved live relay remain separate evidence.'
