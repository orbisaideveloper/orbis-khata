"""Exercise the pinned emulator action's per-line sh -c contract without a device."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / '.github/workflows/android.yml').read_text(encoding='utf-8')
action = source.split('      - name: Android emulator package and startup tests\n', 1)[1]
action = action.split('      - name: Preserve Android diagnostics\n', 1)[0]
assert 'reactivecircus/android-emulator-runner@a421e43855164a8197daf9d8d40fe71c6996bb0d' in action
match = re.search(r'^          script: (.+)$', action, re.MULTILINE)
assert match and match.group(1) == 'sh scripts/android-emulator-candidate.sh'
script = match.group(1)
helper = root / 'scripts/android-emulator-candidate.sh'
subprocess.run(['sh', '-n', str(helper)], check=True)

with tempfile.TemporaryDirectory() as td:
    folder = Path(td)
    bin_dir = folder / 'bin'
    bin_dir.mkdir()
    (folder / 'scripts').mkdir()
    shutil.copyfile(helper, folder / 'scripts' / helper.name)
    log = folder / 'calls'
    for name, body in (
        ('python3', '''test "$KHATA_ANDROID_CI_DIAGNOSTICS" = 1 || exit 99
test "$*" = "scripts/khata.py test android-device" || exit 98
printf '%s\\n' "device" >> "$FAKE_LOG"
exit "$FAKE_TEST_RC"'''),
        ('adb', '''printf '%s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  "$FAKE_ADB_FAIL"*) exit 23 ;;
esac
exit 0'''),
        ('bash', 'printf "%s\\n" "$*" >> "$FAKE_LOG"; exit "$FAKE_KEYSTORE_RC"'),
    ):
        path = bin_dir / name
        path.write_text('#!/bin/sh\n' + body + '\n', encoding='utf-8')
        path.chmod(0o755)
    env = {**os.environ, 'PATH': str(bin_dir) + ':' + os.environ['PATH'],
           'FAKE_LOG': str(log), 'FAKE_TEST_RC': '0',
           'FAKE_ADB_FAIL': 'never-match', 'FAKE_KEYSTORE_RC': '0'}

    def invoke(**updates):
        log.write_text('')
        # Pinned action splits script by newline and execs each through sh -c.
        for line in script.splitlines():
            result = subprocess.run(['sh', '-c', line], cwd=td,
                                    env={**env, **updates})
            if result.returncode:
                break
        return result.returncode, log.read_text().splitlines()

    rc, calls = invoke(FAKE_TEST_RC='17')
    assert rc == 17, (rc, calls)
    assert calls[0] == 'device'
    for label in ('back', 'pdf'):
        for suffix in ('.png', '-window.txt', '-activity.txt', '-crash.txt'):
            assert any(call.startswith(f'pull /data/local/tmp/orbis-foreground-{label}{suffix} ')
                       for call in calls), calls
    assert 'shell dumpsys -t 5 window windows' in calls
    assert 'logcat -d -b crash -t 200' in calls
    assert not any(call.startswith('install -r') for call in calls)
    assert not any('android-keystore-probe-ci.sh' in call for call in calls)
    rc, calls = invoke(FAKE_TEST_RC='17', FAKE_ADB_FAIL='pull')
    assert rc == 17 and 'logcat -d -b crash -t 200' in calls, (rc, calls)

    expected = ['device',
                'install -r android/app/build/outputs/apk/debug/app-debug.apk',
                'shell am start -W -n com.orbisaideveloper.khata/.MainActivity',
                'shell pidof com.orbisaideveloper.khata',
                'exec-out screencap -p', 'scripts/android-keystore-probe-ci.sh']
    rc, calls = invoke()
    assert rc == 0 and calls == expected, (rc, calls)
    for i in range(1, 5):
        rc, calls = invoke(FAKE_ADB_FAIL=expected[i])
        assert rc == 23 and calls == expected[:i + 1], (rc, calls)
    rc, calls = invoke(FAKE_KEYSTORE_RC='29')
    assert rc == 29 and calls == expected, (rc, calls)
print('PASS: pinned action per-line invocation; device failure and diagnostic failure preserve exit; success path and all five startup/Keystore failure stops verified.')
