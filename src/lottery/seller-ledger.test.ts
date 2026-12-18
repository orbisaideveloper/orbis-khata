import { expect, it } from "vitest";
import { partyStatement } from "../customer-view/statement";
import { buildLedgerBooks } from "../../vendor/foundation-lottery/src/admin/dashboard/sections/LotteryAccountingWorkspace";
import type { LotteryWorkspace } from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes";

it("carries opening balance, subtracts scoped posted receipts and excludes seller drafts from settled balances", () => {
  const seller = { id: "seller", name: "Example", partyType: "SELLER", openingBalanceDate: "2026-12-01", openingBalancePaise: "210000" };
  const sale = { partyId: seller.id, netPayablePaise: "1600000", grossSalesPaise: "1630000", commissionPaise: "30000", tdsPaise: "0", netTickets: 4280, dispatchQuantity: 4280, returnQuantity: 0 };
  const receipt = { partyId: seller.id, direction: "RECEIPT", occurredAt: "2026-12-16T08:00:00Z", totalAmountPaise: "1532700", methodSplit: { cashPaise: "1000000", bankPaise: "232700", pwtPaise: "300000" } };
  const workspace = {
    organization: { name: "Sample company" },
    parties: [seller, { ...seller, id: "other" }],
    sales: [
      { ...sale, id: "posted", status: "POSTED", reference: "S1", occurredAt: "2026-12-15T20:00:00Z" },
      { ...sale, id: "future", status: "POSTED", reference: "S2", occurredAt: "2026-12-16T20:00:00Z" },
    ],
    draftSales: [{ ...sale, id: "draft", status: "DRAFT", reference: "S3", occurredAt: "2026-12-16T10:00:00Z" }],
    payments: [
      { ...receipt, id: "receipt", reference: "P1" },
      { ...receipt, id: "wrong-direction", direction: "PAYMENT", reference: "P2" },
      { ...receipt, id: "other-party", partyId: "other", reference: "P3" },
    ],
  } as unknown as LotteryWorkspace;
  const book = buildLedgerBooks(workspace, "seller", "seller", "2026-12-16", "2026-12-16").find(({ id }) => id === seller.id);
  expect(book?.transactions.map(({ id, balance }) => [id, balance])).toEqual([
    ["sale-posted", "₹18,100.00"],
    ["payment-receipt", "₹2,773.00"],
  ]);
  expect(book?.summary).toEqual([
    ["Net Business", "₹16,000.00"],
    ["Received", "₹15,327.00"],
    ["Balance", "₹2,773.00"],
  ]);
  expect(partyStatement({ ...workspace, draftSales: [] }, seller.id, "2026-12-16", "2026-12-16").balance).toBe("277300");
  const sameDay = { ...workspace, parties: [{ ...workspace.parties[0], openingBalanceDate: "2026-12-16" }] };
  const sameDayBook = buildLedgerBooks(sameDay, "seller", "seller", "2026-12-16", "2026-12-16")[0];
  expect(sameDayBook.transactions.map(({ id }) => id)).toEqual(["opening-seller", "sale-posted", "payment-receipt"]);

  const working = buildLedgerBooks(workspace, "seller", "seller", "2026-12-16", "2026-12-16", true)[0];
  expect(working.transactions.find(({id})=>id==="sale-draft")?.detail).toMatch(/^Draft ·/u);
  expect(working.summary.at(-1)).toEqual(["Balance","₹18,773.00"]);

  const saleBook = buildLedgerBooks(workspace, "sale", "seller", "2026-12-16", "2026-12-16").find(({ accountId }) => accountId === seller.id);
  expect(saleBook?.transactions.map(({ id, balance }) => [id, balance])).toEqual([
    ["posted", "4280 tickets"],
    ["draft", "4280 tickets"],
  ]);
});
