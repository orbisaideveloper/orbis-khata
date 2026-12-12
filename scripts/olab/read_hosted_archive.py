"""Read an allowlisted Actions snapshot without extracting or running artifact files."""
import hashlib
import io
import json
import re
import stat
import sys
from pathlib import Path
from zipfile import ZipFile

LIMIT = 32 * 1024 * 1024
SELECTED = ("owner-index.json", "change-mapping.json", "blueprint/blueprint-index.json")


def read_archive(filename, expected):
    with Path(filename).open("rb") as handle:
        if not re.fullmatch(r"[a-f0-9]{64}", expected):
            raise ValueError("Expected artifact digest missing")
        data = handle.read(LIMIT + 1)
    if len(data) > LIMIT or hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Archive size or trusted outer digest mismatch")

    with ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        files = {}
        for entry in entries:
            name = entry.filename
            parts = name.rstrip("/").split("/")
            if not re.fullmatch(r"[A-Za-z0-9._/-]{1,240}", name) or set(parts) & {"", ".", ".."}:
                raise ValueError("Unsafe archive member")
            if entry.is_dir():
                continue
            if name in files or stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG):
                raise ValueError("Duplicate or nonregular member")
            files[name] = entry
        if len(entries) > 256 or sum(entry.file_size for entry in files.values()) > LIMIT:
            raise ValueError("Archive exceeds verification budget")

        def extract(name, limit=LIMIT):
            if name not in files or files[name].file_size > limit:
                raise ValueError("Missing or oversized member: " + name)
            return archive.read(files[name])

        raw = extract("snapshot/manifest.json")
        hashes = json.loads(raw)["outputHashes"]
        if not isinstance(hashes, dict) or {path[9:] for path in files if path.startswith("snapshot/")} != {
            *hashes, "manifest.json"
        }:
            raise ValueError("Snapshot inventory differs from manifest")
        for name, digest in hashes.items():
            if hashlib.sha256(extract("snapshot/" + name)).hexdigest() != digest:
                raise ValueError("Output SHA256 mismatch: " + name)
        return {
            "provenance": extract("provenance.txt", 4096).decode("utf-8"),
            "status": extract("push-status.txt", 4096).decode("utf-8"),
            "rawManifest": raw.decode("utf-8"),
            "files": {name: extract("snapshot/" + name, 4 * 1024 * 1024).decode("utf-8") for name in SELECTED},
        }


if __name__ == "__main__":
    print(json.dumps(read_archive(*sys.argv[1:])))
