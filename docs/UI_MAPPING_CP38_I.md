# CP38-I — isolated legacy Inventory component

Existing Inventory standalone actual React UI, DEV-only harness not product route or live DB. Local Chromium 153 mobile/desktop 2/2 PASS with unchanged central profiles/dev-server environment, no unused preview rebuild. 20/20 targeted existing Inventory/recovery/StockTable tests PASS. No runtime changes.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/inventory/Inventory.tsx#51655ade3dc0869e` | Stock/history panel navigation via existing standalone controls. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#9b68245bad7c0367` | Failed read shows no new item action; Retry restores scoped stock. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#437a853de6106b67` | Start item, warehouse, transfer and purchase actions. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#758920f7b5e7eaff` | Review form exact master/transfer/purchase, zero writes before approval. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#279b5e7ea1dde79b` | Hidden generated business date equals posted item master date. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#325b0c5441d1123b` | Transfer and purchase historical dates exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#c233e0a97b923e92` | Purchase party ID exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#f8df0978b011affb` | Item selection exact for transfer and purchase. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#a827bcadbcc450c0` | Source warehouse selected and exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#b217bad276e083e3` | Destination excludes source; exact destination ID. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#8385acddb26a4e8e` | 2.5 and 1.25 quantities encoded as exact 2500000/1250000. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#94060296d22ca4b6` | Rate 123.45 exact 12345 and total 154.31. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#152a4f749687098e` | Cancel remove confirmation retains both lines; double confirmation removes second. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#9d0ff4737c608ff2` | Add line creates second distinct fieldset. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#2503d153010f114f` | Transfer and purchase exact reference. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#023f0e3ba9088ddc` | Transfer reason exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#e5a47591b42871fe` | Review displays exact master/stock transfer/bill totals before any post. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#26d35a701c978d13` | Cancel new warehouse form with no new write. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#a7d624316bf4135f` | Confirm and retry same item command; exact pending clears; transfer/purchase each once. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#995a0d98a3e42714` | Cancel pending item confirmation; lock clears without write. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#c5e25a4740bfd3dc` | Unmatched search hides Milk; matching search restores. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#6ebd990dbf43e1aa` | Open exact history voucher, total and ID. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#4a21cf7649bac29c` | Previous disabled initially; returns from offset 50. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#21cb36084f2336a6` | Next sends exact scope offset 50 and reaches disabled boundary. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#15e2eef4de10b5fc` | Close exact bill preview. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |

25 new mappings, 907/1044 (86.9%), 137 gaps (107 ordinary/standalone and 30 native). Duplicate master field signatures shared with demo-edit branch remain unmapped pending distinct demo proof; native and ordinary production routes separate.
