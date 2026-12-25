# CP38-W — Local QA fixture entrypoint reconciliation

25 December 2026 IST. CP38-U completed 1044/1044 exact UI control test associations (1014 browser mapped, 30 separate host-native mapped; physical acceptance pending). CP38-V reconciled three historical static OMAIR associations. No runtime product code, live data, Sync V2, deployment, push or release change.

## Root cause and repair

Knip flagged ten actual DEV fixture TSX entrypoints as unused, because these are loaded by fixture HTML script elements and visited by registered Playwright tests, not imported by the main application. Follow the existing explicit owner-day-correction fixture entry convention: declare precisely the ten paths in knip.json. No exclusion, wildcard suppression or relaxation of detection. Add a guard checking each declared central HTML fixture exists, loads the corresponding module and is referenced in a registered executable spec.

Initial Knip failed; corrected Knip exit 0. The additive fixture entrypoint test passed 1/1. Existing configuration hints are retained. Full local suite receipts and source recovery archive are separate evidence; actual Android physical acceptance and remote CI certification remain pending.

## Final local receipts
Full product Vitest run: 344 files passed, one skipped (2693 passed, 18 skipped; disposable PostgreSQL unavailable). Run was made at CP38-U; subsequent V/W changes are non-runtime. PGlite SQL suite exit 0. Typecheck, lint (existing warnings), duplication 0.00%, Knip and OLAB standalone tests passed. No claim of actual physical or remote certification.
