# Test V14 isolated repository checks

The existing Quality Centre native run on the tablet test package opens only its two reserved QA databases through the verified SQLCipher bridge. Existing hardware protection is required. Never provision an identity or secret to run this fixture. No sync, primary store hydration, network, or change to Sync v2 rollout. The new synthetic actor is random per run. The existing Daily Ledger reservation limit still applies.

Inspect the exported JSON at `nativeLedger.repositoryFixtures`. Require successful cleanup and ownership checks on the enclosing receipt. A failed subcase stops later work. Missing results are unverified. Existing quarantined history keeps its original verdict. The new sealed records remain in the QA files, separately from the original journal. The new per-run digests are readback evidence only. They do not certify prior runs or repair missing historical evidence.

* Khata queues two fabricated vouchers via the encrypted SQLite repository, repeats each operation, checks foreign scopes, reopens and reconciles using the production ledger. This does not invoke the active company or invoice creation path.
* Lottery posts through the production domain service and reopens a sealed workspace via the QA queue. The queue retry checks storage idempotency only. No seller retry, upgrade, or working-copy recovery is asserted.
* Daily Ledger uses the production journal, correction and encrypted backup APIs on both QA files. The business lifecycle uses a separate owner from the existing five-entry history.

See [all 19 outstanding device flows](../scripts/oqe/native-android-cases.json). Null means no mapped subcase. Keep all rows open pending separate approved Android evidence. Use an isolated reviewer profile and capture UI plus persisted records across process restart, including an in-place legacy upgrade for CP32. No uninstall or data reset.

Host regression with file-backed Node SQLite and a test codec only

```sh
node_modules/.bin/vitest run --no-cache tests/daily-ledger/oqe-native-fixture.test.ts
```
