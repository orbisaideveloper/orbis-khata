#!/usr/bin/env python3
"""Preinstall the existing Candidate emulator image without retrying app tests."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

INSTALL_TIMEOUT = 180


def image_ready(sdk: Path, package: str) -> bool:
    folder = sdk.joinpath(*package.split(";"))
    try:
        manifest = ET.parse(folder / "package.xml")
        exact = any(node.get("path") == package for node in manifest.iter("localPackage"))
        disk = folder / "system.img"
        return exact and disk.is_file() and disk.stat().st_size > 0
    except (OSError, ET.ParseError):
        return False


def prepare(sdk: Path, package: str) -> int:
    if image_ready(sdk, package):
        print(f"Verified existing Android SDK system image: {package}", flush=True)
        return 0

    manager = sdk / "cmdline-tools" / "latest" / "bin" / "sdkmanager"
    if not manager.is_file():
        tool = shutil.which("sdkmanager")
        if tool is None:
            print("Android sdkmanager unavailable", file=sys.stderr)
            return 1
        manager = Path(tool)
    base = [str(manager), f"--sdk_root={sdk}"]
    try:
        licenses = subprocess.run([*base, "--licenses"], input="y\n" * 64, text=True, timeout=60, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        print(f"Could not initialize Android SDK licenses: {error}", file=sys.stderr)
        return 1
    if licenses.returncode != 0:
        return 1

    for attempt in (1, 2):
        print(f"Android SDK system image installation {attempt}/2: {package}", flush=True)
        try:
            command = [*base, "--install", package, "--channel=0"]
            install = subprocess.run(command, timeout=INSTALL_TIMEOUT, check=False)
            if install.returncode == 0 and image_ready(sdk, package):
                print(f"Verified Android SDK system image: {package}", flush=True)
                return 0
            print(f"SDK install exit {install.returncode}; requested image was not verified", file=sys.stderr)
        except subprocess.TimeoutExpired:
            print("Android SDK system image installation timed out", file=sys.stderr)
        except OSError as error:
            print(f"Could not start sdkmanager: {error}", file=sys.stderr)
            return 1
        if attempt == 1:
            time.sleep(5)

    print(f"Android SDK image unavailable after 2 attempts: {package}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    if len(sys.argv) != 4 or not os.environ.get("ANDROID_HOME"):
        sys.exit("Usage: ANDROID_HOME=<sdk> khata-android-sdk.py <api> <target> <arch>")
    api, target, arch = sys.argv[1:]
    if not api.isascii() or not api.isdigit() or target != "google_apis" or arch != "x86_64":
        sys.exit("Invalid Android Candidate system-image selection")
    sys.exit(prepare(Path(os.environ["ANDROID_HOME"]).resolve(), f"system-images;android-{api};{target};{arch}"))
