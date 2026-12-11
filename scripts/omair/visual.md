# VDCG report-only pilot

Run only after npm ci and the same Chromium installation used by Full Web E2E:

    node --test scripts/omair/visual.test.mjs
    ORBIS_APPROVED_VISUAL_DIR=/path/to/verified/orbis-design-v1 node scripts/omair/visual.mjs web-e2e-reports/vdcg

For initial CI baseline, omit the optional directory. No Drive credential, secret, remote rendering, product-derived golden, or new workflow is required. CI collects geometry and interaction evidence where Chromium runs. It explicitly records pixel comparison BLOCKED when the private approved HTML isn't provisioned. Never enable screenshot update options or treat a candidate screenshot as the expected image.

Local reference provenance: Drive design V1 package 1D5N-YWfCF5v-9-U9K7X874WmOqw-dQH-, SHA256 653c81b556a14f8fac50a9b9c6e556eb5b5871aaab14442cb0ca7a85c1ee41ea. Verify package and extracted SHA256SUMS first. The path and digest of the selected owner reference are independently pinned in visual-pins.mjs. The package describes the supplied PNGs as reconstructed prototype captures and does not claim pixel-exact approval. Their inventory and hashes are evidence, not mutable goldens. The fallback reference is never regenerated from current product code. When the verified reference is present, the English Business overview and first expanded-row comparison renders the locked HTML in the same bounded Chromium context, time, locale, dimensions, DPR, fixture row state and top-of-view scroll without focus highlights. Results are diagnostic; visible differences may arise from deliberate implementation or from prototype limitations until individually reviewed.

Fixture identity `daily-business-v1-2026-12-08-writable-actions-r2`: the isolated writable Business detail fixture now shows its Edit and Delete controls, matching the approved preview state. Both callbacks are inert; this is not a write-path test. Missing either control blocks the detail comparison. The earlier fixture report remains historical and its detail pixel counts are not directly comparable. No reference or acceptance threshold changed.

Current matrix: Daily Ledger Home, drawer, Business overview and first expanded row; 390x844 mobile, 1024x768 tablet viewport, 1366x900 desktop; en-IN, bn-IN and hi-IN. Compares immutable white-shell/no-outer-decoration/alignment and control counts from the approved Registry. Records heading/font, colors, positioning, overlap, spacing, focus/drawer and nav behavior. Writes actual.png, expected.png and difference.png for comparable English Business states, and reasoned BLOCKED entries otherwise (prototype Home values are illustrative; source has no Bengali/Hindi render). Native IME/accessibility and unrecovered owner designs remain pending and are not claimed complete.

Disposition: GEOMETRY OBSERVED is a measurement, not visual acceptance; FINDINGS is a failed observation; DIAGNOSTIC MATCH / DIFFERENCE is the exact comparison of matched screenshots when available, not a certifying threshold. BLOCKED records a failed prerequisite. Existing mandatory acceptance tests and CI gates remain authoritative and unchanged; this report-only code never converts their failures to success.

Promotion prerequisites: obtain a separately approved, access-controlled, checksum-verified reference distribution; declare exact approved screen and fixture per locale/profile including baseline tolerances and native scope; match deployed font versions, renderer, OS and DPR; get owner sign-off for intentional mismatches and unresolved references; show repeated stable measurements; review and separately authorize strict CI enforcement. Never rewrite the locked baseline automatically.

## OMAIR-005B protected, opt-in comparison (not enabled)

The six English Business overview/detail comparisons can use only the original
26,188-byte standalone HTML from the locked owner archive. The controlled
SHA-256 is `9e2bebf322a46ac7e425fc9b59859db83a9f8b9406d5a1e2926ed16cbbebd897`.
The remaining 21 combinations are enumerated in
[visual-reference-gaps.json](visual-reference-gaps.json); no candidate rendering
is an owner-approved reference.

After separate owner approval, verify a dedicated environment named
`vdcg-owner-reviewed` supports only the `main` branch, independent required
review, and prevention of self-approval and administrative bypass wherever
supported. Verify that only authorized actors may change the workflow. If this
is unavailable, leave the job disabled and use the private Dot-only renderer.
The platform settings are never inferred from a repository variable.

From a trusted local copy, verify the archive and exact HTML size/hash, then
pipe the base64 encoding of that single HTML file into the environment secret
`ORBIS_VDCG_APPROVED_HTML_B64`, without printing it. Never use a repository or
organization secret, submit a secret in a form field, or archive it. Only after
redacted settings readback, enable the repository Actions variable
`ORBIS_VDCG_PRIVATE_ENABLED=true`. In the existing Full Web E2E workflow,
select `main`, set private visual opt-in, and enter the exact reviewed SHA.
The independent reviewer must compare the job's resolved SHA before approval.
Public evidence is only numeric diagnostics and fixed labels, never private HTML
or recoverable imagery, paths or raw renderer logs. Other jobs remain independent.

To roll back, disable the repository variable, have the owner handle any in-flight
jobs, remove the environment secret, and preserve branch/reviewer protections.
Remove only the optional diagnostic job if code rollback is needed.
