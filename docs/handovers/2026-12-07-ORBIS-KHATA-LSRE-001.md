# LSRE-001 — latest source recovery tooling

Date: 2026-12-07 IST. Owner authorized the scoped main tooling push.
Remote base: `b4752404ef30934f16113621ac8467761fdc94d7`, tree `0b3c9604e154a474609825a179d1a86a989eed8a`.

This source-only workflow exports the exact triggering main commit on push (or manual dispatch on main), runs portable recovery safety tests, independently restores and verifies the entire Git tree, and publishes `lsre-source-<SHA>-<attempt>`. Contents permission is read-only, checkout credentials are not persisted, concurrent superseded exports are cancelled, retention is 30 days subject to GitHub policy, and job timeout is eight minutes. No dependency installation, app changes, database or production access, release, deployment or Sync v2 changes.

## Recovery procedure

Read the [canonical Drive runbook](https://docs.google.com/document/d/1AocYUX0puy_d38KqyBJSyor1wERAAlJRWUnOinBZmmo/edit) and current Setup 01 SOP. Independently read remote main SHA and tree. Download the artifact for exactly that SHA from a successful run, verify its artifact digest and the included `SHA256SUMS.txt`, and use a trusted copy of the recovery script:

```sh
python3 scripts/lsre.py restore /path/to/source.zip /path/to/new-workspace --commit EXACT_REMOTE_SHA --tree EXACT_REMOTE_TREE_SHA
```

The destination must not already exist. The restored local commit is synthetic; its tree is exact, but it does not contain original Git ancestry. Use the verified remote parent and guarded non-force ref update for approved pushes, never push synthetic history. Dependencies remain separate and must match the lockfile, runtime and platform. Durable Drive archival still requires a connector copy or other separately authorized archival implementation. Never use expired or stale artifacts as latest source. Preserve prior snapshots and existing work. A failed source export or mismatch blocks recovery, not product release certification.

## Local evidence and limits

- Independently restored the durable prior source ZIP and matched the full remote base tree.
- Ten portable tests pass: exact file modes, lockfile and synthetic baseline, wrong commit/tree, existing destination, tampered archive, lockfile mismatch, traversal, symlink, dirty checkout, sensitive tracked path. YAML parsed; Bash syntax and main-only read-only triggers checked.
- The new workflow itself reruns the portable test suite without writing bytecode to the checkout before source export.
- No changes to `src`, SQL, Edge, native app, package manifests or existing CI gates. Sync v2 impact NONE: development tooling only.
- Hosted workflow execution and new artifact retrieval require independent post-push verification. Current live web/Android release remains unchanged. Revert the scoped tooling commit only with separate approval if needed.
