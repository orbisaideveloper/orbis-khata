#!/bin/sh
# The pinned emulator action runs each input line through a separate sh -c.
# Keep the complete device and diagnostic transaction in one shell.
set -e
if KHATA_ANDROID_CI_DIAGNOSTICS=1 python3 scripts/khata.py test android-device; then
  :
else
  result=$?
  out=android/app/build/reports/foreground-diagnostics
  mkdir -p "$out"
  for label in back pdf; do
    for suffix in .png -window.txt -activity.txt -crash.txt; do
      adb pull "/data/local/tmp/orbis-foreground-${label}${suffix}" "$out/" || true
    done
  done
  adb shell dumpsys -t 5 window windows > "$out/after-window.txt" || true
  adb logcat -d -b crash -t 200 > "$out/after-crash.txt" || true
  exit "$result"
fi
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.orbisaideveloper.khata/.MainActivity
adb shell pidof com.orbisaideveloper.khata
mkdir -p android/app/build/reports/native-preview
adb exec-out screencap -p > android/app/build/reports/native-preview/welcome.png
bash scripts/android-keystore-probe-ci.sh
