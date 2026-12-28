import { correctPartyDay } from "./day-correction.ts";
import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate.ts';
import { saveExpenseSchedule } from "./expense-schedule.ts";
import { scheduledTds, paymentOptions } from "./organization-rules.ts";
import { savePartyOpening, saveExpenseOpening } from "./party-opening.ts";
import {
  createLotteryAccountingService,
  serialize,
} from "../../vendor/foundation-lottery/runtime/lottery-accounting-service.js";
import {
  createLotteryStore,
  decodeLottery,
  encodeLottery,
  type LotteryState,
} from "./domain-store.ts";
import { nativeLotteryInput, type LotteryInput } from "./protocol.ts";
import { finalizeSellerEntry } from './seller-finalize.ts';
import { compactWorkspace } from './workspace-history.ts';
export { lotteryInput, type LotteryInput } from "./protocol.ts";
export async function runLottery(
  state: unknown,
  input: LotteryInput,
  owner: string,
  clock = () => new Date(),
) {
  if (!nativeLotteryInput(input)) throw new Error("LOTTERY_INPUT_INVALID");
  const store = createLotteryStore(
    decodeLottery(state ?? {}) as LotteryState,
    clock,
  );
  const service = createLotteryAccountingService({
    prisma: store.client,
    now: clock,
    preserveCorrectionRates: input.method === "correctPartyDay",
  });
  if (input.method === 'getWorkspace' && input.payload.view === compactWorkspace) {
    const workspace = await store.client.$transaction(() =>
      service.getWorkspace({ organizationId: input.payload.organizationId }, { includeHistory: false }));
    return { result: { ...workspace, historyView: compactWorkspace, serviceCapabilities: { sellerAtomicSaveV1: true } }, state: encodeLottery(store.snapshot()), changes: store.changes() };
  }
  // Original cloud/device preference is honored by the copied local projection.
  const result = await store.client.$transaction(async () => {
    if (input.method === "correctPartyDay" && input.operationId) return correctPartyDay(store.client, service, input.payload, owner, input.operationId);
    if (
      input.method === "updateOrganizationPreferences" ||
      (input.method === "updateOrganizationTdsRate" &&
        input.payload.effectiveFrom !== undefined)
    ) {
      return saveOrganizationRules(store.client, input, owner);
    }
    if (isSellerTableMethod(input.method)) return executeSellerCommand(store, service, input, owner);
    if (input.method === "updateDailySellerDraft") await checkSellerDraftIdentity(store.client, input.payload);
    // lotteryInput allow-lists method names; retain the original receiver and both
    // arguments (the copied JavaScript service also accepts caller context).
    const result = await Reflect.apply(service[input.method as keyof typeof service], service, [input.payload, owner]);
    if (
      input.method === "createParty" ||
      input.method === "updatePartyProfile"
    ) {
      await savePartyOpening(store.client, result.id, input.payload, owner);
      return store.client.foundationAccountingParty.findUnique({
        where: { id: result.id },
      });
    }
    if (input.method === "createExpenseProfile" || input.method === "updateExpenseProfile") {
      await saveExpenseOpening(store.client, result.id, input.payload, owner);
      await saveExpenseSchedule(store.client, result.id, input.payload, owner);
      return store.client.foundationAccountingExpenseProfile.findUnique({ where: { id: result.id } });
    }
    return result;
  });
  return { result: serialize(input.method === "getWorkspace" ? { ...result, serviceCapabilities: { sellerAtomicSaveV1: true } } : result), state: encodeLottery(store.snapshot()), changes: store.changes() };
}

function checkedObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("SELLER_COMBINED_INVALID");
  return value as Record<string, unknown>;
}

function readCombinedSellerInput(payload: Record<string, unknown>) {
  if (Object.keys(payload).some(key => key !== "bill" && key !== "receipt")) throw new Error("SELLER_COMBINED_INVALID");
  const bill = checkedObject(payload.bill);
  const receipt = checkedObject(payload.receipt);
  if (Object.keys(receipt).some(key => !["bankChannel", "methodSplit", "totalAmountPaise"].includes(key)) ||
      typeof receipt.totalAmountPaise !== "string" || !/^[1-9]\d*$/u.test(receipt.totalAmountPaise) ||
      (receipt.bankChannel !== undefined && typeof receipt.bankChannel !== "string")) {
    throw new Error("SELLER_COMBINED_INVALID");
  }
  return { bill, receipt };
}

