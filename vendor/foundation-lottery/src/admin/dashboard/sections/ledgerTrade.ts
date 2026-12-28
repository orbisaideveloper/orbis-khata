import { type LotteryParty, type LotteryWorkspace } from "../../models/lotteryAccountingTypes";
import { inDateRange, type LedgerBook, type LedgerBookType, simpleDerivedBook, sumBigInt, throughDate, type LedgerTxn } from "./ledgerTypes";
import { formatPaise } from "../../models/lotteryAccountingMoney";
import { ledgerParties } from "./ledgerEvents";
import { lotteryOpening } from '../../../../../../src/lottery/opening-balance';
import { expenseProfileLabel } from "../../../../../../src/lottery/priority-balances";


function sellerSalesByParty(
  sellers: readonly LotteryParty[],
  sources: readonly (LotteryWorkspace["sales"] | LotteryWorkspace["draftSales"])[],
  from: string,
  to: string,
) {
  const rowsBySeller = new Map<string, Array<LotteryWorkspace["sales"][number] | LotteryWorkspace["draftSales"][number]>>();
  for (const seller of sellers) rowsBySeller.set(seller.id, []);
  if (!rowsBySeller.size) return rowsBySeller;
  // Visit posted and draft sources in caller order; retain source order inside each book.
  for (const source of sources) {
    for (const sale of source) {
      const rows = rowsBySeller.get(sale.partyId);
      if (rows && inDateRange(sale.occurredAt, from, to)) rows.push(sale);
    }
  }
  return rowsBySeller;
}

export function buildSaleLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "sale";
  if (subtype === "seller") {
    const sellers = workspace.parties.filter((party) => party.partyType === "SELLER");
    const rowsBySeller = sellerSalesByParty(sellers, [workspace.sales, workspace.draftSales], from, to);
    return sellers
      .map((party) => {
        const rows = rowsBySeller.get(party.id) ?? [];
        return simpleDerivedBook({
          id: `sale-${party.id}`,
          type,
          subtype,
          accountId: party.id,
          accountKind: "party",
          name: party.name,
          typeLabel: "Seller Sales",
          rows: rows.map((sale) => ({
            id: sale.id,
            occurredAt: sale.occurredAt,
            business: formatPaise(sale.grossSalesPaise),
            money: formatPaise(sale.netPayablePaise),
            balance: `${sale.netTickets} tickets`,
            detail: `${sale.status==="DRAFT"?"Draft · ":""}Gross ${formatPaise(sale.grossSalesPaise)} · Commission ${formatPaise(
              sale.commissionPaise,
            )} · TDS ${formatPaise(sale.tdsPaise)}`,
          })),
          summary: [
            ["Tickets", rows.reduce((total, sale) => total + sale.netTickets, 0).toString()],
            ["Gross", formatPaise(sumBigInt(rows.map((sale) => sale.grossSalesPaise)))],
            ["Net bills", formatPaise(sumBigInt(rows.map((sale) => sale.netPayablePaise)))],
          ],
        });
      });
  }
  return workspace.parties
    .filter((party) => party.partyType === "CUSTOMER")
    .map((party) => {
      const rows = workspace.customerBills.filter(
        (bill) =>
          bill.partyId === party.id && inDateRange(bill.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `customer-sale-${party.id}`,
        type,
        subtype,
        accountId: party.id,
        accountKind: "party",
        name: party.name,
        typeLabel: "Customer Sales",
        rows: rows.map((bill) => ({
          id: bill.id,
          occurredAt: bill.occurredAt,
          business: formatPaise(bill.amountPaise),
          money: "—",
          balance: `${bill.quantity} tickets`,
          detail: `Rate ${formatPaise(bill.unitRatePaise)} · ${bill.reference}`,
        })),
        summary: [
          ["Tickets", sumBigInt(rows.map((bill) => bill.quantity)).toString()],
          ["Gross", formatPaise(sumBigInt(rows.map((bill) => bill.amountPaise)))],
          ["Entries", rows.length.toString()],
        ],
      });
    });
}

