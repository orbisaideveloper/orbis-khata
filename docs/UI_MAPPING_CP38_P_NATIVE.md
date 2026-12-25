# CP38-P — native-only control host evidence (not physical acceptance)

30/30 previously native-only gaps now independently linked to exact host component tests; 55/55 actual isolated host tests passed. No Android emulator, real Drive OAuth, keystore, Files provider, SQLite-device or Sync V2 was exercised; all 30 remain native acceptance gaps in the browser inventory. No actual backup/import or upload occurred. New disclosure test verifies open/close without native operations. Additive register test catches unlinked native controls and stale test/Android cases.

| Exact signature | Host test anchor | Assertion | Physical gate |
|---|---|---|---|
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#d83df57738010c9f` | expands and collapses the native backup disclosure without starting export or restore | Disclosure opens and closes with zero native operations | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#e83abfc8756607a2` | keeps the encrypted recovery code read-only and requires new acknowledgement after regeneration | New code revokes old acknowledgement | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#6f6382d10b16514f` | keeps the encrypted recovery code read-only and requires new acknowledgement after regeneration | Read-only generated 64-character code | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#f2e64392a5af8944` | never exports until the recovery code is separately acknowledged, then verifies before sharing | Explicit acknowledgement required before export | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#64dbbe6e07f2365d` | never exports until the recovery code is separately acknowledged, then verifies before sharing | Native export followed by verification before fake share | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#7a369f75ca46f68f` | revokes confirmation if the file or recovery code changes, or when a new export code is generated | Changing code revokes reviewed restore | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#6f588ae8f41297e6` | revokes confirmation if the file or recovery code changes, or when a new export code is generated | Changing selected file revokes staged restore | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#04d09fa054ed0223` | refuses restore before preview and explicit consent, and prevents stale file selection | Preview exact chosen fake archive before write | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#4aa318f52fea8a2c` | refuses restore before preview and explicit consent, and prevents stale file selection | Confirmation checkbox required | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerLocalBackup.tsx#ade85738daa7c14a` | refuses restore before preview and explicit consent, and prevents stale file selection | Explicit fake restore callback once, same owner and bytes | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#eaf1888ca05f648f` | keeps an existing backup and asks for the old key only when previewing a legacy archive | Password-type old key, exact authorized legacy preview | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#fc27cde8754f12f1` | confirms the first Drive account and links a generated key without showing it | First account consent before fake upload; generated key hidden | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#23266bf282ae0d2c` | cancels first-time Drive backup without linking a recovery key or uploading | Cancel no upload or recovery link | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#50a5a3f5bc0b9f36` | links a verified legacy key without restoring rows and allows a new backup | Confirm verified link only, no restore or upload at link step | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#931af65c1b0d922f` | opens and closes the recovered copy without restoring the active books | Open copy without restoring active books | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#659bb4d7da416939` | restores from a linked account on a clean device after preview and confirmation | Conflict then explicit exact verified restore | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#3df93fa48d4450b8` | opens and closes the recovered copy without restoring the active books | Close copy with no active restore | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#2a4e5279df86ed12` | indexes eligible rows per recovered company and keeps disclosure text and exact restore order | Recovered company summary toggles; exact company selection preserved | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#f90c41dc21e880c4` | indexes eligible rows per recovered company and keeps disclosure text and exact restore order | Select only eligible posting IDs; separate company not selectable | KH-BAK-001 — PENDING |
| `src/native-local/DriveBackupPanel.tsx#f385998abe3b64c7` | indexes eligible rows per recovered company and keeps disclosure text and exact restore order | Restore exact selected posting order only; no full restore | KH-BAK-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#17887aff116baa43` | keeps both actions disabled during Lottery import and distinguishes a connection failure from a later no-op | Fake operation disabled while in progress, error and no-op; no import | KH-SYNC-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#b1dcc50d854c6a1b` | shows both lists separately for the same ORBIS account | Compare same actor, phone and web lists separate | KH-SYNC-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#b6e8e2bd5384da8e` | reports the outcome when updating an existing company (%s) | Fake sync selected exact actor and company; success/conflict/offline | KH-SYNC-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#d2c181ee641227aa` | previews before importing and keeps the existing phone company visible | Preview before explicit import | KH-SYNC-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#f277613277f98d8c` | previews before importing and keeps the existing phone company visible | Fake import exact original company and preserve phone list | KH-SYNC-001 — PENDING |
| `src/native-local/CompanySyncPreview.tsx#2d7af4b8b39cb34a` | cancels a reviewed company before any native import and retains the existing phone list | Cancel no fake import and original list remains | KH-SYNC-001 — PENDING |
| `src/daily-ledger/AndroidLedgerDrive.tsx#fcf98116f4dbb476` | offers explicit confirmation after a preview and refreshes only after restore | Explicit fake history load | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerDrive.tsx#6e267b34f618e2f9` | offers explicit confirmation after a preview and refreshes only after restore | Preview selected remote version and account; no automatic restore | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerDrive.tsx#ce67a301383a6830` | offers explicit confirmation after a preview and refreshes only after restore | Explicit fake confirmation then parent refresh | KH-BAK-001 — PENDING |
| `src/daily-ledger/AndroidLedgerDrive.tsx#aea788f8767b4192` | cancels a selected restore without applying any archive | Cancel removes preview and retains newer local records; no restore | KH-BAK-001 — PENDING |

Browser/physical disposition unchanged: 976/1044 mapped, 68 gaps, of which 30 have host evidence and still require physical acceptance; 38 ordinary open.
