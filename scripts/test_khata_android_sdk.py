#!/usr/bin/env python3
import contextlib
import io
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

helper = runpy.run_path(str(Path(__file__).with_name("khata-android-sdk.py")))
prepare = helper["prepare"]
package = "system-images;android-35;google_apis;x86_64"


class CandidateImageTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.sdk = Path(temporary.name)
        self.image = self.sdk.joinpath(*package.split(";"))
        self.manager = self.sdk / "cmdline-tools/latest/bin/sdkmanager"
        self.manager.parent.mkdir(parents=True)
        self.manager.touch()

    def seed(self, identity=package, contents=b"image"):
        self.image.mkdir(parents=True, exist_ok=True)
        (self.image / "package.xml").write_text(
            f'<repo><localPackage path="{identity}"/></repo>', encoding="utf-8")
        (self.image / "system.img").write_bytes(contents)

    def provision(self, effect):
        output = io.StringIO()
        with patch("subprocess.run", side_effect=effect) as run, patch("time.sleep") as pause:
            with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
                status = prepare(self.sdk, package)
        return status, run, pause, output.getvalue()

    def test_zero_exit_corrupt_archive_retries_and_verifies_exact_image(self):
        def launch(args, **_kwargs):
            if "--install" in args and run_count():
                self.seed()
            return subprocess.CompletedProcess(args, 0)

        installs = iter((False, True))
        def run_count():
            return next(installs)

        status, run, pause, output = self.provision(launch)
        self.assertEqual(status, 0)
        # Licenses once, exact same stable installation command twice.
        expected = [str(self.manager), f"--sdk_root={self.sdk}", "--install", package, "--channel=0"]
        self.assertEqual([call.args[0] for call in run.call_args_list[1:]], [expected, expected])
        pause.assert_called_once_with(5)
        self.assertIn("installation 2/2", output)
        self.assertIn("Verified Android SDK system image", output)

    def test_double_failure_is_not_relabelled_as_an_emulator_startup(self):
        def launch(args, **_kwargs):
            if "--install" in args:
                self.seed(identity="system-images;android-34;google_apis;x86_64")
            return subprocess.CompletedProcess(args, 0)

        status, run, pause, output = self.provision(launch)
        self.assertEqual(status, 1)
        self.assertEqual(run.call_count, 3)
        pause.assert_called_once()
        self.assertIn("unavailable after 2 attempts", output)

    def test_healthy_image_does_not_download(self):
        self.seed()
        status, run, pause, _output = self.provision(AssertionError("unexpected subprocess"))
        self.assertEqual(status, 0)
        run.assert_not_called()
        pause.assert_not_called()

    def test_timeout_and_zero_byte_file_fail_closed(self):
        def launch(args, **_kwargs):
            if "--install" in args and not self.image.exists():
                self.seed(contents=b"")
                raise subprocess.TimeoutExpired(args, 180)
            return subprocess.CompletedProcess(args, 0)

        status, run, pause, output = self.provision(launch)
        self.assertEqual(status, 1)
        self.assertEqual(run.call_count, 3)
        pause.assert_called_once()
        self.assertIn("timed out", output)

    def test_unaccepted_licenses_prevent_install(self):
        status, run, pause, _output = self.provision(lambda args, **kw: subprocess.CompletedProcess(args, 1))
        self.assertEqual(status, 1)
        run.assert_called_once()
        pause.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
