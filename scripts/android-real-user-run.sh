#!/usr/bin/env bash
set -euo pipefail
set +x
: "${TEST_EMAIL:?Test email not set}"
: "${TEST_PASSWORD:?Test password not set}"
: "${RUN_ID:?Run identifier not set}"
: "${GITHUB_SHA:?Commit SHA not set}"
report_dir="android/app/build/reports/real-user"
mkdir -p "$report_dir"
# This trap writes a machine-readable FAIL if any tool or instrumentation stage
# returns nonzero. It never prints or records the reviewer password.
finish_report() {
  local exit_code=$?
  trap - EXIT
  if (( exit_code != 0 )) && [[ ! -s "$report_dir/status.json" ]]; then
    printf '{"schema":"orbis.android.real_user.v1","result":"FAIL","run_id":"%s","commit":"%s","stage":"RUNNER_OR_INSTRUMENTATION","evidence":"instrumentation.txt"}\n' "$RUN_ID" "$GITHUB_SHA" > "$report_dir/status.json"
  fi
  exit "$exit_code"
}
trap finish_report EXIT
# Do not retain a previous run verdict in a reused acceptance environment.
rm -f "$report_dir/status.json" "$report_dir/instrumentation.txt" "$report_dir/keystore-status.json" "$report_dir/final-screen.png"
python3 scripts/khata.py test android-device
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
# An ordinary software-only emulator cannot enroll the protected native store.
# Probe before invoking the credentialed test; BLOCKED remains non-green.
probe_dir="android/app/build/reports/native-keystore"
mkdir -p "$probe_dir"
rm -f "$probe_dir/status.json"
probe_result=INCONCLUSIVE
if bash scripts/android-keystore-probe-ci.sh && [[ -s "$probe_dir/status.json" ]]; then
  cp "$probe_dir/status.json" "$report_dir/keystore-status.json"
  if ! probe_result="$(python3 - "$probe_dir/status.json" <<'PYPROBE'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as file:
    probe = json.load(file)
assert probe["schema"] == "orbis.android.keystore.probe.v1"
assert probe["no_credentials_used"] is True
pairs = {
    ("PASS_HARDWARE_KEY", "HARDWARE_CONFIRMED"): "HARDWARE_CONFIRMED",
    ("BLOCKED_SOFTWARE_KEYSTORE", "SOFTWARE_ONLY"): "SOFTWARE_ONLY",
}
print(pairs.get((probe["result"], probe["capability"]), "INCONCLUSIVE"))
PYPROBE
)"; then
    probe_result=INCONCLUSIVE
  fi
fi
if [[ "$probe_result" != HARDWARE_CONFIRMED ]]; then
  printf '{"schema":"orbis.android.real_user.v1","result":"BLOCKED","run_id":"%s","commit":"%s","stage":"KEYSTORE_PREFLIGHT","capability":"%s","reviewer_test_started":false}\n' "$RUN_ID" "$GITHUB_SHA" "$probe_result" > "$report_dir/status.json"
  echo "Authenticated acceptance blocked before reviewer sign-in: $probe_result"
  exit 1
fi
pass_b64="$(printf '%s' "$TEST_PASSWORD" | base64 -w0)"
adb shell am instrument -w -r \
  -e class com.orbisaideveloper.khata.AndroidAuthenticatedAcceptanceTest \
  -e khata_email "$TEST_EMAIL" \
  -e khata_password_b64 "$pass_b64" \
  -e khata_run "$RUN_ID" \
  com.orbisaideveloper.khata.test/androidx.test.runner.AndroidJUnitRunner \
  > "$report_dir/instrumentation.txt" 2>&1
unset pass_b64
if ! grep -q '^OK (1 test)' "$report_dir/instrumentation.txt"; then
  echo 'Authenticated acceptance FAILED; inspect protected instrumentation artifact'
  exit 1
fi
printf '{"schema":"orbis.android.real_user.v1","result":"PASS","run_id":"%s","commit":"%s","tenant":"ORBIS Automation Test","test":"login-company-party-item-sale-receipt-ledger"}\n' "$RUN_ID" "$GITHUB_SHA" > "$report_dir/status.json"
echo 'Authenticated acceptance PASS; evidence artifact generated'
