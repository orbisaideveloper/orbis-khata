"""External, offline Play 28 -> 33 probe. No supplied serial, account or automation script."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = 'com.orbisaideveloper.khata'
SIGNER = '3a9eba3b2d359de2acb5f2c69de602d708c5e63f2e41851b3bc577052b83618e'
APK = {28: '08be075cd59ce3227e92622466196e7e9a12e75c0b2916fa4107207a81993cd2',
       33: '5eeddcbf7e018d89ac229c4e211232f694cbb27a20b17e55f22f1645dc8e1ddb'}
IMAGE = 'system-images;android-35;google_apis;x86_64'
SERIAL = 'emulator-5584'
PORT = '5049'
def digest_of(data):
    return hashlib.sha256(data).hexdigest()



TOOLS = {'adb':'platform-tools/adb','emulator':'emulator/emulator',
         'avdmanager':'cmdline-tools/latest/bin/avdmanager',
         **{tool:'build-tools/36.0.0/'+tool for tool in ('aapt','apksigner','zipalign')}}


class Blocked(Exception):
    pass


def require(value, reason):
    if not value:
        raise Blocked(reason)


def offline():
    require([name for _, name in socket.if_nameindex()] == ['lo'], 'LOOPBACK_ONLY_REQUIRED')


def readiness(sdk):
    missing = [name for name, path in TOOLS.items() if not os.access(sdk/path, os.X_OK)]
    if not os.access('/dev/kvm', os.R_OK | os.W_OK):
        missing.append('KVM')
    if not (sdk/'system-images/android-35/google_apis/x86_64/system.img').is_file():
        missing.append('API35_IMAGE')
    if not shutil.which('node'):
        missing.append('NODE')
    return missing


def check_metadata(data):
    require(data.get('status') == 'PASS' and data.get('scope') == 'ORDINARY_ARTIFACT_IDENTITY_ONLY',
            'ARTIFACT_CHECK_REQUIRED')
    for name, code in [('baseline',28),('candidate',33)]:
        row = data.get(name, {})
        require((row.get('package'), row.get('signer'), row.get('versionCode'), row.get('sha256')) ==
                (PACKAGE, SIGNER, code, APK[code]), 'UNAPPROVED_PAIR')


def installed(details, code, digest, previous=None):
    def one(pattern):
        values = re.findall(pattern, details, re.M)
        require(len(values) == 1, 'AMBIGUOUS_PACKAGE')
        return values[0]
    require(one(r'^\s*versionCode=(\d+)\b') == str(code) and digest == APK[code], 'INSTALLED_APK_MISMATCH')
    uid = one(r'^\s*(?:appId|userId)=(\d+)\s*$')
    first = one(r'^\s*firstInstallTime=(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s*$')
    require(previous is None or previous == (uid,first), 'INSTALL_CONTINUITY_LOST')
    return uid,first


def hierarchy(raw):
    require(len(raw) < 2_000_000 and b'<!' not in raw, 'UNSAFE_UI_DUMP')
    root = ET.fromstring(raw)
    nodes = list(root.iter('node'))
    require(nodes and all(n.get('package') == PACKAGE and n.get('password') == 'false'
                          for n in nodes), 'PRIVATE_OR_FOREIGN_UI')
    return nodes


def label(n):
    return (n.get('text') or n.get('content-desc') or '').strip()


def owner_hash(labels,salt,previous):
    # Never persist the display ID or a reusable account fingerprint.
    ids=[text for text in labels if re.fullmatch(r'ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}',text)]
    require(len(ids)==1,'ACCOUNT_NOT_OBSERVED')
    current=digest_of(salt+ids[0].encode())
    require(previous is None or current==previous,'ACCOUNT_CHANGED')
    return current


def reconcile(nodes, nonce):
    # Exact visible labels only. No approximate text, floating point or inferred empty ledger.
    texts = [label(n) for n in nodes if label(n)]
    def money(paise):
        return f'₹{paise//100}.{paise%100:02}'
    income, expense = 50001, 30002
    expected = {'Opening balance':0,'Credit':income,'Debit':expense,
                'Closing balance':income-expense,'Total income':income,'Total expense':expense}
    for title, amount in expected.items():
        hits = [texts[i+1] for i, text in enumerate(texts[:-1]) if text == title and texts[i+1].startswith('₹')]
        require(hits == [money(amount)], 'TOTALS_MISSING_OR_CHANGED')
    for marker, value, balance in [('In'+nonce,income,income),('Out'+nonce,expense,income-expense)]:
        require(texts.count(marker) == 1, 'MISSING_OR_DUPLICATE_NOTE')
        start = texts.index(marker)
        values = [x for x in texts[start+1:] if x.startswith('₹') and x != '₹0.00']
        require(values[:2] == [money(value), money(balance)], 'WRONG_ROW_OR_BALANCE')
    require('No transactions found.' not in texts, 'EMPTY_BOOK')
    return expected


def run(args, env, timeout=45, input_data=None):
    result = subprocess.run(args, env=env, input=input_data, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL,timeout=timeout,check=False)
    require(result.returncode == 0, 'TOOL_FAILED')
    return result.stdout.strip()


def check_target(proc, devices, name, expected, transport=None):
    require(proc.poll() is None and re.fullmatch(r'khata_[0-9a-f]{24}',expected), 'AVD_NOT_OWNED')
    rows = devices.decode().strip().splitlines()
    require(len(rows)==2 and rows[0]=='List of devices attached', 'UNEXPECTED_TARGET_COUNT')
    match = re.fullmatch(SERIAL+r'\s+device\s+.*transport_id:(\d+)',rows[1])
    require(match and name.splitlines()==[expected.encode(),b'OK'], 'WRONG_AVD')
    require(transport is None or transport==match[1], 'TRANSPORT_CHANGED')
    return match[1]


class Device:
    def __init__(self, sdk, env, proc, name, report):
        self.adb = [sdk/TOOLS['adb'],'-P',PORT]
        self.env, self.proc, self.name, self.report = env, proc, name, report
        self.transport = None
        self.salt = secrets.token_bytes(32)

    def command(self, *args):
        offline()
        devices = run(self.adb+['devices','-l'],self.env)
        name = run(self.adb+['-s',SERIAL,'emu','avd','name'],self.env)
        self.transport = check_target(self.proc,devices,name,self.name,self.transport)
        return run(self.adb+['-t',self.transport,*args],self.env,90)

    def shell(self,*args):
        return self.command('shell',*args).decode().strip()

    def install(self, path, code, previous=None):
        require((code==28 and previous is None) or (code==33 and previous is not None),'INVALID_INSTALL_ORDER')
        if code==28:
            packages=self.shell('pm','list','packages').splitlines()
            require('package:android' in packages and 'package:'+PACKAGE not in packages,'NOT_A_FRESH_AVD')
        require(digest_of(path.read_bytes())==APK[code],'APK_CHANGED')
        flags=['-r'] if code==33 else []
        result=self.command('install',*flags,str(path))
        require(result and result.splitlines()[-1]==b'Success','INSTALL_FAILED')
        installed_path=self.shell('pm','path',PACKAGE)
        require(re.fullmatch(r'package:/data/app/[A-Za-z0-9_~+=./-]+/base\.apk',installed_path),'SPLIT_OR_WRONG_PACKAGE')
        digest=self.shell('sha256sum',installed_path[8:]).split()[0]
        identity=installed(self.shell('dumpsys','package',PACKAGE),code,digest,previous)
        self.report['installs'].append({'code':code,'sha256':digest,'identityHash':digest_of(repr(identity).encode())})
        return identity

    def screen(self):
        path='/data/local/tmp/'+self.name+secrets.token_hex(5)+'.xml'
        require(path in self.shell('uiautomator','dump',path),'UI_DUMP_FAILED')
        raw=self.command('exec-out','cat',path)
        nodes=hierarchy(raw)
        self.report['uiHashes'].append(digest_of(raw))
        return nodes

    def tap(self, names, field=False):
        nodes=self.screen()
        matches=[n for n in nodes if label(n) in names and n.get('enabled')=='true'
                 and (n.get('class')=='android.widget.EditText' if field else n.get('clickable')=='true')]
        require(len(matches)==1,'CONTROL_NOT_UNIQUE')
        bounds=re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',matches[0].get('bounds',''))
        require(bounds,'CONTROL_BOUNDS')
        x,y,u,v=map(int,bounds.groups())
        require(x<u and y<v,'CONTROL_OFFSCREEN')
        self.shell('input','tap',str((x+u)//2),str((y+v)//2))

    def ledger(self):
        self.shell('am','force-stop',PACKAGE)
        running=self.shell('ps','-A','-o','NAME').split()
        require('NAME' in running and PACKAGE not in running,'APP_STILL_RUNNING')
        response=self.shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
        require('Status: ok' in response,'ACTIVITY_FAILED')
        time.sleep(3)
        labels=[label(n) for n in self.screen()]
        require('Daily accounts' in labels,'NO_OFFLINE_ENROLLED_LEDGER')
        self.report['ownerHash']=owner_hash(labels,self.salt,self.report.get('ownerHash'))
        self.tap({'Daily accounts'})
        self.home()

    def home(self):
        labels={label(n) for n in self.screen()}
        require({'Money received','Money paid','All transactions'}<=labels,'LEDGER_NOT_OBSERVED')

    def seed(self, nonce):
        labels=[label(n) for n in self.screen()]
        require('₹0.00' in labels and all(x=='₹0.00' for x in labels if '₹' in x),'NO_ZERO_BASELINE')
        for action, amount, note in [('Money received','500.01','In'+nonce),('Money paid','300.02','Out'+nonce)]:
            self.tap({action})
            for labels,value in [({'Amount'},amount),({'Note (optional)','Description','Optional'},note)]:
                self.tap(labels,field=True)
                require(re.fullmatch(r'[a-zA-Z0-9.]+',value),'INVALID_SYNTHETIC_VALUE')
                self.shell('input','text',value)
                require(any(n.get('class')=='android.widget.EditText' and label(n)==value
                            for n in self.screen()),'FIELD_NOT_OBSERVED')
            self.tap({'Save'})
            self.home()

    def readback(self, nonce, stage):
        self.tap({'All transactions'})
        values=reconcile(self.screen(),nonce)
        self.report['readbacks'].append({'stage':stage,'paise':values,
                                         'notePairHash':digest_of(nonce.encode()),
                                         'screenHash':self.report['uiHashes'][-1]})


def journey(device, pair, report):
    nonce=secrets.token_hex(6)
    report['stage']='install28'
    original=device.install(pair[0],28)
    report['stage']='oldNormalUI'
    device.ledger()
    device.seed(nonce)
    device.readback(nonce,'seed')
    report['stage']='oldRestart'
    device.ledger()
    device.readback(nonce,'oldRestart')
    report['stage']='inPlace33'
    device.install(pair[1],33,original)
    for stage in ('upgraded','upgradedRestart'):
        report['stage']=stage
        device.ledger()
        device.readback(nonce,stage)
    require([r['stage'] for r in report['readbacks']]==['seed','oldRestart','upgraded','upgradedRestart'],
            'INCOMPLETE_UI_EVIDENCE')
    require(len(report['uiHashes'])>=4 and [i['code'] for i in report['installs']]==[28,33],
            'MISSING_DEVICE_EVIDENCE')
    require(all(r['notePairHash']==digest_of(nonce.encode()) and r['screenHash'] in report['uiHashes']
                and r['paise']==report['readbacks'][0]['paise'] for r in report['readbacks']),
            'READBACK_EVIDENCE_CHANGED')


def execute(sdk, work, env, pair, report):
    offline()
    require(not readiness(sdk),'HOST_NOT_READY')
    require(os.getuid()!=0,'UNPRIVILEGED_VM_REQUIRED')
    for port in (5037,int(PORT),5584,5585):
        with socket.socket() as probe:
            probe.bind(('127.0.0.1',port))
    name='khata_'+secrets.token_hex(12)
    env.update(ANDROID_AVD_HOME=str(work/'avd'),ANDROID_USER_HOME=str(work/'android'),
               ANDROID_ADB_SERVER_PORT=PORT,ADB_SERVER_SOCKET='tcp:127.0.0.1:'+PORT)
    (work/'avd').mkdir()
    run([sdk/TOOLS['avdmanager'],'create','avd','-n',name,'-k',IMAGE,'-d','pixel_6'],env,input_data=b'no\n')
    config=work/'avd'/(name+'.avd')/'config.ini'
    require(config.is_file() and config.resolve().is_relative_to(work),'AVD_NOT_PRIVATE')
    adb=[sdk/TOOLS['adb'],'-P',PORT]
    run(adb+['start-server'],env)
    try:
        proc=subprocess.Popen([sdk/TOOLS['emulator'],'-avd',name,'-port','5584','-no-snapshot',
                               '-no-window','-no-audio','-no-boot-anim','-accel','on','-gpu','swiftshader_indirect'],
                              env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            run(adb+['-s',SERIAL,'wait-for-device'],env,120)
            device=Device(sdk,env,proc,name,report)
            deadline=time.monotonic()+120
            while device.shell('getprop','sys.boot_completed')!='1':
                require(time.monotonic()<deadline,'BOOT_TIMEOUT')
                time.sleep(2)
            require(device.shell('getprop','ro.kernel.qemu')=='1' and
                    device.shell('getprop','ro.build.version.sdk')=='35','WRONG_IMAGE')
            journey(device,pair,report)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
    finally:
        run(adb+['kill-server'],env)


def evaluate(args,report):
    sdk=args.sdk.resolve()
    report['missing']=readiness(sdk)
    report['runnerSha256']=digest_of(Path(__file__).read_bytes())
    report['expectedApkHashes']=APK
    if args.mode=='probe':
        require(not report['missing'],'HOST_NOT_READY')
        offline()
        report['stage']='hostReadyOnly'
        return
    require(args.old and args.new,'BOTH_APKS_REQUIRED')
    with tempfile.TemporaryDirectory(prefix='khata-private-') as temp:
        work=Path(temp)
        env=dict(HOME=temp,ANDROID_HOME=str(sdk),ANDROID_SDK_ROOT=str(sdk),PATH=os.environ['PATH'],
                 LANG='C.UTF-8',TMPDIR=temp)
        pair=[]
        report['stage']='artifactHashes'
        for code,path in [(28,args.old),(33,args.new)]:
            require(path.is_file() and not path.is_symlink() and path.stat().st_size<32*1024*1024,'APK_FILE_REQUIRED')
            data=path.read_bytes()
            require(digest_of(data)==APK[code],'UNREVIEWED_APK')
            target=work/f'{code}.apk'
            target.write_bytes(data)
            pair.append(target)
        report['stage']='packageSignerAlignment'
        data=json.loads(run(['node',ROOT/'scripts/oqe/ordinary-upgrade-preflight.mjs',*pair,
                             SIGNER,'28',sdk/'build-tools/36.0.0'],env,120))
        check_metadata(data)
        report['identity']=data
        if args.mode=='inspect':
            return
        require(not os.environ.get('CI') and not os.environ.get('GITHUB_ACTIONS'),'LOCAL_EXECUTION_ONLY')
        report['stage']='isolatedEmulator'
        execute(sdk,work,env,pair,report)
        report['dailyLedgerUi']='OBSERVED'
        report['stage']='dailyLedgerOnly'


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['probe','inspect','execute'])
    parser.add_argument('--sdk',required=True,type=Path)
    parser.add_argument('--old',type=Path)
    parser.add_argument('--new',type=Path)
    parser.add_argument('--report',required=True,type=Path)
    args=parser.parse_args()
    os.umask(0o077)
    require(not args.report.resolve().is_relative_to(ROOT),'EXTERNAL_RECEIPT_REQUIRED')
    report={'schema':1,'mode':args.mode,'stage':'host','status':'BLOCKED','release':'HOLD',
            'identity':'NOT_VERIFIED','dailyLedgerUi':'NOT_RUN','hardwareKeystore':'NOT_VERIFIED',
            'backupRestore':'NOT_RUN','lottery':'NOT_RUN','physicalUpgrade':'NOT_RUN',
            'installs':[],'readbacks':[],'uiHashes':[]}
    with args.report.open('x') as out:
        try:
            evaluate(args,report)
            report['status']='PARTIAL' if args.mode=='execute' else 'CHECKED_ONLY'
        except Blocked as error:
            report['reason']=str(error)
        except Exception as error:
            report['reason']=type(error).__name__
        finally:
            json.dump(report,out,indent=2)
            out.write('\n')
    print(report['status'],report['stage'],report.get('reason',''))
    return 2 if report['status']=='BLOCKED' else 3 if args.mode=='execute' else 0


if __name__=='__main__':
    raise SystemExit(main())
