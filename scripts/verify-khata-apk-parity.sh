#!/usr/bin/env bash
# Local/browser coverage only. This does not certify a signed Android upgrade or live QA relay.
set -euo pipefail
cd "$(dirname "$0")/.."
test -x node_modules/.bin/vitest && test -x node_modules/.bin/playwright || {
  echo 'Install the locked project dependencies and the project Chromium runtime first.' >&2
  exit 1
}
baseline="${1:?Supply the full Git SHA of the signed baseline for the active Play track}"
[[ "$baseline" =~ ^[0-9a-f]{40}$ ]] || { echo 'Expected a full lowercase Git SHA.' >&2; exit 1; }
git merge-base --is-ancestor "$baseline" HEAD || { echo 'The signed Play baseline is not an ancestor of this candidate.' >&2; exit 1; }
printf 'Play baseline: %s\nCandidate HEAD: %s\n' "$baseline" "$(git rev-parse HEAD)"
npm run typecheck
node scripts/verify-qa-private-http.mjs
node scripts/verify-qa-private-sql.mjs
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=15000 \
  src/accounting/api-boundaries.test.ts src/accounting/PartyLedger.test.tsx \
  src/accounting/ledger-export.test.ts src/native-local/runtime.test.ts \
  src/native-local/seller-posted-customer-statement.test.ts \
  src/lottery/seller-single-save.test.tsx src/lottery/seller-recovery-phone.test.ts \
  src/customer-view/MasterPartyLink.test.tsx src/customer-view/relay/LotteryRelayLedger.test.tsx \
  src/customer-view/relay/storage.test.ts src/customer-view/relay/sync.test.ts
node_modules/.bin/playwright test --config playwright.central.config.ts \
  e2e-central/seller-statement-parity.spec.ts e2e-central/lottery-results.spec.ts
node_modules/.bin/playwright test --config playwright.ledger.config.ts e2e-ledger/accounting.spec.ts
echo 'Scoped local/browser checks passed. Signed Android upgrade and approved live relay remain separate mandatory evidence.'
