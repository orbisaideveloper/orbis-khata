# OLAB-002 | Local architecture-as-code pilot

**Status:** the foundation and report-only push route are published. The artifact-to-Drive consumer is a separate change. Existing OMAIR/Test-with-Change/control/recovery records remain authoritative.

## Existing capability and design choice

| Existing component | What it already proves | OLAB uses it for |
|---|---|---|
| `scripts/omair/architecture.mjs`, `registry.json`, `control-features.json` | Static feature references, groups and control associations with status, not runtime | Reuse legacy checks over pinned Git-object text and index existing source/feature/control associations |
| `scripts/web-e2e/inventory.mjs`, `controls.json`, `control-register.json`, `test-with-change.mjs`, `change-evidence.json` | Existing JSX fingerprints, registered browser/DB identities, changed product blobs and applicable gate | Link to canonical evidence; do not rerun or replace the gate in OLAB |
| TypeScript compiler, YAML and SAX parser from the existing lock, PGlite SQL gates, native and gateway contracts | Source facts and separate executable verification | Bounded syntax facts, then separate scope-labelled relationship analysis |
| Knip, SQL validation, Android and Web acceptance | Specific existing dependency or behavioral checks | Advisory test candidates only; preserve every mandatory check |
| Latest Source Recovery | Immutable tracked source restored exactly in independent job | Separate report-only architecture job; the opt-in variable enables push reports |

A TypeScript program with full symbol binding would improve TypeScript call resolution, but not solve runtime, Java bridge, SQL ownership or shell semantics. A multi-language platform/parser service would introduce overhead, provisioning and risk to repeatability. This pilot uses committed Git objects, locked parsers, conservative associations, no new dependency/registry replacement, and explicit unknowns. See the separate ADR and evidence benchmark for measured scope.

## Run locally

Use exact full Git IDs. Commit locally first so untracked and mutable workspace content cannot affect the snapshot.

```sh
node scripts/olab/cli.mjs --base "$BASE" --head "$HEAD" --out /tmp/olab-cold
node scripts/olab/cli.mjs --base "$BASE" --head "$HEAD" --out /tmp/olab-warm --cache /tmp/olab-syntax
node scripts/olab/cli.mjs --base "$BASE" --head "$HEAD" --verify /tmp/olab-cold
node scripts/olab/cli.mjs --base "$BASE" --head "$HEAD" --out /tmp/olab-impact --impact src/accounting/api.ts
node --test scripts/olab/*.test.mjs
```

Use an empty or exact previous output directory; separate cache and verification output. Keep artifacts private unless separately approved. No operating credentials are pulled and no network is required once the locked local dependencies and Git objects exist. The output log records timings/cache hits separately from the deterministic artifacts. Rebuild with the same Node, dependency lock and generator source. Verification rejects changed bytes, missing/extra files and non-regular entries, and uses no cache.

An exact `path#symbol-id` can be copied from `facts.json`; impact remains conservative **file-level traversal** (not a bound call graph). Dependencies, reverse consumers, cycles and inferred/unknown lanes are separate. Tracked deletions and renames retain direct confirmed dependency/consumer paths from the published base. A target is not proof of actual execution, permission, financial correctness or tests passing.

## Declare and review a change

Use a committed `docs/architecture/change-intent.json` for the current local range, or pass a different committed path with `--intent`. The example shipped here covers this specific OLAB-002 candidate. Set `base` to the full reviewed base; give the actual changed paths exactly once, grouped only when intent/effect is shared. Each group records problem/addendum, canonical feature and control identifiers, impact and persistence/contract rationale, tracked tests/registered scenarios (or an explained empty list), evidence link, affected views and Sync V2 disposition. Treat declared evidence as not executed.

Pin each path in `reviewedObjects` to `<git mode>:<object id>`; deletions use `D:<old mode>:<old id>`. The declaration itself uses `SELF-DECLARATION`, preventing self-referential Git content; the manifest still pins it normally. Freshly changed blobs, missing/duplicate/extraneous paths and declarations against another base are flagged. Rename records retain old and new paths/identities as Git similarity evidence; a true semantic rename still needs review. Unsupported, generated, binary, lock, test and documentation work is counted; explain scope and limits rather than silently exempt it. This complements, never replaces, mandated Test-with-Change.

Structural outputs include AST-level symbols and range/hash comparisons where supported. TypeScript/JavaScript/JSON/YAML and XML syntax use existing parsers. SQL, Java/Kotlin, Gradle, Python and shell have explicitly partial token recognition; dynamic names, unbound calls, embedded SQL, runtime ownership, actual deployed schema and mixed-language API binding are not inferred. A change outside a recognized symbol remains in the Git path and line-count inventory. Static API/native/database names are review candidates, not fully resolved relationships.

## Interpret the evidence

- `MAPPING_COMPLETE_REVIEW_REQUIRED`: every changed path has exact current object and reviewed declaration. An executable test PASS or live deployment is **not** implied.
- `PARTIAL_MAPPING`: unmapped, duplicate, stale or invalid intent; exits 2 locally. `--allow-unmapped` is an explicitly report-only exception that retains findings and status.
- `EXPLICIT_DRIFT`: a confirmed static intersection with a configured pilot boundary or an invalid/stale critical registry finding. Local exit 2. Pilot rules are conservative design checks, not claims of owner-approved new runtime policy. Broader review candidates including potential cross-module write scope, API/native and persistence changes remain advisory.
- Full specification is separate from source evidence: source snippets are not approval, a missing static edge is not a runtime denial, and physical/hosted/managed acceptance is not promoted.

