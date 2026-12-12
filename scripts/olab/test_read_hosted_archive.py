import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from read_hosted_archive import SELECTED, read_archive


class ArchiveTest(unittest.TestCase):
    def check_zip(self, *, extra=None, tamper=False, wrong_digest=False):
        output = io.BytesIO()
        hashes = {name: hashlib.sha256(b"{}").hexdigest() for name in SELECTED}
        with ZipFile(output, "w") as archive:
            archive.writestr("push-status.txt", "success")
            archive.writestr("provenance.txt", "receipt")
            archive.writestr("snapshot/manifest.json", json.dumps({"outputHashes": hashes}))
            for name in SELECTED:
                archive.writestr("snapshot/" + name, b"[]"
                                 if tamper and name == SELECTED[0] else b"{}")
            if extra:
                archive.writestr(extra, b"{}")
        data = output.getvalue()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "archive.zip")
            path.write_bytes(data)
            return read_archive(path, "0" * 64 if wrong_digest else hashlib.sha256(data).hexdigest())

    def test_allowlisted_snapshot(self):
        self.assertEqual(set(self.check_zip()["files"]), set(SELECTED))

    def test_bad_outer_digest(self):
        with self.assertRaisesRegex(ValueError, "outer digest"):
            self.check_zip(wrong_digest=True)

    def test_bad_member_digest(self):
        with self.assertRaisesRegex(ValueError, "Output SHA256"):
            self.check_zip(tamper=True)

    def test_unknown_member_and_unsafe_path(self):
        for member in ("snapshot/undeclared", "../unexpected"):
            with self.subTest(member=member), self.assertRaises(ValueError):
                self.check_zip(extra=member)


if __name__ == "__main__":
    unittest.main()
