# Development Workflow — ORBIS WORK Setup 01 (Cloud)
**Status: ACTIVE** · Updated 2026-11-19 IST · Applies to cloud/local GitHub development only.

> [Documentation Index](INDEX.md) · [Mandatory Repo Safety](../AGENTS.md) · [ORBIS WORK Setup 01 SOP (complete authoritative procedure)](https://docs.google.com/document/d/1cthC7dM6Ieg7GD1Kx4UpmKJe1_-nKLnRVT4ZdBTJygw/edit) · [Report Template](WORK_REPORT_TEMPLATE.md)

## 1. Select the correct execution setup

**Setup 01 — Cloud Development:** Chat Mode or Work Mode with actual cloud-local repo/runtime tools. **Setup 02 — Termux Development:** owner's phone, separate scripts/guarded commands. **Setup 03 — Android Real Automation:** separate test tablet and installed Android app. Do not mix paths, commands, credentials, authority or evidence among setups. Changing Chat/Work mode alone changes neither the setup nor permissions.

## 2. One coherent task, root cause first

1. Read active SOP, current `docs/INDEX.md`, `AGENTS.md`, relevant decisions/current status/Drive handover; verify branch, exact HEAD, origin and existing local changes.
2. Prepare the complete relevant repository in the cloud-local workspace if supported; do not bypass a missing local runtime with speculative GitHub web edits. Preserve user files.
3. Before edits, assess affected files, API/Edge/SQL/native/auth/accounting/sync contracts, likely benefits, conflicts/regressions, rollback and expected GitHub Action path triggers.
4. Reproduce and diagnose the root cause where feasible; distinguish **VERIFIED** from **HYPOTHESIS**. Make one scoped solution locally and review its actual diff.
5. Run changed-area and risk-required critical tests: accounting invariants, tenant/RLS, migrations on disposable DB, Edge API contracts, affected Playwright/API E2E, sync/backup/native behavior as relevant.
6. **Never run full repository coverage or the full `khata verify` certification in Setup 01.** Full coverage/general CI/Sonar is GitHub Actions' job. Do not weaken, skip or misrepresent CI gates to get a pass.
7. If a high-risk test is impossible locally, report **BLOCKED / NOT TESTED**, exact risk and best next action; don't claim green or repeat the same unproductive attempt.

### Local CSS preflight (before an approved push)

Use Node.js 24 as in Khata Quality. When changing CSS, run Stylelint's
`no-duplicate-selectors` check (the rule behind Sonar `css:S4666`) against
**every changed source stylesheet**, then run the mapped browser tests. Example:

```sh
npm exec --yes --package=stylelint@18.2.0 -- stylelint \
  --config scripts/quality/stylelint-local.json src/highlight-tour.css
```

Pass additional changed CSS paths in the same command; do not use auto-fix or
suppress findings. This tool installs into npm's cache, not the app's
dependency tree (set `npm_config_cache` to a writable cache on a restricted
computer). The local rule and browser evidence do not replace hosted Sonar,
the strict overall metrics, the Full Web suite or real Android verification.

### Local JSX property preflight (before an approved push)

When adding or changing JSX DOM attributes, run the React rule that backs Sonar
`S6747` on the affected JSX/TSX files. Install the checker in a separate,
reusable temporary directory, not in the app:

```sh
qa="${TMPDIR:-/tmp}/orbis-jsx-preflight"
npm install --prefix "$qa" --cache "$qa/cache" --ignore-scripts --no-audit --no-fund \
  eslint@9.39.5 eslint-plugin-react@7.37.5 @typescript-eslint/parser@8.74.0
cat > "$qa/eslint.config.mjs" <<'EOF'
import react from 'eslint-plugin-react'
import parser from '@typescript-eslint/parser'

export default [{
  files: ['**/*.{jsx,tsx}'],
  languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
  settings: { react: { version: '19.0' } },
  plugins: { react },
  rules: { 'react/no-unknown-property': 'error' },
}]
EOF
"$qa/node_modules/.bin/eslint" --no-config-lookup --config "$qa/eslint.config.mjs" \
  --max-warnings 0 src/module-shell/ModuleShell.tsx
```

This is a targeted advisory check, not a substitute for Strict Sonar or the
browser regression tests. If React supports a newer DOM feature but the
analyzer rejects its JSX spelling, preserve its native behavior and verify
the change in the browser; do not add rule suppressions.

### Full Web E2E inventory preflight

Before proposing a push that changes TSX or its control mappings, run the
same pre-browser validation step as the Full Web E2E workflow on the exact
candidate:

```sh
node --test scripts/web-e2e/*.test.mjs && node scripts/web-e2e/check-register.mjs && node scripts/web-e2e/inventory.mjs
```

If a callback rename or other signature change moves a control fingerprint,
review the old and new JSX and retain only the scenario mappings that still
exercise the control. After reviewing the dispositions, regenerate
`controls.json` with `node scripts/web-e2e/inventory.mjs --record`, inspect the
diff, then run the preflight again **without** `--record`. Run
Test-with-Change and the mapped browser journeys as separate checks:
a passing Playwright run alone does not validate the inventory.

### Local parity for Strict Sonar and Android candidate repairs

Before pushing a CI repair, use the failed job's actual step and dependency
versions. Browser smoke cannot substitute for Sonar, and building a test APK
does not run Android instrumentation.

- For React hook and routing repairs, reuse the separate local ESLint setup
  above, pinning `eslint-plugin-sonarjs@4.2.3` as well. Enable
  `react/hook-use-state`, `sonarjs/no-selector-parameter` (with TypeScript
  project services), and `sonarjs/cognitive-complexity` on the actual affected
  files. Treat these as the local counterparts to S6754, S2301 and S3776, not
  certification of the full hosted profile. In the temporary ESLint config,
  register the `sonarjs` plugin, use `projectService: true` under
  `parserOptions`, and set the three rules to `error` (complexity limit 15).
  Run mapped unit checks and the Central Playwright suite with Node 24 and the
  Playwright-pinned Chromium. If its default CDN is blocked, use the official
  Chrome for Testing headless shell for the exact version that Playwright
  reports, then point `KHATA_CHROMIUM_EXECUTABLE` at that binary.
- On CI repairs, run the failing rule's local counterpart **and** the
  cumulative local checks on every production TypeScript file touched by
  the repair and its directly affected callers. In the separate pinned ESLint
  setup above, pin `@typescript-eslint/eslint-plugin@8.74.0` with the matching
  parser; import it as `tseslint` and register it under `'@typescript-eslint'`.
  With `projectService: true` and `tsconfigRootDir: process.cwd()` from the
  repository root, use these rules:

  ```js
  {
    'sonarjs/cognitive-complexity': ['error', 15], // S3776
    'sonarjs/no-nested-conditional': 'error', // S3358
    '@typescript-eslint/require-await': 'error', // S7503
  }
  ```

  Keep the failing baseline and passing candidate outputs as evidence. A
  synchronous browser helper should stay synchronous; retain Promises at
  actual async boundaries and test errors there. Do not insert a dummy
  `await`, suppress rules, or treat this subset as hosted Sonar PASS.
- If shared document, export, print, or Daily Ledger code changes its import
  graph, run `npm run build:daily-ledger-preview` from the exact candidate and
  the mapped `playwright.ledger.config.ts` tests. A production Vite build or
  Central Playwright does not exercise the preview allowlist. Keep preview
  browser-only: the built worker check rejects the production document-open
  bridge. Record preview and production as separate dispositions.
- For Android navigation, use JDK 21, the wrapper's pinned Gradle, SDK 36 to
  compile, and an API 35 Google APIs x86_64 emulator to run the same packaged
  instrumentation. With an emulator ready, use
  `python3 scripts/khata.py test android-device` from the canonical clean
  checkout or run `:app:connectedDebugAndroidTest` on the built fixture.
  Record the exact device/API, APK and assertion results separately from
  JVM checks and APK compilation. Missing emulator acceleration, boot,
  install or execution must be reported as unavailable, never as PASS.
- Do not add credentials to the local smoke run. Authenticated reviewer tests
  remain separate. Setup 01 still leaves full repository coverage and the
  authoritative Strict Sonar metrics to GitHub Actions.

## 3. Approval, GitHub and external environments

Present pre-push report with scope, exact diff/files, baseline SHA, risks, migration/Edge impact, local tests and limitations. **Only after explicit owner permission**, push exactly reviewed changes from local source. Never force-push to solve a mismatch. Docs-only temporary direct GitHub write exceptions must be separately explicitly authorized and must not become the default setup.

After authorized push: verify actual resulting commit SHA/remote state; immediately save Google Drive handover; **STOP**. Do not wait/poll for GitHub Actions, Sonar or Android runs, do not start a corrective push; owner will report results and choose follow-up.

Git push approval does **not** authorize Render/Edge deployment, database migration/production write, merge, release, Play publishing or tablet user automation. Each needs distinct authorization.

## 4. Verification and migration/Edge gates

| Change | Cloud-local pre-push checks | After push |
| --- | --- | --- |
| UI/navigation | Changed component tests, focused browser smoke | GitHub full quality/coverage |
| Accounting/payments/stock/lottery | Exact amount, balance, correction, idempotency, tenant and critical regression | Full SQL/coverage/Sonar |
| SQL migrations | Disposable PostgreSQL migration order/dependencies, constraints/RLS, data compatibility, safe rollback plan | Full SQL/concurrency CI; separately approved deployment |
| Supabase Edge | Local runtime/static validation, auth/tenant/response/errors, SQL contract and retry behavior | Full CI; separately approved Edge deployment |
| Sync, backup, encryption | Conflict/retry/duplicate-free, integrity/restore tests as relevant | Full quality + triggered Android CI |
| Android source/build | Targeted build/native checks where actual runtime supports it | Android candidate; separate Setup 03 acceptance only when directed |
| Workflow config | Local YAML/bash/toolchain/preflight and trigger impact | Appropriate GitHub Actions |

Never pass actual production DB credentials to disposable tests; mocked browser E2E is not genuine installed-device acceptance. Record Git commit, migration version, deployed Edge version and APK/Play version separately.

## 5. Documentation update contract

Keep stable, code-versioned instructions in GitHub, and detailed dated task/verification evidence in Google Drive. When relevant, update **with the same scoped local code change**:
- `docs/INDEX.md` for navigation; `README.md` for overview.
- `AGENTS.md` and this workflow for developer-policy changes.
- `docs/DECISIONS.md` for durable/superseding decisions (append, don't rewrite history).
- `docs/PROJECT_STATUS.md` for latest concise checkpoint (older giant log stays intact).
- Affected existing domain/release docs (e.g. accounting, migration, Android), not all docs reflexively.
- `ORBIS WORK / 01 CLOUD DEVELOPMENT / <project> / <YYYY-MM> / <YYYY-MM-DD> / <task>` for report/evidence (or existing project-specific archive linked from it).

The [report template](WORK_REPORT_TEMPLATE.md) defines goal, reason, source SHA, impact, root cause, exact files, targeted checks, approval, push SHA, GitHub CI pending, and next action. Redact secrets, customer data and irrelevant logs. Update status **PASS/FAIL/BLOCKED/NOT TESTED**, never infer outcomes.

## 6. History, safeguards and scope

Older workflow instructions in historical logs refer to Termux owner-push and full local certification. For **Setup 01 only**, the later approved ORBIS WORK policy supersedes those particular procedures. This does NOT rewrite Setup 02 Termux certification rules or Setup 03 test-tablet instructions.
Default Khata path is owner-controlled main only; no PR/staging/release by default. Source and observed evidence take precedence over undated claims. Preserve historic decisions and all SQL/test paths.

**Stop conditions:** unexpected local changes or HEAD movement, unresolved high-risk test, data/tenant risk, migration/deploy authorization missing, ambiguous owner permission, or tooling without an actual local runtime. Explain exact blockers and hand over; no circular retries.

**Owner start instruction:** “ORBIS WORK — Setup 01 — Project: ORBIS Khata — Task: [goal]. Read current master SOP, repository docs/index and Drive handover; inspect whole change impact, work locally, run targeted+critical tests; send pre-push review; require approval; after push immediately save handover and stop.”
