# CP38-V — reconcile three stale OMAIR static ownership associations

These are static report-only ownership links and do not add or remove any control from the actual UI inventory or alter runtime behavior. All three historical signatures reproduced using the same JSX AST/hash algorithm as inventory, against authenticated GitHub historical source; full historical blob identities checked locally.

| Stale exact fingerprint | Verified historical source | Actual current successor | Existing execution evidence |
|---|---|---|---|
| CustomerView.tsx#5d6b3d2935bc666f | commit 2ab93ed96bb608226b146d9f1b529578139791bd blob bc1ad6da74be28e2f5d1171d30325fce02a250ee, CustomerBottom onHome={home ? onBack : closeStatement}, onBooks/onSelect unchanged | CustomerView.tsx#f84a925fe6e480ae line 191, CustomerBottom onHome={returnToList}, same onBooks/onSelect; retain CUST-RELAY, ROOT-ROUTES | existing central-statement-relay-save-receive-01 and central-statement-relay-publish-01; CP38-U actual module routing also PASS |
| RecordDetail.tsx#9917765ab8536f39 | baseline cbf893262f3757bf0846f42aba3840e4c4996944 blob 8299ba2f39772e36d06f6c7782c478440d6a87c8, Close onClick={onClose} | RecordDetail.tsx#34bd8d7dfed65f65 line114 guarded tryClose, same Close action; retain KB-CORRECTION | central-khata-correction-01 actual compiled local re-run PASS |
| RecordDetail.tsx#b8db077a78f74ba0 | same baseline/blob, dialog onCancel used onClose | RecordDetail.tsx#fc8ad04654722061 line114 onCancel guarded tryClose, same dialog; retain KB-CORRECTION | central-khata-correction-01 actual compiled re-run verified Escape and back blocked during in-flight save |

Historical rows are preserved in this table, not silently discarded; three exact successor rows replace stale identifiers without weakening the checker. OMAIR report-only association manifest remains a static ownership-hint subset distinct from the exhaustive executable UI control register. 678 valid static ownership hints, 1044 test-linked UI signatures (1014 browser mapped, 30 host-native with physical pending), zero ordinary gaps. No product source changes; no push or live action.
