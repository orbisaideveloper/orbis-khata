# CP38-K — isolated DemoApp shell

DEV-only direct existing DemoApp, actual in-memory demo store (no session/service), external requests intercepted and asserted zero. Local central mobile/desktop 2/2 PASS, 53/53 targeted existing unit tests PASS including exact Dashboard refresh callback. No runtime component edits or production route.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/demo/DemoApp.tsx#aa1732947b07cafe` | Numeric capture selects initial quantity, typed 2 replaces 1; actual subtotal ₹100.00. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#67eb94599d4bc4b9` | Brand Home cancellation retains exact bill quantity, confirmed leaves bill. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#c1b076c37f1e54d5` | Bengali language selector switches to English actual demo. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#320c1d8a659d9acc` | Workspace menu routes Settings/Parties/Items and opens profile/tutorial. Demo logout not rendered. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#d831dad76e757f10` | First and second reset cancellations retain party; both confirmations clear isolated demo store. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#a64a246623bd0919` | Profile tutorial checkbox and menu tutorial state synchronized and bill help visible. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#e15d7466baf3a61c` | Production menu appears after enabled saved setting and disappears after disabled saved setting. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/demo/DemoApp.tsx#c56445decf71c1b4` | Bottom navigation returns to dashboard. | `57933301dbb0a5e6792f6421d8eefbcfd6e79ab6` |
| `src/WorkspaceMenu.tsx#5793cf93e8a0d8d6` | Profile menu opens isolated account/profile panel; menu closes. | `5998da1c87f87d88003641c23573bb6f81d4a8f3` |
| `src/WorkspaceMenu.tsx#91e9cd2192483f19` | Demo tutorial checkbox toggles actual profile setting and bill guidance. | `5998da1c87f87d88003641c23573bb6f81d4a8f3` |
| `src/demo/BillDesign.tsx#8a7570c38878779e` | Modern design radio checked, saved, re-open Settings retains exact selection. | `1932d8cfef7d68a8c45647991df8fdfca5de3d3b` |
| `src/demo/Dashboard.tsx#ba7d505237a57723` | Refresh balances clicked on actual dashboard; existing component oracle asserts exactly one refresh callback. | `48c24da8fe730a6f6590b41568949979abb332b4` |

12 additional controls, 935/1044 (89.6%), 109 gaps (79 ordinary/standalone +30 native). Legacy demo-edit branch requiring VITE_KHATA_DEMO remains separately unverified in browser.