export function buildPurchaseLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "purchase";
  return workspace.parties
    .filter(
      (party) =>
        party.partyType === "STOCKIST" ||
        party.partyType === "SERVICE_STOCKIST",
    )
    .map((party) => {
      const rows = workspace.stockistEntries.filter(
        (entry) =>
          entry.partyId === party.id &&
          inDateRange(entry.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `purchase-${party.id}`,
        type,
        subtype,
        accountId: party.id,
        accountKind: "party",
        name: party.name,
        typeLabel: "Purchase Ledger",
        rows: rows.map((entry) => ({
          id: entry.id,
          occurredAt: entry.occurredAt,
          business: formatPaise(entry.grossPurchasePaise),
          money: formatPaise(entry.netPayablePaise),
          balance: `${entry.netPurchaseQuantity} tickets`,
          detail: `Gross ${formatPaise(entry.grossPurchasePaise)} · Commission ${formatPaise(
            entry.commissionPaise,
          )} · TDS ${formatPaise(entry.tdsPaise)}`,
        })),
        summary: [
          ["Tickets", sumBigInt(rows.map((entry) => entry.netPurchaseQuantity)).toString()],
          ["Gross", formatPaise(sumBigInt(rows.map((entry) => entry.grossPurchasePaise)))],
          ["Net Payable", formatPaise(sumBigInt(rows.map((entry) => entry.netPayablePaise)))],
        ],
      });
    });
}

export function buildReturnLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "return";
  const sellerSide = subtype === "seller";
  const parties = ledgerParties(workspace, sellerSide);
  const sellerRows = sellerSide
    ? sellerSalesByParty(parties, [workspace.sales, workspace.draftSales], from, to)
    : undefined;
  return parties.map((party) => {
    const rows = sellerRows
      ? (sellerRows.get(party.id) ?? [])
          .map((sale) => ({
            id: sale.id,
            occurredAt: sale.occurredAt,
            quantity: String(sale.dispatchQuantity),
            returned: String(sale.returnQuantity),
            net: String(sale.netTickets),
            detail: `Morning ${sale.morningReturnQuantity} · Day ${sale.dayReturnQuantity} · Evening ${sale.eveningReturnQuantity}`,
          }))
      : workspace.stockistEntries
          .filter(
            (entry) =>
              entry.partyId === party.id &&
              inDateRange(entry.occurredAt, from, to),
          )
          .map((entry) => ({
            id: entry.id,
            occurredAt: entry.occurredAt,
            quantity: entry.purchaseQuantity,
            returned: entry.totalReturnQuantity,
            net: entry.netPurchaseQuantity,
            detail: `Morning ${entry.morningReturnQuantity} · Day ${entry.dayReturnQuantity} · Evening ${entry.eveningReturnQuantity}`,
          }));
    return simpleDerivedBook({
      id: `return-${subtype}-${party.id}`,
      type,
      subtype,
      accountId: party.id,
      accountKind: "party",
      name: party.name,
      typeLabel: sellerSide ? "Seller Return" : "Stockist Return",
      rows: rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt,
        business: `${row.quantity} issued`,
        money: `${row.returned} return`,
        balance: `${row.net} net`,
        detail: row.detail,
      })),
      summary: [
        ["Issued", sumBigInt(rows.map((row) => row.quantity)).toString()],
        ["Return", sumBigInt(rows.map((row) => row.returned)).toString()],
        ["Net", sumBigInt(rows.map((row) => row.net)).toString()],
      ],
    });
  });
}

function stockistTdsNote(entry: { tdsPaise: string; source?: string }, sellerSide: boolean) {
  if (sellerSide) return "";
  if (entry.source === "DAILY") return " · Recorded credit";
  return " · Legacy tax direction requires review";
}

function tdsLedgerSummary(sellerSide: boolean, tax: bigint, recordedCredit: bigint): LedgerBook["summary"] {
  if (sellerSide) return [
    ["TDS Generated", formatPaise(tax)],
    ["Deposited", "Not recorded"],
    ["Outstanding tax", "Not reconciled"],
  ];
  return [
    ["TDS Recorded Credit", formatPaise(recordedCredit)],
    ["Legacy TDS · review", formatPaise(tax - recordedCredit)],
    ["Claimed", "Not recorded"],
    ["Outstanding tax", "Not reconciled"],
  ];
}

