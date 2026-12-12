# OMAIR-015-C: Version 21 phone corrections

Base: `c4aefe4046fe3547b33e20ee543852cd01ff64db`, tree
`9371ce23a84d5e5e91662ee1f85b94d3a14366a7`. This addendum leaves the
23 original problem IDs and 56 groups in place. It is not a new theme,
device certification or Play release.

| Ref | Verified reason | Correction and evidence |
|---|---|---|
| C01 | `BooksBottomNav` carries `aria-current`. The 60594ae shell selector filled any current nav item; Khata's older dock also used a translucent backdrop and an icon shadow. OMAIR-012B removed sticky hover in Lottery, not these explicit selected-state styles. | Exclude only the Books dock from the generic filled selection. Keep the dock opaque, bold/colored text and icon, screen reader state, keyboard focus, safe areas and routes. Shared by Khata live/demo. `central-overview-01`: baseline fails at the selected background; mobile/desktop check Home, Bills, Ledger, More and keyboard focus. Daily Ledger and other module styles unchanged. |
| C02–C03 | Result confirmation was inline. Manual and QR flowed through the same existing trusted check, not through a common result dialog. | Share a centered accessible result dialog. Show exact ticket/draw, verified prize or verified non-winning only; unavailable is never a loss. Retain printed QR date/slot, explicit confirmation, permission denial, cancel, focus restoration and repeat search. `central-lottery-results-01`, TicketSearch and LotteryResults tests. |
| C04 | The clock selected a slot independently of publication. A link alone does not certify complete results. | Latest validated reviewed feed or existing server receipt; bounded probes; retain manual/QR choice and safe cached identity rather than pretending new publication. No verified draw yields an explicit empty default. If the existing endpoint cannot attest validated publication until its PDF becomes available, auto-selection stays on the previous verified draw, even if a manual ticket check can already resolve. Covers midnight, interrupted, delayed and invalid results in focused tests. No new provider/API. |
| C05 | Android's own in-app viewer had an explicit Download and local document picker, not an inferred external browser redirect. | Remove the native Download/picker only. Strict existing date/source routing, original-byte explicit Share, in-app viewer, private cache, offline/correction and Web publisher-link behavior are separate and preserved. Native toolbar test compiled; device runtime still required. |
| C06–C08 | Accounting export treated generation/open as a Share action on Android. Print already had a separate contract. | Use typed, read-only VIEW for private generated PDF/XLSX, never implicitly Share. Web PDF direct preview has a download fallback; Web XLSX uses browser download when no spreadsheet opener is available. Missing Android viewer is shown explicitly and Share remains a separate action, including the device's configured WhatsApp destination. File provider/permissions are not broadened. Preserve PDF/print bytes, selected scope and accounting values. |
| C09 | XLSX footer was four cells wide despite seven headers, putting amounts in B/C/D instead of E/F/G. | A separate positional worksheet footer aligns billed, paid/received and signed balance under E/F/G. PDF/print keep their original footer layout. Synthetic Jaiswal totals remain ₹3,850, ₹3,350, −₹500. Browser and Vitest cover actual workbook cells. |

Physical acceptance: after separate Android publication, only verify real camera
with known ticket/draw, Lottery PDF viewer and same-draw offline revisit, accounting
PDF and Excel with actual installed viewers (or explicit missing-viewer state),
intentional Share/WhatsApp and Print, and safe in-place upgrade without uninstall.
Do not repeat routine owner-tested arithmetic. Tablet, instrumented/hardware, protected
visual, provider timing, and vendor native-symbol limits remain outstanding. Other
module scenarios are owner-reported except where existing evidence documents a
specific observed PASS. Sync v2 OFF, Business Collection HOLD. Duplicate Party
Warning, OLAB-002 and OFRA-001 unchanged.
