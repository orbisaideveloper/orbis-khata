# ORBIS future display reference: Daily Ledger Design V1

**Status: owner selected this as a future donor. No current theme implementation, module redesign or preference changes.** Mapping basis: OMAIR-012 unpushed tree `070d78c5771ed50853961cc07eb3eb12676d6cf4` over published `01bba4307d35081c3721476e8158e1458524faad`. Not physical-device or pixel certification.

## Provenance and authority

The private immutable Daily Ledger V1 Design ZIP (Drive file ID `1D5N-YWfCF5v-9-U9K7X874WmOqw-dQH-`, SHA-256 `653c81b556a14f8fac50a9b9c6e556eb5b5871aaab14442cb0ca7a85c1ee41ea`) was fetched and verified with its manifest. The owner-approved 8 Dec 2026 registry wins over the older shell; the earlier drawer Home button is explicitly superseded. The integrated prototype is independently identified, English only, synthetic and not an exact Figma export. Polishes in the integrated CSS are examples, not authority to migrate another module or override valid implemented values. Source files and images are not copied into the public tree.

| ZIP member | SHA-256 |
|---|---|
| `baseline/ORBIS-Approved-Design-Registry-V1.md` | `65686405985990ffa4e075e99821b7b51be93f22a3875dc56a4ce335ba95d7b6` |
| `baseline/orbis-daily-ledger-approved-shell.html` | `d9694d79b4ee01920b4844a41f0696461b1670461e5dd0601027991f41bdecd7` |
| `reference/ORBIS-Integrated-Preview-V1.html` | `9e2bebf322a46ac7e425fc9b59859db83a9f8b9406d5a1e2926ed16cbbebd897` |

Extracted reference CSS SHA-256: `815362e0c0178b5515552a180098e31109ed9ce5ae97844f5ea19c48de00149c`. CSS normalized whitespace strip contained in verified integrated HTML: **True**.

| Retained private visual evidence (path in ZIP) | Dimensions | SHA-256 | Evidence type |
|---|---:|---|---|
| `screenshots/01-home.png` | 390×844 | `9c4516ae150d03121a4b85aa4ea2662e5f36b1bfb442e20781c0d59920ffcd17` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/02-menu.png` | 390×844 | `8608d218f0c521359351539319b6476148b76a2a92d793d28bb9c0504963a37b` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/03-business.png` | 390×844 | `215b86fd17607d7cb322161eaa9ed08f8309cb3716346666367b4ecda4795899` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/04-details.png` | 390×844 | `e27a8f23a92b39e52508f4eacba35f7677d4204af30c6de06f9969cab0bb5a58` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/05-receive.png` | 390×844 | `4fcf46afb79b24392984e397c034b3150fc42c451b12ff78b439336c0d27e4c7` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/06-payment.png` | 390×844 | `7d8b6d168c38a1c50255eaf553145736b125f7eae1557a3908742cbbd2097861` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/07-tablet-business.png` | 1024×768 | `c9a9d51b96e5926269688097d692c1548158a723794e611905761ef68daa9326` | reference Chromium capture from reconstructed demo (not deployed app or normative pixel golden) |
| `screenshots/17967140243594700947443086394819.webp` | 1542×2048 | `958266f43bb7fc884c0a4771aaf99e8bc778290efcedad371b577565fb4db274` | earlier owner tablet screenshot (historical; not a current physical-device receipt) |
| `screenshots/17967140770879129088915186835371.webp` | 1542×2048 | `32766bb6a7f17e3da2824089930fd32fbe3540f68255cf8a5164b754dd53c781` | earlier owner tablet screenshot (historical; not a current physical-device receipt) |
| `screenshots/17967141237411619572341692642382.webp` | 1542×2048 | `8c5592b3e839abebb84049659d8534e0b0557afa360cb33b81cdc304141097dd` | earlier owner tablet screenshot (historical; not a current physical-device receipt) |

The seven separately approved Settings references retain their prior OMAIR-012 captured SHA receipts below. They are distinct from Daily Ledger, not replaced by it, and not claimed newly downloaded by this mapping. Original Settings intake ZIP and exact five JPEG bytes were not recovered in OMAIR-012; prior photos and hash references are not invented. For other pinned/blocked occurrences retain the existing VDCG register, 27 geometry rows, six diagnostic differences and 21 unmatched approved reference states as separate from this documentation.

| Locked Settings HTML name | SHA-256 from recovered OMAIR-012 reference manifest |
|---|---|
| `AP-001-R02.html` | `46eeb3758ceebfae577f3edfca5757fa17329b4e9e096929483f77b774c79bb4` |
| `AP-002-R01.html` | `3c058e2abe6208f7487db65f6d3168c991c9d932b73ca9ccd1145a7c25f77996` |
| `BR-001-R02.html` | `84f24ed34b32c35da72c34db707c088d8f777d6dbf94147bfc9f24f304452d59` |
| `BR-002-R01.html` | `dba259bb7e564bf4a59e25a06d3dde05ab6227ca3963ed2ea5498abe0137ae8d` |
| `BR-003-R01.html` | `c2a48505cec099f7f33f18d90706f8bdc9c0ad77299ff5fa60a8e64f32fdd5fe` |
| `SEC-001-R03.html` | `e7c3297af85fc852068860abdbe344e1d94965f6535dd46cb038b8d4eb78fb04` |
| `SEC-002-R01.html` | `0414e494019752ec144230cbea574da6231f60d2b671ae449185a2a1a0afcefe` |

## Normative scope (not an app-wide theme contract)