export function buildCommissionOrTdsLedgerBooks(
  workspace: LotteryWorkspace,
  type: Extract<LedgerBookType, "commission" | "tds">,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const sellerSide = subtype === "seller";
  const parties = ledgerParties(workspace, sellerSide);
  // Seller TDS only considers posted sales; commission also includes working drafts.
  const sellerRows = sellerSide
    ? sellerSalesByParty(parties, type === "tds" ? [workspace.sales] : [workspace.sales, workspace.draftSales], from, to)
    : undefined;
  return parties.map((party) => {
    const entries = sellerRows
      ? sellerRows.get(party.id) ?? []
      : workspace.stockistEntries.filter(
          (entry) =>
            entry.partyId === party.id &&
            inDateRange(entry.occurredAt, from, to),
        );
    const gross = sumBigInt(entries.map((entry) => entry.commissionPaise));
    const tax = sumBigInt(entries.map((entry) => entry.tdsPaise));
    const recordedCredit = sumBigInt(entries.filter((entry) => "source" in entry && entry.source === "DAILY")
      .map((entry) => entry.tdsPaise));
    return simpleDerivedBook({
      id: `${type}-${subtype}-${party.id}`,
      type,
      subtype,
      accountId: party.id,
      accountKind: "party",
      name: party.name,
      typeLabel:
        type === "commission"
          ? sellerSide
            ? "Seller Commission"
            : "Stockist Commission"
          : sellerSide
            ? "Seller TDS Payable"
            : "Stockist TDS · credit / legacy review",
      rows: entries.map((entry) => ({
        id: entry.id,
        occurredAt: entry.occurredAt,
        business:
          type === "commission"
            ? formatPaise(entry.commissionPaise)
            : formatPaise(entry.tdsPaise),
        money:
          type === "commission" ? formatPaise(entry.tdsPaise) : "—",
        balance:
          type === "commission"
            ? formatPaise(
                BigInt(entry.commissionPaise) - BigInt(entry.tdsPaise),
              )
            : formatPaise(entry.tdsPaise),
        detail: `Gross commission ${formatPaise(
          entry.commissionPaise,
        )} · TDS ${formatPaise(entry.tdsPaise)}${stockistTdsNote(entry, sellerSide)}`,
      })),
      summary:
        type === "commission"
          ? [
              ["Gross Commission", formatPaise(gross)],
              ["TDS", formatPaise(tax)],
              ["Net Commission", formatPaise(gross - tax)],
            ]
          : tdsLedgerSummary(sellerSide, tax, recordedCredit),
    });
  });
}

export function buildExpenseLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "expense";
  return workspace.expenseProfiles
    .filter((profile) => profile.categoryId === subtype)
    .map((profile) => {
      const allBills = workspace.expenseBills.filter(
        (bill) => bill.profileId === profile.id && throughDate(bill.occurredAt, to),
      );
      const allPayments = workspace.expensePayments.filter(
        (payment) =>
          payment.profileId === profile.id && throughDate(payment.occurredAt, to),
      );
      const opening = lotteryOpening(profile, to);
      const events = [
        ...(opening !== 0n ? [{ id: `opening-${profile.id}`, occurredAt: profile.openingBalanceDate!, business: opening, money: 0n, detail: "Opening balance" }] : []),
        ...allBills.map((bill) => ({
          id: `bill-${bill.id}`,
          occurredAt: bill.occurredAt,
          business: BigInt(bill.amountPaise),
          money: 0n,
          detail: `Bill ${bill.reference}`,
        })),
        ...allPayments.map((payment) => ({
          id: `pay-${payment.id}`,
          occurredAt: payment.occurredAt,
          business: 0n,
          money: BigInt(payment.totalAmountPaise),
          detail: `Cash ${formatPaise(payment.cashPaise)} · Bank ${formatPaise(
            payment.bankPaise,
          )}`,
        })),
      ].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
      let balance = 0n;
      const transactions: LedgerTxn[] = [];
      for (const event of events) {
        balance += event.business - event.money;
        if (inDateRange(event.occurredAt, from, to)) {
          transactions.push({
            id: event.id,
            occurredAt: event.occurredAt,
            business: formatPaise(event.business),
            money: formatPaise(event.money),
            balance: formatPaise(balance),
            detail: event.detail,
          });
        }
      }
      const periodBills = allBills.filter((bill) =>
        inDateRange(bill.occurredAt, from, to),
      );
      const periodPayments = allPayments.filter((payment) =>
        inDateRange(payment.occurredAt, from, to),
      );
      return {
        id: profile.id,
        category: type,
        subtype,
        accountId: profile.id,
        accountKind: "expense",
        name: expenseProfileLabel(profile, workspace.expenseCategories),
        typeLabel: "Expense Ledger",
        summary: [
          ["Bills", formatPaise(sumBigInt(periodBills.map((bill) => bill.amountPaise)))],
          ["Paid", formatPaise(sumBigInt(periodPayments.map((p) => p.totalAmountPaise)))],
          ["Balance", formatPaise(balance)],
        ],
        transactions,
      };
    });
}
