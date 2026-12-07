"""Portable recovery tests; no external snapshot, network or production data required."""
import io
import json
import pathlib
import tarfile
import tempfile
import unittest
import zipfile

from lsre import digest, export, extract_source, git, restore


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        git(self.repo, 'init', '-q')
        (self.repo / 'source.txt').write_text('source\n')
        (self.repo / 'package-lock.json').write_text('{"lockfileVersion":3}\n')
        run = self.repo / 'run.sh'
        run.write_text('#!/bin/sh\nexit 0\n')
        run.chmod(0o755)
        git(self.repo, 'add', '--all')
        self.commit_fixture()
        self.commit = git(self.repo, 'rev-parse', 'HEAD')
        self.tree = git(self.repo, 'rev-parse', 'HEAD^{tree}')
        self.package = self.root / 'source.zip'
        export(self.repo, self.package, self.commit, self.tree)

    def commit_fixture(self):
        git(self.repo, '-c', 'user.name=Test', '-c', 'user.email=test@invalid',
            'commit', '-qm', 'fixture')

    def test_exact_restore(self):
        dest = self.root / 'restored'
        restore(self.package, dest, self.commit, self.tree)
        self.assertEqual(git(dest, 'write-tree'), self.tree)
        self.assertEqual(git(dest, 'status', '--porcelain'), '')
        self.assertEqual(digest(dest / 'package-lock.json'), digest(self.repo / 'package-lock.json'))
        self.assertTrue((dest / 'run.sh').stat().st_mode & 0o100)
        self.assertNotEqual(git(dest, 'rev-parse', 'HEAD'), self.commit)

    def test_wrong_commit(self):
        with self.assertRaises(ValueError):
            restore(self.package, self.root / 'bad', '0' * 40, self.tree)
        self.assertFalse((self.root / 'bad').exists())

    def test_wrong_tree(self):
        with self.assertRaises(ValueError):
            restore(self.package, self.root / 'bad', self.commit, '0' * 40)
        self.assertFalse((self.root / 'bad').exists())

    def test_existing_destination(self):
        with self.assertRaises(ValueError):
            restore(self.package, self.repo, self.commit, self.tree)
        self.assertEqual((self.repo / 'source.txt').read_text(), 'source\n')

    def test_modified_source_bytes(self):
        with zipfile.ZipFile(self.package) as archive:
            manifest = archive.read('manifest.json')
            source = archive.read('source.tar.gz')
        bad = self.root / 'bad.zip'
        with zipfile.ZipFile(bad, 'w') as archive:
            archive.writestr('manifest.json', manifest)
            archive.writestr('source.tar.gz', source[:-1] + bytes([source[-1] ^ 1]))
        with self.assertRaises(ValueError):
            restore(bad, self.root / 'bad', self.commit, self.tree)
        self.assertFalse((self.root / 'bad').exists())

    def test_lockfile_manifest_mismatch(self):
        with zipfile.ZipFile(self.package) as archive:
            manifest = json.loads(archive.read('manifest.json'))
            source = archive.read('source.tar.gz')
        manifest['lock_sha256'] = '0' * 64
        bad = self.root / 'bad.zip'
        with zipfile.ZipFile(bad, 'w') as archive:
            archive.writestr('manifest.json', json.dumps(manifest))
            archive.writestr('source.tar.gz', source)
        with self.assertRaises(ValueError):
            restore(bad, self.root / 'bad', self.commit, self.tree)
        self.assertFalse((self.root / 'bad').exists())

    def test_path_traversal(self):
        bad = self.root / 'bad.tar'
        with tarfile.open(bad, 'w') as archive:
            item = tarfile.TarInfo('../escape')
            item.size = 1
            archive.addfile(item, io.BytesIO(b'x'))
        dest = self.root / 'unsafe'
        dest.mkdir()
        with self.assertRaises(ValueError):
            extract_source(bad, dest)
        self.assertFalse((self.root / 'escape').exists())

    def test_symlink(self):
        bad = self.root / 'bad.tar'
        with tarfile.open(bad, 'w') as archive:
            item = tarfile.TarInfo('link')
            item.type = tarfile.SYMTYPE
            item.linkname = '/etc/passwd'
            archive.addfile(item)
        dest = self.root / 'unsafe'
        dest.mkdir()
        with self.assertRaises(ValueError):
            extract_source(bad, dest)

    def test_dirty_checkout(self):
        (self.repo / 'source.txt').write_text('dirty\n')
        with self.assertRaises(ValueError):
            export(self.repo, self.root / 'dirty.zip', self.commit, self.tree)
        self.assertFalse((self.root / 'dirty.zip').exists())

    def test_sensitive_tracked_path(self):
        (self.repo / '.env').write_text('fixture only\n')
        git(self.repo, 'add', '.env')
        self.commit_fixture()
        with self.assertRaises(ValueError):
            export(self.repo, self.root / 'sensitive.zip', git(self.repo, 'rev-parse', 'HEAD'),
                   git(self.repo, 'rev-parse', 'HEAD^{tree}'))
        self.assertFalse((self.root / 'sensitive.zip').exists())


if __name__ == '__main__':
    unittest.main()