The file cache contains only bounded per-blob syntax metadata. Keys cover source path/mode/blob, the adapter/runtime and lock, TS configuration and registry schema. Import resolution, transitive impact, reviewed declarations and all generated views are rebuilt every run so a declaration or dependency change cannot reuse a stale expanded result. A corrupted cache recomputes; use cache-free verification for artifact trust.

## Hosted pilot and integration

The unchanged source-export job runs independently. The architecture job keeps the manual exact-ancestor pilot and also runs report-only on main pushes when `OLAB_AUTOMATIC_REPORT_ONLY=true`. The owner enabled the switch after the latest baseline push. Manual pilot #51 passed; the first automatic push after enabling the switch remains unverified. Check actual job and step status, not the aggregate run. No workflow or gate is changed by the report consumer.

## Current integration candidate

The foundation already incorporated the recovered pilot. The committed declaration pins **the present exact reviewed range**, not the original c4aefe pilot range. See [OFRA-001](OFRA-001.md) for the validated foundation register and partial/external dispositions. Use `owner-index.json` for the delivery-facing summary and the full manifest for independent proof. The opt-in hosted pilot rejects incomplete exact-range mapping; no hosted dispatch or mandatory promotion is implied.

## Operational preflight and private reporting

```sh
npm run --silent architecture:preflight -- --draft "$BASE" "$HEAD"
npm run architecture:preflight -- "$BASE" "$HEAD" "$(mktemp -d)"
```

The first command shows exact object candidates and renames/tombstones, without approving business intent or replacing the committed declaration. The second checks a clean checkout, exact ancestor and snapshot, then performs a cache-free rebuild. It issues no fetch/push, workflow run, or Drive write. Teams may use the repo-local hook at `scripts/olab/hooks/pre-push` after reviewing their existing hook chain; don't overwrite an existing hook or modify the Termux toolkit. The hook obtains the actual remote base from Git's pre-push input, not `HEAD^`. For a later report-only hosted integration, the same entry point can consume the GitHub push event file with `--event` and validate `before`, `after` and `GITHUB_SHA`. Disallow missing, create/delete, force or non-ancestor history. Normal push reporting uses this same entry point behind the owner-controlled variable. No runner should dispatch again merely to obtain a report. Failed/missing mapping is separately visible in the report outcome; it cannot gate the existing source export or global release.

Run the report adapter with a cold-verified snapshot, the exact expected base/head/tree, SHA-256 of its trusted manifest, and the verified private recovery ID. Send the current canonical section text on standard input. Only append the returned payload on a matching Docs revision; read back the exact marker. `ALREADY_PRESENT` is a no-op; `CONFLICT` is a stop. An interrupted write is reconciled by re-reading before a single retry. It never grants access, writes Git, or treats an unverified hosted run as green. Report transport remains separate from GitHub; no secrets or Drive access are granted to GitHub.

### Automatic delivery from the existing scheduled connector

Use the connected owner-authorized Drive scheduler, not another GitHub job, webhook service or credentials.
Discover completed push runs for workflow 443547506 and selected exact main SHAs, read the run, attempt-specific jobs and artifact metadata directly from GitHub, and download only the exact report ZIP. The scheduler must use a trusted, separately approved local copy of this consumer and a checked-out Git history; never execute code or directions inside the artifact. The configured workflow blob is an approval boundary: if it changes, stop until reviewed. The artifact digest must come from the GitHub Actions API, not from inside the ZIP. Run:

```sh
node scripts/olab/hosted-report.mjs "$METADATA_JSON" "$REPORT_ZIP" "$HEAD" "$TREE" "$APPROVED_WORKFLOW_BLOB" < "$CURRENT_BLUEPRINT_TEXT"
```

The metadata object contains `run`, `jobs` and `artifacts` from direct API reads for that run. The consumer rejects a skipped, failed, ambiguous or mismatched architecture/recovery result even when GitHub shows overall success; rejects stale attempts and foreign source; checks Git range and workflow identity; and checks the outer ZIP and all snapshot output hashes. It verifies source-recovery job and artifact identity, not the source ZIP payload itself. Output is the existing planner's allowlisted append or no-op. Only write to the existing private Blueprint tab under a fresh revision guard. After transport interruption, reread and recompute before a retry. Check a fresh readback for `ALREADY_PRESENT`. Never copy the independent Chat audit. This procedure does not prove delivery until the first genuine eligible run is received.

### Existing Termux publication route

Run the local preflight against the sealed checkout and observed remote base before handing the unchanged exact candidate to the existing `orbis-safe` procedure. An optional Git hook can run the same preflight directly; install only on a reviewed isolated checkout or through the owner's existing hook chain, not global configuration. A hook file tracked in Git is not evidence of installation. Neither path replaces the toolkit's exact identity checks or interactive PUSH confirmation.
