"""Deterministic shell-contract test. Does not contact a device or execute Gradle."""
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / '.github/workflows/android.yml').read_text(encoding='utf-8')
start = source.index('          script: |\n') + len('          script: |\n')
end = source.index('      - name: Preserve Android diagnostics', start)
script = '\n'.join(line[12:] for line in source[start:end].splitlines()) + '\n'
subprocess.run(['sh', '-n'], input=script, text=True, check=True)
with tempfile.TemporaryDirectory() as td:
    folder = Path(td)
    bin_dir = folder / 'bin'
    bin_dir.mkdir()
    log = folder / 'calls'
    for name, body in (
        ('python3', 'exit "$FAKE_TEST_RC"'),
        ('adb', 'printf "%s\\n" "$*" >> "$FAKE_LOG"; exit 0'),
        ('bash', 'printf "%s\\n" "$*" >> "$FAKE_LOG"; exit 0'),
    ):
        path = bin_dir / name
        path.write_text('#!/bin/sh\n' + body + '\n', encoding='utf-8')
        path.chmod(0o755)
    env = {**os.environ, 'PATH': str(bin_dir) + ':' + os.environ['PATH'],
           'FAKE_LOG': str(log), 'FAKE_TEST_RC': '17'}
    failure = subprocess.run(['sh'], input=script, text=True, cwd=td, env=env)
    assert failure.returncode == 17, failure.returncode
    calls = log.read_text()
    assert 'pull /data/local/tmp/orbis-foreground-back.png' in calls
    assert 'pull /data/local/tmp/orbis-foreground-pdf-crash.txt' in calls
    assert 'install -r' not in calls
    log.write_text('')
    env['FAKE_TEST_RC'] = '0'
    subprocess.run(['sh'], input=script, text=True, cwd=td, env=env, check=True)
    calls = log.read_text()
    assert 'install -r' in calls
    assert 'orbis-foreground-back.png' not in calls
    assert 'android-keystore-probe-ci.sh' in calls
print('PASS: foreground diagnostics preserve failure exit and original successful startup/keystore path.')
