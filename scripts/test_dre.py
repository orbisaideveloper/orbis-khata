import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import dre

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name); self.project=self.root/'project'; self.project.mkdir()
        (self.project/'package.json').write_text('{}'); (self.project/'package-lock.json').write_text('{"packages":{}}')
        self.host={'os':'Linux','arch':'x86_64','glibc':'2.39'}
        self.manifest={'schema':1,'source_commit':'a'*40,'inputs':dre.fingerprint(self.project),'platform':self.host,'node':'v24.22.3','npm':'11.19.1','archive_sha256':'b'*64,'parts':[{'name':'part-00','bytes':1,'sha256':'c'*64}]}
    def check(self):
        with patch.object(dre,'host',return_value=self.host): dre.check_manifest(self.manifest,self.project)
    def test_valid_manifest(self): self.check()
    def test_changed_lock(self):
        (self.project/'package-lock.json').write_text('{}')
        with self.assertRaisesRegex(ValueError,'mismatch'): self.check()
    def test_changed_package(self):
        (self.project/'package.json').write_text('{"name":"different"}')
        with self.assertRaisesRegex(ValueError,'mismatch'): self.check()
    def test_arch_mismatch(self):
        self.manifest['platform']={**self.host,'arch':'aarch64'}
        with self.assertRaisesRegex(ValueError,'incompatible'): self.check()
    def test_glibc_mismatch(self):
        self.manifest['platform']={**self.host,'glibc':'2.41'}
        with self.assertRaisesRegex(ValueError,'incompatible'): self.check()
    def test_part_name(self):
        self.manifest['parts'][0]['name']='../secret'
        with self.assertRaisesRegex(ValueError,'metadata'): self.check()
    def test_invalid_node(self):
        self.manifest['node']='v22.0.0'
        with self.assertRaisesRegex(ValueError,'runtime'): self.check()
    def test_npmrc(self):
        (self.project/'.npmrc').symlink_to('missing')
        with self.assertRaisesRegex(ValueError,'npmrc'): dre.fingerprint(self.project)
    def archive(self,entries):
        data=io.BytesIO()
        with tarfile.open(fileobj=data,mode='w') as t:
            for name,kind,target in entries:
                m=tarfile.TarInfo(name);m.type=kind;m.linkname=target;t.addfile(m)
        data.seek(0)
        with tarfile.open(fileobj=data,mode='r') as t: dre.safe_members(t,self.root)
    def test_traversal(self):
        with self.assertRaisesRegex(ValueError,'unsafe'): self.archive([('runtime/../../escape',tarfile.REGTYPE,'')])
    def test_symlink_escape(self):
        with self.assertRaisesRegex(ValueError,'escapes'): self.archive([('runtime/bin',tarfile.SYMTYPE,'../../outside')])
    def test_duplicate(self):
        with self.assertRaisesRegex(ValueError,'duplicate'): self.archive([('runtime',tarfile.DIRTYPE,''),('runtime',tarfile.DIRTYPE,'')])
    def test_hardlink(self):
        with self.assertRaisesRegex(ValueError,'unsupported'): self.archive([('runtime/link',tarfile.LNKTYPE,'runtime/bin')])
    def test_valid_archive(self): self.archive([('runtime',tarfile.DIRTYPE,''),('node_modules',tarfile.DIRTYPE,'')])
    def test_manifest_corruption(self):
        parts=self.root/'parts';parts.mkdir();(parts/'manifest.json').write_text(json.dumps(self.manifest))
        with self.assertRaisesRegex(ValueError,'integrity'): dre.restore(self.project,parts,self.root/'runtime','a'*64)
    def test_existing_destination(self):
        parts=self.root/'parts';parts.mkdir();(parts/'manifest.json').write_text(json.dumps(self.manifest));(self.project/'node_modules').mkdir()
        with patch.object(dre,'host',return_value=self.host):
            with self.assertRaisesRegex(ValueError,'destination exists'): dre.restore(self.project,parts,self.root/'runtime',dre.digest(parts/'manifest.json'))
    def test_corrupt_part(self):
        parts=self.root/'parts';parts.mkdir();(parts/'manifest.json').write_text(json.dumps(self.manifest));(parts/'part-00').write_bytes(b'x')
        with patch.object(dre,'host',return_value=self.host):
            with self.assertRaisesRegex(ValueError,'part integrity'): dre.restore(self.project,parts,self.root/'runtime',dre.digest(parts/'manifest.json'))
        self.assertFalse((self.project/'node_modules').exists())
if __name__=='__main__': unittest.main()
