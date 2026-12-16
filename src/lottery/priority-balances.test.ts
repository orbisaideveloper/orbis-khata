import { describe, expect, it } from "vitest";
import { lotteryPriorityBalances } from "./priority-balances";

type Books = Parameters<typeof lotteryPriorityBalances>[0];
type Row<Collection extends keyof Books> = NonNullable<Books[Collection]> extends (infer Entry)[] ? Entry : never;
const party = (id: string, name: string, partyType: Row<"parties">["partyType"], openingBalancePaise = "0", openingBalanceDate = "2026-12-04") =>
  ({ id, name, partyType, openingBalancePaise, openingBalanceDate }) as Row<"parties">;
const expense = (id: string, name: string, openingBalancePaise: string) =>
  ({ id, name, categoryId: "rent", scheduleType: "ONE_TIME", openingBalancePaise, openingBalanceDate: "2026-12-01" }) as Row<"expenseProfiles">;
const row = (partyId: string, occurredAt: string, netPayablePaise: string) => ({partyId, occurredAt, netPayablePaise});
const payment = (partyId: string, direction: Row<"payments">["direction"], occurredAt: string, totalAmountPaise: string) =>
  ({partyId, direction, occurredAt, totalAmountPaise}) as Row<"payments">;
const fixture = (): Books => ({
  parties: [party("s", "Zulu", "SELLER", "101"), party("c", "Alpha", "CUSTOMER"),
    party("s2", "Tied", "SELLER", "100"), party("dup", "Twin", "SELLER", "900"),
    party("a", "Advance", "SELLER", "-400"), party("x", "Zero", "SELLER"),
    party("b", "Supplier", "STOCKIST", "700", "2026-12-05"), party("v", "Service", "SERVICE_STOCKIST")],
  archivedParties: [party("old", "Archived", "SELLER", "333"), party("dup", "Twin", "SELLER", "777")],
  sales: [
    row("s", "2026-12-03", "299"), row("s", "2026-12-04T18:29:59Z", "40"),
    row("s", "2026-12-04T18:30:00Z", "999"), row("s", "invalid", "999"),
    row("orphan", "2026-12-04", "not-an-amount"), row("x", "2026-12-04", "200"),
  ] as Books["sales"],
  draftSales: [row("s", "2026-12-04", "60")] as Books["draftSales"],
  stockistEntries: [row("b", "2026-12-04", "500"), row("v", "2026-12-04", "300")] as Books["stockistEntries"],
  customerBills: [{partyId:"c", occurredAt:"2026-12-04", amountPaise:"400"}] as Books["customerBills"],
  payments: [payment("s", "RECEIPT", "2026-12-04", "100"), payment("s", "PAYMENT", "2026-12-04", "999"),
    payment("s", "EXPENSE", "2026-12-04", "999"), payment("x", "RECEIPT", "2026-12-04", "200"),
    payment("b", "PAYMENT", "2026-12-04", "25"), payment("b", "RECEIPT", "2026-12-04", "999"),
    payment("v", "PAYMENT", "2026-12-04", "300"), payment("unknown", "RECEIPT", "2026-12-04", "not-an-amount")],
  expenseCategories: [{id:"rent",name:"Rent"}] as Books["expenseCategories"],
  expenseProfiles: [expense("rent-due", "Room", "100"), expense("rent-credit", "Credit", "-150")],
  expenseBills: [{profileId:"rent-due", amountPaise:"200", occurredAt:"2026-12-04"}] as Books["expenseBills"],
  expensePayments: [{profileId:"rent-due", totalAmountPaise:"50", occurredAt:"2026-12-04"}] as Books["expensePayments"],
});

describe("Lottery dashboard priority balances", () => {
  it("keeps exact paise, as-of dates, splits, archived rows and stable ties", () => {
    const input = fixture();
    const snapshot = structuredClone(input);
    const result = lotteryPriorityBalances(input, "2026-12-04");
    expect(result.receivables).toEqual([
      {id:"dup", name:"Twin", type:"Seller", amountPaise:900n}, {id:"dup", name:"Twin", type:"Seller", amountPaise:900n},
      {id:"c", name:"Alpha", type:"Customer", amountPaise:400n}, {id:"s", name:"Zulu", type:"Seller", amountPaise:400n},
      {id:"old", name:"Archived", type:"Seller", amountPaise:333n},
      {id:"rent-credit", name:"Rent › Credit", type:"Expense", amountPaise:150n},
      {id:"s2", name:"Tied", type:"Seller", amountPaise:100n},
    ]);
    expect(result.payables).toEqual([
      {id:"b", name:"Supplier", type:"Stockist", amountPaise:475n},
      {id:"rent-due", name:"Rent › Room", type:"Expense", amountPaise:250n},
    ]);
    const next = lotteryPriorityBalances(input, "2026-12-05");
    expect(next.receivables[0]).toMatchObject({id:"s",amountPaise:1399n});
    expect(next.payables[0]).toMatchObject({id:"b",amountPaise:1175n});
    expect(input).toEqual(snapshot);
  });

  it("uses BigInt beyond Number precision and ignores unrelated malformed amounts", () => {
    const base = fixture();
    const one: Books = {...base, parties:[party("large","Large","SELLER","90071992547409930001")], archivedParties:undefined,
      sales:[row("large","2026-12-04","123")] as Books["sales"], expenseProfiles:[]};
    expect(lotteryPriorityBalances(one,"2026-12-04")).toEqual({
      receivables:[{id:"large",name:"Large",type:"Seller",amountPaise:90071992547409930124n}], payables:[],
    });
  });
});