async function saveLotteryPayment(
  client: ReturnType<typeof createLotteryStore>["client"],
  service: ReturnType<typeof createLotteryAccountingService>,
  payload: Record<string, unknown>,
  owner: string,
) {
  if (payload.bankChannel) {
    if (typeof payload.bankChannel !== "string") throw new Error("INVALID_BANK_CHANNEL");
    const org = await client.foundationAccountingOrganization.findUnique({ where: { id: payload.organizationId } });
    if (!paymentOptions(org?.paymentOptions).bankChannels.includes(payload.bankChannel)) throw new Error("INVALID_BANK_CHANNEL");
  }
  const result = await service.recordPayment(payload, owner);
  if (payload.bankChannel) {
    await client.foundationLotteryPayment.update({ where: { id: result.payment.id }, data: { bankChannel: payload.bankChannel } });
    return { ...result, payment: { ...result.payment, bankChannel: payload.bankChannel } };
  }
  return result;
}

async function saveOrganizationRules(
  client: ReturnType<typeof createLotteryStore>["client"],
  input: LotteryInput,
  owner: string,
) {
  if (
    typeof input.payload.organizationId !== "string" ||
    !input.payload.organizationId.trim()
  )
    throw new Error("ORGANIZATION_NOT_FOUND");
  const organization = await client.foundationAccountingOrganization.findUnique(
    {
      where: { id: input.payload.organizationId },
    },
  );
  if (!organization) throw new Error("ORGANIZATION_NOT_FOUND");
  const data =
    input.method === "updateOrganizationPreferences"
      ? { paymentOptions: paymentOptions(input.payload.paymentOptions) }
      : scheduledTds(
          organization,
          input.payload.effectiveFrom,
          input.payload.tdsRateBps,
        );
  await client.foundationLotteryAuditEvent.create({
    data: {
      organizationId: organization.id,
      eventType: input.method,
      entityType: "ORGANIZATION",
      entityId: organization.id,
      actorAdminId: owner,
      metadata: { before: organization, change: data },
    },
  });
  return client.foundationAccountingOrganization.update({
    where: { id: organization.id },
    data,
  });
}

async function checkSellerDraftIdentity(client: ReturnType<typeof createLotteryStore>["client"], payload: Record<string, unknown>) {
  const saved = await client.foundationLotterySale.findUnique({where:{id:payload.saleId}});
  if (saved && (saved.organizationId !== payload.organizationId ||
    typeof payload.partyId === 'string' && saved.partyId !== payload.partyId ||
    typeof payload.occurredAt === 'string' && accountingBusinessDate(saved.occurredAt) !== accountingBusinessDate(payload.occurredAt))) {
    throw Object.assign(new Error('SELLER_DRAFT_IDENTITY_MISMATCH'), {code:'SELLER_DRAFT_IDENTITY_MISMATCH'});
  }
}

export function isSellerTableMethod(method:string) {
  return method==="recordPayment" || method==="finalizeDailySellerEntry" || method==="saveDailySellerWithReceipt";
}

// Shared by the ordinary command and the isolated table parity harness.
// Transaction ownership stays with the caller.
export async function executeSellerCommand(
  store:ReturnType<typeof createLotteryStore>,
  service:ReturnType<typeof createLotteryAccountingService>,
  input:LotteryInput,
  owner:string,
) {
  if (input.method === "recordPayment") return saveLotteryPayment(store.client, service, input.payload, owner);
  if (input.method === "finalizeDailySellerEntry" && input.operationId) {
    return finalizeSellerEntry(store.client, service, input.payload, { owner, operationId: input.operationId });
  }
  if (input.method === "saveDailySellerWithReceipt" && input.operationId) {
    const { bill, receipt } = readCombinedSellerInput(input.payload);
    const posted = await finalizeSellerEntry(store.client, service, bill, { owner, operationId: input.operationId });
    const payment = await saveLotteryPayment(store.client, service, {
      organizationId: bill.organizationId, partyId: bill.partyId, occurredAt: bill.occurredAt,
      direction: "RECEIPT", bankChannel: receipt.bankChannel,
      methodSplit: receipt.methodSplit, totalAmountPaise: receipt.totalAmountPaise,
    }, owner);
    return { ...posted, payment: payment.payment };
  }
  throw new Error("LOTTERY_INPUT_INVALID");
}
