#!/usr/bin/env python3
"""No-network/no-test-suite smoke checks for the Khata runner itself."""
import contextlib
import importlib.util
import io
import json
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
source = Path(__file__).with_name('khata.py')
spec = importlib.util.spec_from_file_location('khata_under_test', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
assert module.STAGES == ['ubuntu-preflight', 'knip', 'jscpd', 'playwright', 'npm-ls',
                         'npm-audit', 'lint', 'typecheck', 'build', 'sql', 'coverage']
for remote in ('https://github.com/orbisaideveloper/orbis-khata',
               'https://github.com/orbisaideveloper/orbis-khata.git',
               'git@github.com:orbisaideveloper/orbis-khata.git'):
    with patch.object(module, 'git', side_effect=['main', 'a'*40, remote]), patch.object(module, 'cmd', return_value=SimpleNamespace(returncode=0)):
        assert module.baseline() == ('main', 'a'*40, remote)
for remote in ('https://github.com/other/orbis-khata',
               'https://github.com/orbisaideveloper/orbis-khata.evil'):
    with patch.object(module, 'git', side_effect=['main', 'a'*40, remote]):
        try:
            module.baseline()
        except RuntimeError:
            pass
        else:
            raise AssertionError('Wrong repository accepted')
# No signing material, network calls or real CI event are used here.
with tempfile.TemporaryDirectory() as td:
    event_file = Path(td) / 'event.json'
    branch = 'cp28-verify/20261222'
    ref = 'refs/heads/' + branch
    repo = 'orbisaideveloper/orbis-khata'
    head = 'a' * 40
    inputs = {'signed_release': 'true', 'version_code': '33', 'version_name': '1.0.32'}
    event = {'ref': branch, 'repository': {'full_name': repo}, 'inputs': inputs}
    env = {'GITHUB_ACTIONS': 'true', 'CI': 'true', 'GITHUB_EVENT_NAME': 'workflow_dispatch',
           'GITHUB_REPOSITORY': repo, 'GITHUB_REF': ref, 'GITHUB_REF_TYPE': 'branch',
           'GITHUB_WORKFLOW_REF': repo + '/.github/workflows/android.yml@' + ref,
           'GITHUB_WORKFLOW_SHA': head, 'GITHUB_SHA': head, 'GITHUB_EVENT_PATH': str(event_file)}
    paths = '.github/workflows/android.yml\0scripts/khata-selftest.py\0scripts/khata.py\0src/accounting/PartyLedger.test.tsx\0src/auth/AppSession.test.tsx\0'
    answers = [branch, head, 'https://github.com/' + repo + '.git',
               '186d69b649177b1a3bf1a1dbb279f432af1fcf48', 'eaaf2752e203a252ebecd6177d6593dbe2ffaf71',
               paths, '']

    def dispatch_case(valid=False, context=env, payload=event, checkout=answers, android=True):
        event_file.write_text(payload if isinstance(payload, str) else json.dumps(payload), encoding='utf-8')
        with patch.dict(os.environ, context, clear=True), patch.object(module, 'git', side_effect=checkout), \
                patch.object(module, 'cmd', return_value=SimpleNamespace(returncode=0)):
            try:
                result = module.baseline(android=android)
            except RuntimeError:
                assert not valid
            else:
                assert valid and result == tuple(answers[:3]), 'Unexpected CP28 authorization'

    dispatch_case(True)
    dispatch_case(True, payload={**event, 'ref': ref})
    dispatch_case(android=False)
    for key in env:
        dispatch_case(context={k: v for k, v in env.items() if k != key})
        dispatch_case(context={**env, key: env[key] + '-wrong'})
    for key, value in [('GITHUB_EVENT_NAME', 'push'), ('GITHUB_EVENT_NAME', 'pull_request'),
                       ('GITHUB_REF', ref.upper()), ('GITHUB_REPOSITORY', repo.upper())]:
        dispatch_case(context={**env, key: value})
    for payload in ['{', 'null', '[]', '{}', '{"ref":"wrong",' + json.dumps(event)[1:],
                    {**event, 'ref': 'main'}, {**event, 'repository': {'full_name': repo.upper()}},
                    {**event, 'inputs': None}, {**event, 'inputs': {**inputs, 'extra': 'true'}}]:
        dispatch_case(payload=payload)
    for key, value in [('signed_release', False), ('signed_release', True), ('signed_release', 'false'),
                       ('version_code', 33), ('version_code', '033'), ('version_name', '1.0.33')]:
        dispatch_case(payload={**event, 'inputs': {**inputs, key: value}})
        dispatch_case(payload={**event, 'inputs': {k: v for k, v in inputs.items() if k != key}})
    for index, value in [(0, 'main'), (0, branch.upper()), (1, 'b' * 40), (2, 'https://github.com/other/repo'),
                         (3, 'b' * 40), (3, answers[3] + ' ' + head), (4, 'b' * 40),
                         (5, paths.replace('AppSession.test.tsx', 'AppSession.tsx')),
                         (5, paths.replace('PartyLedger.test.tsx', 'PartyLedger.tsx')),
                         (5, paths + 'src/App.tsx\0'), (5, ''), (6, ' M scripts/khata.py'), (6, '?? x')]:
        dispatch_case(checkout=answers[:index] + [value] + answers[index + 1:])
    print('PASS CP28 Android-only dispatch, event, version, repository and exact source cases')

with tempfile.TemporaryDirectory() as td:
    work = Path(td)
    (work / 'src').mkdir()
    candidate = work / 'src/App.tsx'
    candidate.write_text('const a = 1\n', encoding='utf-8')
    old_root = module.ROOT
    old_cache = module.CACHE
    old_downloads = module.downloads
    try:
        module.ROOT = work
        module.CACHE = work / 'cache'
        module.downloads = lambda: work / 'downloads'
        (work / 'downloads').mkdir()
        first = module.fingerprint(['src/App.tsx'])
        candidate.write_text('const a = 2\n', encoding='utf-8')
        assert module.fingerprint(['src/App.tsx']) != first
        module.atomic(module.CACHE / 'state.json', json.dumps({'status': 'FAIL', 'stage': 'jscpd'}))
        old_report = work / 'downloads' / module.REPORT_NAME
        old_report.write_text('FINAL: FAIL\n', encoding='utf-8')
        before = sorted(str(p.relative_to(work)) for p in work.rglob('*'))
        with contextlib.redirect_stdout(io.StringIO()) as output:
            module.status()
        after = sorted(str(p.relative_to(work)) for p in work.rglob('*'))
        assert before == after, 'status modified files'
        assert 'FINAL: FAIL' in output.getvalue() and 'READ ONLY' in output.getvalue()
    finally:
        module.ROOT = old_root
        module.CACHE = old_cache
        module.downloads = old_downloads
with patch.object(module, 'cmd', return_value=SimpleNamespace(returncode=0, stdout=' M x\n?? y\n', stderr='')):
    assert module.git('status', '--porcelain=v1') == ' M x\n?? y'
with patch.object(module, 'cmd', return_value=SimpleNamespace(returncode=0, stdout='  x\0', stderr='')):
    assert module.git('ls-files', '-z') == '  x\0'
s={'id':'r','pid':5,'status':'PASS','stage':'complete','fingerprint':'fp'}
lines=['Run ID: r','Fingerprint: fp',*('PASS: '+n for n in module.STAGES),
       'FINAL SOURCE / GIT INTEGRITY: PASS','Source integrity: PASS; Git status unchanged: PASS','FINAL: PASS']
assert module.final_ok('r',0,s,lines,'fp',5)
assert not module.final_ok('old',0,s,lines,'fp',5)
assert not module.final_ok('r',1,s,lines,'fp',5)
assert not module.final_ok('r',0,s,lines[:-1],'fp',5)
android_env = {
    'VITE_ORBIS_CUSTOMER_API_URL': 'https://identity.example.com',
    'VITE_KHATA_DATA_URL': 'https://data.example.com/functions/v1/orbis-khata-data',
}
module.android_preflight(android_env)
for invalid in ({}, {**android_env, 'VITE_KHATA_DEMO': 'true'},
                {**android_env, 'VITE_KHATA_DATA_URL': 'http://localhost'},
                {**android_env, 'VITE_ORBIS_CUSTOMER_API_URL': 'https://user:secret@example.com'}):
    try:
        module.android_preflight(invalid)
    except RuntimeError:
        pass
    else:
        raise AssertionError('Unsafe Android configuration accepted')
with tempfile.TemporaryDirectory() as td:
    p = Path(td) / module.REPORT_NAME
    p.write_text('Run ID: r\nFINAL: PASS\n')
    with patch.object(module.shutil, 'which', return_value='/bin/true'), patch.object(module.subprocess, 'run', return_value=SimpleNamespace(returncode=0)):
        assert module.share_report(p, 'r')
        assert not module.share_report(p, 'stale')
# Release material must never survive a failed build or enter a report.
import base64
with patch.dict(os.environ, {'KHATA_UPLOAD_KEYSTORE_BASE64': base64.b64encode(b'private-test-key').decode()}, clear=True):
    created = None
    try:
        with module.android_signing_material(True):
            created = Path(os.environ['KHATA_UPLOAD_STORE_FILE'])
            assert created.read_bytes() == b'private-test-key'
            assert created.stat().st_mode & 0o777 == 0o600
            raise RuntimeError('simulated build failure')
    except RuntimeError:
        pass
    assert created is not None and not created.exists()
    assert 'KHATA_UPLOAD_STORE_FILE' not in os.environ
with patch.dict(os.environ, {'KHATA_UPLOAD_KEYSTORE_BASE64': 'invalid!'}, clear=True):
    try:
        with module.android_signing_material(True):
            raise AssertionError('Invalid encoding accepted')
    except RuntimeError:
        pass
manifest = '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.orbisaideveloper.khata" android:versionCode="1" android:versionName="1.0.0"><application android:allowBackup="false" android:usesCleartextTraffic="false"/></manifest>'
module.android_bundle_manifest(manifest, '1', '1.0.0')
for invalid in (manifest.replace('com.orbisaideveloper.khata', 'other.app'),
                manifest.replace('versionCode="1"', 'versionCode="2"'),
                manifest.replace('versionName="1.0.0"', 'versionName="2.0.0"'),
                manifest.replace('allowBackup="false"', 'allowBackup="true"'),
                manifest.replace('usesCleartextTraffic="false"', 'usesCleartextTraffic="true"'),
                manifest.replace('<application ', '<application android:debuggable="true" ')):
    try:
        module.android_bundle_manifest(invalid, '1', '1.0.0')
    except RuntimeError:
        pass
    else:
        raise AssertionError('Unsafe signed bundle manifest accepted')
print('SELFTEST: PASS | stage order, fingerprint invalidation, atomic state, read-only status')
