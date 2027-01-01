#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname -- "$0")/.."
fail() { printf 'Khata Test blocked: %s\n' "$1" >&2; exit 1; }
[[ ${GITHUB_REF:-} == refs/heads/tablet-test/lottery-v2-relay-20261221 ]] || fail 'wrong test branch'
[[ -z "$(git status --porcelain)" ]] || fail 'working tree is not clean'
tree="$(git rev-parse 'HEAD^{tree}')"
[[ "$tree" == "${KHATA_QA_APPROVED_TREE:-}" ]] || fail 'source tree is not approved'
# Set only after independently verifying that the online test touches no other link.
[[ "${KHATA_QA_RELAY_VERIFIED_TREE:-}" == "$tree" ]] || fail 'server containment not verified for this tree'
export VITE_KHATA_QA_CENTRE=true
export VITE_KHATA_SELLER_AUTOPOST_TEST=false
export KHATA_ANDROID_VERSION_CODE=16
export KHATA_ANDROID_VERSION_NAME=1.0.15-test
[[ "${VITE_KHATA_QA_STATEMENT_URL:-}" == https://gqyaxsczlmvppxuoqbox.supabase.co/functions/v1/orbis-khata-test-relay ]] || fail 'unexpected Khata endpoint'
[[ "${VITE_ORBIS_CUSTOMER_API_URL:-}" =~ ^https://[a-zA-Z0-9.-]+/?$ ]] || fail 'verified identity endpoint not set'
[[ -f "${ANDROID_HOME:-}/platforms/android-36/android.jar" ]] || fail 'SDK 36 missing'
[[ -n "${KHATA_TABLET_STORE_B64:-}" && -n "${KHATA_TABLET_SIGN_PASSWORD:-}" ]] || fail 'existing QA signing configuration required'
export KHATA_TABLET_STORE_FILE
KHATA_TABLET_STORE_FILE="$(mktemp "${RUNNER_TEMP:-/tmp}/khata-qa.XXXXXXXX")"
trap 'rm -f -- "$KHATA_TABLET_STORE_FILE"' EXIT
printf '%s' "$KHATA_TABLET_STORE_B64" | base64 --decode > "$KHATA_TABLET_STORE_FILE"
test -s "$KHATA_TABLET_STORE_FILE" || fail 'empty QA signer'
unset KHATA_TABLET_STORE_B64
export VITE_KHATA_SOURCE_SHA="$(git rev-parse HEAD)"
export VITE_KHATA_QA_CI_EVIDENCE="$(node scripts/oqe/embed-evidence.mjs "${RUNNER_TEMP:?}/khata-cp24-evidence" 16)"
npm run typecheck
npx --no-install vite build --mode lottery-qa
node pwa/worker-check.mjs
grep -rlF lottery-delta-reopen dist/assets >/dev/null
grep -rlF APPROVED_TEST_ACCOUNT_READ_ONLY dist/assets >/dev/null
grep -rlF V2_JSON_AND_HASH_COMPUTATION_ONLY dist/assets >/dev/null
grep -rlF PHASE_LIMIT dist/assets >/dev/null
npm run android:sync
(cd android && ./gradlew --no-daemon :app:assembleTabletTest)
apk="android/app/build/outputs/apk/tabletTest/app-tabletTest.apk"
test -s "$apk" || fail 'test APK not found'
tools="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d -name '36.*' | sort -V | tail -n 1)"
test -n "$tools" || fail 'build tools 36 missing'
badging="$("$tools/aapt" dump badging "$apk")"
grep -F "package: name='com.orbisaideveloper.khata.tablettest' versionCode='16' versionName='1.0.15-test'" <<< "$badging" >/dev/null || fail 'wrong APK identity or version'
grep -Fx "application-label:'Khata Test'" <<< "$badging" >/dev/null || fail 'wrong app label'
"$tools/zipalign" -c -P 16 4 "$apk"
signer="$("$tools/apksigner" verify --print-certs "$apk")"
[[ "$(grep -ic '^Signer #[0-9]\+ certificate SHA-256 digest:' <<< "$signer")" == 1 ]] || fail 'unexpected signing certificate count'
grep -Fix 'Signer #1 certificate SHA-256 digest: f5ddd7ca1dcd3b92791dfd0b09dc8ca23017e2ccb733097e235f1f3d07fef662' <<< "$signer" >/dev/null || fail 'cert does not match existing Khata Test'
sha256sum "$apk"
