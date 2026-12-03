# Khata Full Web E2E — Setup 01

Status: isolated browser workflow candidate, 2026-12-04 IST. This is not live production certification.

## Execution

`.github/workflows/full-web-e2e.yml` runs on relevant main changes, manual dispatch, and 02:00 IST nightly (20:30 UTC). GitHub schedule start can be delayed. Existing Quality and Android workflows are unchanged. CI uses ordinary Chromium HTTP localhost navigation; no inline fallback in CI. The runner uses a pinned Node major and lockfile install. No customer credentials or financial writes are used by this workflow.

- Central suite: `npm run test:e2e` (mock API, 64 discovered cases across 17 files, mobile and desktop). Coverage includes accounts, masters, bills/advance, reports/profit, production, stock transfer, lottery, customer statement, PWA/privacy, and reload. It is not exhaustive.
- Daily Ledger: `npx playwright test --config playwright.ledger.config.ts` (3 device profiles). Checks exact income/expense, wallet transfer conservation, deliberate reversal, effective history totals, audit visibility, and screen overflow. Captures home, history, navigation screens and cancellation audit screenshots.
- Reports: GitHub step summary, JSON, logs, screenshots and trace on failure; artifacts retained 14 days. Scheduled failures surface as failed Actions runs; external email/push alerts and automatic Drive upload are not configured. Archive reports to the dedicated Drive Playwright folder during acceptance handover.
- Existing Android real-user workflow is independent. Candidate APK success or emulator success does not certify physical hardware.

## Local constrained environment

If KNIP 6.36.0 raw-transfer parser raises `RangeError: Array buffer allocation failed`, use its built-in alternate parser transfer path: `KNIP_DISABLE_RAW_TRANSFER=1 npm run quality:knip`. No dependency exclusions or rules are relaxed; the existing CI gate stays intact. Exit 0 is required. Configuration hints are informational.

If local Chromium is explicitly restricted from localhost, the synthetic preview may be run as an inline fixture, without bypassing browser policy: first run `npm run build:daily-ledger-preview`, then `env -u CI KHATA_LEDGER_INLINE_FIXTURE=1 KHATA_CHROMIUM_EXECUTABLE=/usr/bin/chromium npx playwright test --config playwright.ledger.config.ts`. This fallback loads only compiled sample code and supplies the missing secure-context UUID API for the sample. Never use this fallback for live or CI evidence. It does not test HTTP transport, real Auth, real database or offline service-worker behavior. Use an unrestricted authorized runner for ordinary HTTP testing.

## Production acceptance gaps (must not be represented as passed)

1. Verify deployed commit, test-only account and server isolation. Configure test credentials as protected secrets, never in source, chat, screenshots or report. Existing reviewer credentials must be verified before reuse. No unattended production financial writes.
2. Authenticate to actual Render website and verify the live API, company isolation, expected versus actual ledger totals, persistence, and explicitly authorized synthetic write/reversal cases. Live database acceptance requires independent evidence and exact deployment identity.
3. Establish approved V7 screenshot baseline and masking policy before pixel comparison; screenshots and no-overflow assertions alone are not pixel-perfect design certification.
4. Run installed Android acceptance separately on the designated tablet and record APK/build identity, offline/reconnect, keyboard and touch results.
5. Record each test outcome, exact SHA, IST timestamps, artifact link and any failure. A missing or skipped case is NOT TESTED. Production publishing requires owner approval after all required gates.