- White edge-to-edge background; no outer gradient, frame, radius or box shadow; system bars white as scoped approved contract, respect cutouts/safe-area.
- Centered bold title; horizontal three-dot menu left, Back right; borderless Modules and Monthly/Date Range on overview; compact date row and Monthly default.
- Expandable own-module sections; Reports, Backup & Restore, Settings and Help & Tutorials separate; remove redundant Home inside drawer; keep Daily Ledger footer Home, Receive, Payment, Reports; only content scrolls; nested Home and Back follow actual navigation.
- Home exactly three modules/cards and five financial summary metrics; keep existing Budget internal style.
- Business overview cash-basis only, compact unboxed Date–Name–Amount with thin divider and 6px vertical padding target, latest first, stable order, positive green/no plus and negative red/minus; supported edit/delete only expanded with double confirmation.
- Directional form with searchable party, editable date, Amount/Last Balance same level/scoped balance, matching category/subcategory controls, optional memo and reference; no financial policy inferred from theme concept.

## Verified values, illustrative only unless the registry specifies the rule

### canvas
Source anchors: `body, .summary, .muted, .today`. source-verified prototype values; white full shell and no outer decorations normative.

- **surface:** #fff
- **text:** #202124
- **divider:** #eee
- **muted:** #666
- **periodMuted:** #687078

### semantics
Source anchors: `.green, .red, .badge, .details`. prototype values; signed money/color meanings normative for V1 scoped views, not global financial rules.

- **positive:** #176b4b
- **negative:** #a33e36
- **positiveTint:** #eaf5ee
- **negativeTint:** #fcf0ed
- **neutralBadge:** #f4f4f4
- **detailSurface:** #f7f7f7

### typography
Source anchors: `body, .header h1, .cash, .metric b, .today`. example only; live title 19/16; keep locale fonts and do not overwrite font preference.

- **base:** 14px system-ui,sans-serif
- **titleBase:** 19px/750
- **titleIntegratedEffective:** 18px/750, 15px at <=350px
- **cash:** 36px/680, 32px at <=720px tall
- **metric:** 19px/650
- **denseLabel:** 12px
- **dateAside:** 11px normal, 10px <=350px
- **numeric:** tabular-nums

### geometry
Source anchors: `.app, .scroll, .content, .header, .toolbar, .bottom`. approved behavioral contour, exact numbers mockup-only; live ModuleShell 760px plus real minmax and inset handling.

- **shell:** 100dvh; flex column; content only overflow
- **contentMaxOriginal:** 760px
- **integratedEffectiveContentMax:** 960px
- **contentDefault:** 12px 16px 16px base, then top 8px in integrated cascade
- **titleGrid:** 44px 1fr 44px
- **compactAxes:** max-width:350px; max-height:720px
- **toolbarGap:** 6px
- **bottom:** four columns, 5px 8px + bottom inset, 48px controls, 11px labels

### controls
Source anchors: `.modules, .seg, .actions, .save, .field, .amountgrid, .balance, .suggest`. prototype dimensions; use existing accessible targets and do not revive minimums as blanket assertions.

- **modules:** borderless, 40px toolbar height, 600 weight
- **segmented:** #f3f3f3 track r8, p3, gap2; white selected with shadow; options r6 p6/10 and 32px minimum
- **entryActions:** white #ddd edge, r7, p8, 36px minimum
- **primarySave:** #202124/#fff, r7, p12, min44; disabled opacity .5
- **fields:** #ddd 1px, r7, p10, 40px minimum #222 on #fff; textarea min56
- **amountBalance:** two equal columns, gap16, 40px balance row, 14px/600
- **inlineSuggestions:** bounded scroll 160px; selected data stays with owner

### layers
Source anchors: `button:focus-visible, .overlay, .drawer, .dialog, svg, .card, .entryrow`. prototype values with existing native top-layer Escape/opener restoration and safe-area stronger than sample.

- **focus:** 2px solid #176b4b, offset 2px
- **backdrop:** #0003
- **drawer:** min(340px,90vw), white, 12px 16px padding + safe inset; 44px controls
- **dialog:** min(360px, 100%), r12 p18, fields r7; refer to live native dialog constraint
- **icons:** 20px outlines, stroke 1.7 rounded; footer 22px
- **homeCards:** r10, p12, border #e3e5e4; selected inner cards only
- **businessRows:** 72px minmax(0,1fr) auto 12px, gap8, 6px vertical padding, 34px min, 61px ± compact width

## Inheritance traps to preserve

- The original/prototype responsive rules and effective cascade are not identical. Prototype base max width 760px is followed by 960px; current live `.ms-content` is still 760px and owns contextual padding. The narrow original 16px header example resolves to 15px in integrated preview, while live preserves its scoped 19/16px treatment. No visual correction follows solely from these differences.
- The bottom bar is visually fixed because the middle content scrolls, not because every app route uses CSS fixed-position buttons. The Daily Ledger dialog is now a native `dialog` with opener restoration and a landscape drawer-safe inset; the demo overlay and old Home-in-drawer must not be copied back. Preserve default-closed drawer, valid focus rings, tiny-width/IME/safe-area test behavior and real Android Back.
- The pictured colors, text and mock fixtures never grant a write capability or define real data, migration, storage, keys, entitlement, Cash/Last Balance semantics outside their current approved scope, or production state. Business Collection remains HOLD. Reference screenshots are evidence, not substitutes for owner-approved fixtures or physical acceptance.
- Attached history is owner-only; do not commit the original ZIP/HTML or screenshots to a public repository. Do not generate new goldens from current product rendering. Report-only VDCG and existing approval gaps stay distinct.
