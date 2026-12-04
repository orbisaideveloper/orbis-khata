# ORBIS WORK Setup 01 · Continuation 04

CODEX CLOUD · ORBIS-KHATA-DL-AUTH-20261204.

Khata starts at `2e6246a5dbc53cc1a42d38c19c90423de0669d37` (tree `8b5293145525d146aceaea54d10e8b0ef189683c`). Admin starts at `0744ab26e524b60417ceffb1468a5f587182e7de` (tree `d799af90d02de80ef6462616baa6aa38922025a2`). Both previous checkpoints are retained.

DL-008 milestone implements direct, prefilled Edit for active income, expense, transfer, opening balance, party transactions, and bill/loan payments using the existing atomic reversal and replacement. Category assignment runs in the same transaction. Old web gateways can continue serving supported Party Edit without offering the new types. Audit rows remain read-only. Transaction History cancellation remains separate.

`node_modules/.bin/vitest run --maxWorkers=2 src/daily-ledger tests/daily-ledger/repository.test.ts` passed 147 tests including cancelled and invalid edits, lost response, SQLite rollback, replacement category and retry. `KHATA_DAILY_LEDGER_TEST_URL=<disposable loopback fixture> node_modules/.bin/vitest run --maxWorkers=1 tests/daily-ledger/web-postgres.test.ts` passed all 10 including invalid category rollback and concurrent retry.

Next: export work (DL-011), compiled browser and Android final source checks (DL-005, DL-012–014). Real managed authentication and physical-device acceptance remain pending.
