"""Synthetic control tests only. No SDK, ADB, installed app or account."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import play_upgrade as runner


def xml(texts, package=runner.PACKAGE, password='false'):
    return ('<hierarchy>'+''.join(
        f'<node text="{v}" package="{package}" password="{password}"/>' for v in texts
    )+'</hierarchy>').encode()


class Safety(unittest.TestCase):
    def test_pair_must_match_all_pins(self):
        data={'status':'PASS','scope':'ORDINARY_ARTIFACT_IDENTITY_ONLY'}
        for name,code in [('baseline',28),('candidate',33)]:
            data[name]=dict(package=runner.PACKAGE,signer=runner.SIGNER,versionCode=code,sha256=runner.APK[code])
        runner.check_metadata(data)
        for name in ('baseline','candidate'):
            for key in data[name]:
                wrong=copy.deepcopy(data)
                wrong[name][key]='invalid'
                with self.assertRaises(runner.Blocked):
                    runner.check_metadata(wrong)

    def test_no_network(self):
        with patch.object(runner.socket,'if_nameindex',return_value=[(1,'lo'),(2,'eth0')]):
            with self.assertRaisesRegex(runner.Blocked,'LOOPBACK'):
                runner.offline()

    def test_serial_nonce_transport_and_process(self):
        proc=Mock()
        proc.poll.return_value=None
        devices=b'List of devices attached\nemulator-5584 device model:pixel transport_id:7'
        name='khata_'+'a'*24
        reply=name.encode()+b'\nOK'
        self.assertEqual(runner.check_target(proc,devices,reply,name),'7')
        for rows,avd,transport in [(devices+b'\nphone device',reply,None),
                                   (devices.replace(b'emulator-5584',b'phone'),reply,None),
                                   (devices,b'another\nOK',None),(devices,reply,'8')]:
            with self.assertRaises(runner.Blocked):
                runner.check_target(proc,rows,avd,name,transport)
        proc.poll.return_value=0
        with self.assertRaises(runner.Blocked):
            runner.check_target(proc,devices,reply,name)

    def test_owner_must_be_observed_unique_and_stable(self):
        person='ORB-U-ABCDEFGH'
        original=runner.owner_hash([person],b'synthetic',None)
        self.assertEqual(original,runner.owner_hash([person],b'synthetic',original))
        for labels in [[],[person,person],['ORB-U-ABCDEFGJ'],['guest']]:
            with self.assertRaises(runner.Blocked):
                runner.owner_hash(labels,b'synthetic',original)

    def test_installed_continuity(self):
        details='versionCode=28 targetSdk=35\nuserId=10123\nfirstInstallTime=2026-12-23 11:11:11'
        current=details.replace('=28','=33')
        original=runner.installed(details,28,runner.APK[28])
        runner.installed(current,33,runner.APK[33],original)
        for changed in [details,current.replace('10123','10124'),current.replace('11:11','11:12'),current+'\nuserId=1']:
            with self.assertRaises(runner.Blocked):
                runner.installed(changed,33,runner.APK[33],original)
        with self.assertRaises(runner.Blocked):
            runner.installed(current,33,runner.APK[28],original)

    def test_refuse_sensitive_foreign_or_empty_screen(self):
        for data in [xml([]),xml(['Save'],'other'),xml(['secret'],password='true'),b'<!DOCTYPE test>']:
            with self.assertRaises(runner.Blocked):
                runner.hierarchy(data)

    def test_reconcile_both_markers_and_integer_paise(self):
        texts=['Opening balance','₹0.00','Credit','₹500.01','Debit','₹300.02',
               'Closing balance','₹199.99','Total income','₹500.01','Total expense','₹300.02',
               'Outabc','₹300.02','₹199.99','Inabc','₹500.01','₹500.01']
        def check(rows):
            return runner.reconcile(runner.hierarchy(xml(rows)),'abc')
        self.assertEqual(check(texts)['Closing balance'],19999)
        for rows in [texts[:-1],texts+['Outabc'],texts+['No transactions found.'],
                     texts[:7]+['₹200.00']+texts[8:],texts[:12],texts[:-2]+['₹500.00','₹500.01']]:
            with self.assertRaises(runner.Blocked):
                check(rows)

    def test_auth_wall_stops_before_replacement(self):
        device=Mock()
        device.ledger.side_effect=runner.Blocked('NO_OFFLINE_ENROLLED_LEDGER')
        with self.assertRaisesRegex(runner.Blocked,'NO_OFFLINE'):
            runner.journey(device,['old','new'],{})
        device.install.assert_called_once_with('old',28)
        device.seed.assert_not_called()

    def test_bad_old_readback_prevents_candidate_install(self):
        device=Mock()
        device.readback.side_effect=[None,runner.Blocked('WRONG_ROW_OR_BALANCE')]
        with self.assertRaisesRegex(runner.Blocked,'WRONG_ROW'):
            runner.journey(device,['old','new'],{})
        device.install.assert_called_once_with('old',28)

    def test_no_observation_no_result(self):
        with self.assertRaisesRegex(runner.Blocked,'INCOMPLETE_UI'):
            runner.journey(Mock(),['old','new'],dict(readbacks=[]))

    def test_cli_rejects_bad_input_and_preserves_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            fake=root/'fake.apk'
            fake.write_bytes(b'not an APK')
            path=root/'report.json'
            cmd=[sys.executable,'-B',runner.__file__,'execute','--sdk',tmp,'--old',fake,'--new',fake,'--report',path]
            result=subprocess.run(cmd,capture_output=True,check=False)
            self.assertEqual(result.returncode,2)
            before=path.read_bytes()
            report=json.loads(before)
            self.assertEqual((report['status'],report['release'],report['installs'],report['reason']),
                             ('BLOCKED','HOLD',[],'UNREVIEWED_APK'))
            self.assertNotEqual(subprocess.run(cmd,capture_output=True,check=False).returncode,0)
            self.assertEqual(before,path.read_bytes())


if __name__=='__main__':
    unittest.main()
