import { lotteryOpening } from "../../../src/lottery/opening-balance.ts";
import {tdsRateOn} from "../../../src/lottery/organization-rules.ts";
import { paymentMethodBalance, nonnegativePwt } from "./accounting-money-balances.js";
import { projectRecurringExpenseBills } from "./accounting-expense-projection.js";
import { businessDateKey, businessDayRange } from "./accounting-business-date.js";
import {
  accountingError,
  analyzeLotterySummary,
  buildLotterySaleLedger,
  calculateLotterySale,
  stockSummary,
  summarizeLotteryAccounting,
  validatePayment,
} from "./lottery-accounting-core.js";
import { sha256Hex, randomUUID } from "./lottery-crypto.js";
import {
  normalizePartyEmail,
  normalizePartyPhone,
} from "./accounting-party-contact.js";
import {
  createAccountingCorrectionService,
  projectAccountingRows,
} from "./lottery-accounting-corrections.js";

const DEFAULT_TDS_RATE_BPS = 200;
const UNKNOWN_PARTY_NAME = "Unknown party";
const STOCKIST_MOVEMENT_TYPES = new Set(["RECEIPT", "STOCKIST_RETURN"]);
const PAYMENT_METHOD_FIELDS = [
  "cashPaise",
  "bankPaise",
  "upiPaise",
  "chequePaise",
  "pwtPaise",
];
const EXPENSE_SCHEDULE_TYPES = new Set(["ONE_TIME", "MONTHLY"]);
const SYSTEM_MONTHLY_EXPENSE_ACTOR = "SYSTEM_MONTHLY_EXPENSE";

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw accountingError("REQUIRED_FIELD", field);
  }
  return value.trim();
}

function optionalDate(value, field, fallback = new Date()) {
  const parsed = value ? new Date(value) : fallback;
  if (
    Number.isNaN(parsed.getTime()) ||
    (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      parsed.toISOString().slice(0, 10) !== value)
  ) throw accountingError("INVALID_DATE", field);
  return parsed;
}

function asBigInt(value) {
  return BigInt(value);
}

function inputBigInt(value, field) {
  try {
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isSafeInteger(value))
      return BigInt(value);
    if (typeof value === "string" && /^-?\d+$/.test(value))
      return BigInt(value);
  } catch {
    // The safe domain error below intentionally hides parser details.
  }
  throw accountingError("INVALID_INTEGER", field);
}

function nonNegativeInteger(value, field) {
  const parsed = inputBigInt(value, field);
  if (parsed < 0n) throw accountingError("NEGATIVE_VALUE", field);
  return parsed;
}

function percentageRate(value, field) {
  const parsed = nonNegativeInteger(value, field);
  if (parsed > 10_000n) throw accountingError("RATE_OUT_OF_RANGE", field);
  return Number(parsed);
}

function optionalMoney(value, field) {
  if (value === undefined || value === null || value === "") return 0n;
  return nonNegativeInteger(value, field);
}

function roundedPercentage(amount, rateBps) {
  return (amount * BigInt(rateBps) + 5_000n) / 10_000n;
}

function partyProfileFromInput(input) {
  return {
    ticketRatePaise: optionalMoney(input?.ticketRatePaise, "ticketRatePaise"),
  };
}

function partyProfileFromRow(party) {
  if (
    !party ||
    party.ticketRatePaise === null ||
    party.ticketRatePaise === undefined ||
    BigInt(party.ticketRatePaise) <= 0n
  ) {
    throw accountingError("PARTY_PROFILE_REQUIRED", "partyId");
  }
  return {
    ticketRatePaise: BigInt(party.ticketRatePaise),
  };
}

function financialYearStart(occurredAt) {
  const day = businessDateKey(occurredAt);
  const year = Number(day.slice(0, 4));
  return Number(day.slice(5, 7)) >= 4 ? year : year - 1;
}

function financialYearLabel(occurredAt) {
  const start = financialYearStart(occurredAt);
  return `FY${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

function financialYearRange(startYear) {
  const parsed = Number(startYear);
  if (!Number.isInteger(parsed) || parsed < 2000 || parsed > 9998) {
    throw accountingError("INVALID_FINANCIAL_YEAR", "financialYearStart");
  }
  return {
    label: `FY${String(parsed).slice(-2)}-${String(parsed + 1).slice(-2)}`,
    startsAt: new Date(`${parsed}-04-01T00:00:00.000+05:30`),
    endsAt: new Date(`${parsed + 1}-03-31T23:59:59.999+05:30`),
  };
}

function optionalReference(value) {
  if (value === undefined || value === null || value === "") return null;
  return requiredText(value, "reference");
}

function expenseScheduleType(value) {
  const scheduleType = String(value || "ONE_TIME").trim().toUpperCase();
  if (!EXPENSE_SCHEDULE_TYPES.has(scheduleType)) {
    throw accountingError("INVALID_EXPENSE_SCHEDULE", "scheduleType");
  }
  return scheduleType;
}

function businessMonthKey(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}`;
}

function recurringMonthKeys(startDate, throughDate) {
  const start = new Date(`${businessMonthKey(startDate)}-01T00:00:00.000Z`);
  const end = new Date(`${businessMonthKey(throughDate)}-01T00:00:00.000Z`);
  const months = [];
  for (
    const cursor = new Date(start);
    cursor <= end;
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  ) {
    months.push(cursor.toISOString().slice(0, 7));
  }
  return months;
}

function businessMonthStart(monthKey) {
  return new Date(`${monthKey}-01T00:00:00.000+05:30`);
}

function serialize(value) {
  return JSON.parse(
    JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item,
    ),
  );
}

function optionalSyncVersion(value, field = "expectedVersion") {
  if (value === undefined || value === null || value === "") return null;
  const parsed = inputBigInt(value, field);
  if (parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw accountingError("INVALID_INTEGER", field);
  }
  return Number(parsed);
}

function stockistRevisionExpectation(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 2 || !Object.hasOwn(value, "id") ||
      !Object.hasOwn(value, "version") ||
      (value.id !== null && (typeof value.id !== "string" || !value.id.trim() || value.id.length > 256)) ||
      !Number.isSafeInteger(value.version) || value.version < 0 ||
      (value.id === null && value.version !== 0)) {
    throw accountingError("INVALID_STOCKIST_REVISION", "expectedStockistRevision");
  }
  return value;
}

function assertStockistRevision(expected, entry) {
  if (expected && (expected.id !== (entry?.id ?? null) ||
      expected.version !== (entry?.correctionVersion ?? 0))) {
    throw accountingError("STOCKIST_CORRECTION_CONFLICT", "expectedStockistRevision");
  }
}

function sellerSyncMetadata(input) {
  const operationId =
    input?.operationId === undefined ||
    input?.operationId === null ||
    input?.operationId === ""
      ? null
      : requiredText(input.operationId, "operationId");
  if (operationId && operationId.length > 512) {
    throw accountingError("INVALID_SELLER_SYNC_OPERATION", "operationId");
  }
  const expectedVersion = optionalSyncVersion(input?.expectedVersion);
  if (operationId && expectedVersion === null) {
    throw accountingError("REQUIRED_FIELD", "expectedVersion");
  }
  return { operationId, expectedVersion };
}

function sellerSyncRequestHash(input, saleId = null) {
  const stable = {
    saleId,
    organizationId: input?.organizationId ?? null,
    partyId: input?.partyId ?? null,
    periodId: input?.periodId ?? null,
    occurredAt: input?.occurredAt ?? null,
    dispatchQuantity: input?.dispatchQuantity ?? null,
    morningReturnQuantity: input?.morningReturnQuantity ?? null,
    dayReturnQuantity: input?.dayReturnQuantity ?? null,
    eveningReturnQuantity: input?.eveningReturnQuantity ?? null,
    commissionPaise: input?.commissionPaise ?? null,
    expectedVersion: input?.expectedVersion ?? null,
  };
  return sha256Hex(JSON.stringify(stable));
}

function sellerDraftConflict(currentVersion) {
  const error = accountingError("SELLER_DRAFT_CONFLICT", "expectedVersion");
  error.currentVersion = Number(currentVersion || 0);
  return error;
}

async function replaySellerSyncOperation(
  client,
  { organizationId, operationId, requestHash },
) {
  if (!operationId) return null;
  const operation = await client.foundationLotterySellerSyncOperation.findFirst({
    where: { organizationId, operationId },
  });
  if (!operation) return null;
  if (operation.requestHash !== requestHash) {
    throw accountingError(
      "SELLER_SYNC_OPERATION_REUSED",
      "operationId",
    );
  }
  return operation.acknowledgement;
}

async function recordSellerSyncOperation(
  client,
  {
    organizationId,
    operationId,
    requestHash,
    expectedVersion,
    sale,
    actorAdminId,
    acknowledgement,
  },
) {
  if (!operationId) return;
  await client.foundationLotterySellerSyncOperation.create({
    data: {
      organizationId,
      operationId,
      saleId: sale.id,
      requestHash,
      expectedVersion,
      acknowledgedVersion: sale.syncVersion,
      acknowledgement,
      createdByAdminId: actorAdminId,
    },
  });
}

function isStockistMovement(movement) {
  return Boolean(
    movement.partyId && STOCKIST_MOVEMENT_TYPES.has(movement.movementType),
  );
}

function emptyLegacyStockistEntry(movement, key, partyName) {
  return {
    id: `legacy:${key}`,
    organizationId: movement.organizationId,
    partyId: movement.partyId,
    partyName,
    reference: movement.reference,
    purchaseQuantity: 0n,
    morningReturnQuantity: 0n,
    dayReturnQuantity: 0n,
    eveningReturnQuantity: 0n,
    totalReturnQuantity: 0n,
    netPurchaseQuantity: 0n,
    unitRatePaise: BigInt(movement.unitRatePaise || 0),
    grossPurchasePaise: 0n,
    commissionPaise: 0n,
    tdsRateBps: Number(movement.tdsRateBps || 0),
    tdsPaise: 0n,
    netPayablePaise: 0n,
    occurredAt: movement.occurredAt,
    source: "LEGACY",
  };
}

function legacyReturnField(returnSession) {
  if (returnSession === "MORNING") return "morningReturnQuantity";
  if (returnSession === "EVENING") return "eveningReturnQuantity";
  return "dayReturnQuantity";
}

function addLegacyMovement(entry, movement) {
  const quantity = BigInt(movement.quantity);
  const multiplier = movement.movementType === "RECEIPT" ? 1n : -1n;
  if (multiplier === 1n) entry.purchaseQuantity += quantity;
  else {
    entry[legacyReturnField(movement.returnSession)] += quantity;
    entry.totalReturnQuantity += quantity;
  }
  entry.grossPurchasePaise +=
    multiplier * BigInt(movement.grossPurchasePaise || 0);
  entry.commissionPaise += multiplier * BigInt(movement.commissionPaise || 0);
  entry.tdsPaise += multiplier * BigInt(movement.tdsPaise || 0);
  entry.netPayablePaise += multiplier * BigInt(movement.netPayablePaise || 0);
  entry.netPurchaseQuantity =
    entry.purchaseQuantity - entry.totalReturnQuantity;
}

function normalizeLegacyMoney(entry) {
  if (entry.commissionPaise < 0n) entry.commissionPaise = 0n;
  if (entry.tdsPaise < 0n) entry.tdsPaise = 0n;
  return entry;
}

function clearanceScopeForStockMovement(movement) {
  if (movement.movementType === "DISPATCH" || movement.movementType === "RETURN") {
    return "SELLER";
  }
  if (
    movement.movementType === "RECEIPT" ||
    movement.movementType === "STOCKIST_RETURN"
  ) {
    return "STOCKIST";
  }
  return "ALL";
}

function rowWasCleared(clearances, row, scope) {
  const rowChangedAt = new Date(row.updatedAt || row.createdAt || 0);
  return clearances.some((clearance) => {
    if (businessDateKey(clearance.occurredAt) !== businessDateKey(row.occurredAt)) {
      return false;
    }
    if (clearance.scope !== "ALL" && clearance.scope !== scope) return false;
    return rowChangedAt <= new Date(clearance.createdAt);
  });
}

function visibleAfterClearances(clearances, rows, scope) {
  return rows.filter((row) => !rowWasCleared(clearances, row, scope));
}

import { createAccountingVoidService, wasVoided, voidedExpenseMonths } from "./accounting-transaction-voids.js";

function createLotteryAccountingService({ prisma, now = () => new Date(), preserveCorrectionRates = false }) {
  if (!prisma) throw new Error("A Prisma client is required.");
  const accountingCorrectionService = createAccountingCorrectionService({ prisma });
  const accountingVoidService = createAccountingVoidService({ prisma });

  async function listOrganizations() {
    const organizations =
      await prisma.foundationAccountingOrganization.findMany({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
      });
    return serialize(organizations);
  }

  async function ensureParty(client, organizationId, partyId) {
    const party = await client.foundationAccountingParty.findFirst({
      where: { id: partyId, organizationId, status: "ACTIVE" },
    });
    if (!party) throw accountingError("PARTY_NOT_FOUND", "partyId");
    return party;
  }

  async function ensureOrganization(client, organizationId) {
    const organization =
      await client.foundationAccountingOrganization.findFirst({
        where: { id: organizationId, status: "ACTIVE" },
      });
    if (!organization) {
      throw accountingError("ORGANIZATION_NOT_FOUND", "organizationId");
    }
    return organization;
  }

  async function ensureSellerParty(client, organizationId, partyId) {
    const party = await ensureParty(client, organizationId, partyId);
    if (party.partyType !== "SELLER") {
      throw accountingError("INVALID_SALE_PARTY", "partyId");
    }
    return party;
  }

  async function nextReference(
    client,
    { organizationId, occurredAt, documentType, reference },
  ) {
    const suppliedReference = optionalReference(reference);
    if (suppliedReference) return suppliedReference;
    const financialYear = financialYearLabel(occurredAt);
    const sequence = await client.foundationLotteryDocumentSequence.upsert({
      where: {
        organizationId_financialYear_documentType: {
          organizationId,
          financialYear,
          documentType,
        },
      },
      create: {
        organizationId,
        financialYear,
        documentType,
        nextValue: 2,
      },
      update: { nextValue: { increment: 1 } },
    });
    const number = Number(sequence.nextValue) - 1;
    return `${documentType}-${financialYear}-${String(number).padStart(4, "0")}`;
  }

  function postingContext(input) {
    return {
      organizationId: requiredText(input?.organizationId, "organizationId"),
      partyId: requiredText(input?.partyId, "partyId"),
      reference: optionalReference(input?.reference),
      occurredAt: optionalDate(input?.occurredAt, "occurredAt", now()),
      periodId: input?.periodId || null,
    };
  }

  function stockPostingContext(input) {
    return {
      organizationId: requiredText(input?.organizationId, "organizationId"),
      occurredAt: optionalDate(input?.occurredAt, "occurredAt", now()),
      reference: optionalReference(input?.reference),
    };
  }

  function saleCalculation(party, organization, input, storedDraft) {
    // Only the atomic day command opts in. correctPostedSale copied these
    // terms from the posted source, never from the replacement payload.
    if (preserveCorrectionRates && storedDraft?.correctionOfSaleId) {
      return calculateLotterySale({
        ...input,
        ticketRatePaise: storedDraft.ticketRatePaise,
        tdsRateBps: storedDraft.tdsRateBps,
      });
    }
    const profile = partyProfileFromRow(party);
    return calculateLotterySale({
      ...input,
      ticketRatePaise: profile.ticketRatePaise,
      tdsRateBps: percentageRate(
        tdsRateOn(organization, businessDateKey(input?.occurredAt || now())),
        "tdsRateBps",
      ),
    });
  }

  function effectiveStockistEntries(stockMovements, stockistEntries, parties) {
    const partyNames = new Map(parties.map((party) => [party.id, party.name]));
    const dailyKeys = new Set(
      stockistEntries.map(
        (entry) => `${entry.partyId}:${businessDateKey(entry.occurredAt)}`,
      ),
    );
    const legacy = new Map();
    for (const movement of stockMovements) {
      if (!isStockistMovement(movement)) continue;
      const day = businessDateKey(movement.occurredAt);
      const key = `${movement.partyId}:${day}`;
      if (dailyKeys.has(key)) continue;
      const entry =
        legacy.get(key) ||
        emptyLegacyStockistEntry(
          movement,
          key,
          partyNames.get(movement.partyId) || "Unknown stockist",
        );
      addLegacyMovement(entry, movement);
      legacy.set(key, entry);
    }
    return [
      ...stockistEntries.filter((entry) => !entry.voided).map((entry) => ({
        ...entry,
        partyName: partyNames.get(entry.partyId) || "Unknown stockist",
        source: "DAILY",
      })),
      ...[...legacy.values()].map(normalizeLegacyMoney),
    ];
  }

  async function createOrganization(input, actorAdminId) {
    const name = requiredText(input?.name, "name");
    return prisma.$transaction(async (client) => {
      const organization = await client.foundationAccountingOrganization.create(
        {
          data: {
            name,
            tdsRateBps: DEFAULT_TDS_RATE_BPS,
            status: "ACTIVE",
          },
        },
      );
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId: organization.id,
          eventType: "ORGANIZATION_CREATED",
          entityType: "ORGANIZATION",
          entityId: organization.id,
          actorAdminId,
          metadata: { name },
        },
      });
      return serialize(organization);
    });
  }

  async function createParty(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const name = requiredText(input?.name, "name");
    const partyType = requiredText(input?.partyType, "partyType").toUpperCase();
    if (
      !new Set(["STOCKIST", "SERVICE_STOCKIST", "SELLER", "CUSTOMER"]).has(
        partyType,
      )
    ) {
      throw accountingError("INVALID_PARTY_TYPE", "partyType");
    }
    const profile = partyProfileFromInput(input);
    const email = input.email?.trim() || null;
    const phone = input.phone?.trim() || null;
    return prisma.$transaction(async (client) => {
      const party = await client.foundationAccountingParty.create({
        data: {
          organizationId,
          name,
          partyType,
          email,
          emailNormalized: normalizePartyEmail(email),
          phone,
          phoneNormalized: normalizePartyPhone(phone),
          uniqueCode: randomUUID(),
          ticketRatePaise: profile.ticketRatePaise,
          commissionRateBps: 0,
          tdsRateBps: 0,
          status: "ACTIVE",
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "PARTY_CREATED",
          entityType: "PARTY",
          entityId: party.id,
          actorAdminId,
          metadata: {
            partyType,
            ticketRatePaise: profile.ticketRatePaise.toString(),
          },
        },
      });
      return serialize(party);
    });
  }

  async function updatePartyProfile(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const partyId = requiredText(input?.partyId, "partyId");
    const profile = partyProfileFromInput(input);
    const email = input.email?.trim() || null;
    const phone = input.phone?.trim() || null;
    return prisma.$transaction(async (client) => {
      const party = await ensureParty(client, organizationId, partyId);
      const name = input?.name === undefined ? party.name : requiredText(input.name, "name");
      const updated = await client.foundationAccountingParty.update({
        where: { id: party.id },
        data: {
          name,
          email,
          emailNormalized: normalizePartyEmail(email),
          phone,
          phoneNormalized: normalizePartyPhone(phone),
          ticketRatePaise: profile.ticketRatePaise,
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "PARTY_PROFILE_UPDATED",
          entityType: "PARTY",
          entityId: party.id,
          actorAdminId,
          metadata: {
            name,
            email,
            phone,
            ticketRatePaise: profile.ticketRatePaise.toString(),
          },
        },
      });
      return serialize(updated);
    });
  }

  async function setPartyActive(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const partyId = requiredText(input?.partyId, "partyId");
    if (typeof input.active !== "boolean") throw accountingError("INVALID_PARTY_STATUS", "active");
    const status = input.active ? "ACTIVE" : "ARCHIVED";
    return prisma.$transaction(async (client) => {
      await ensureOrganization(client, organizationId);
      const party = await client.foundationAccountingParty.findFirst({ where: { id: partyId, organizationId } });
      if (!party || !["ACTIVE", "ARCHIVED"].includes(party.status)) throw accountingError("PARTY_NOT_FOUND", "partyId");
      if (party.status === status) return { id: partyId, status };
      await client.foundationAccountingParty.update({ where: { id: partyId }, data: { status } });
      await client.foundationLotteryAuditEvent.create({ data: {
        organizationId, actorAdminId, eventType: input.active ? "PARTY_REACTIVATED" : "PARTY_ARCHIVED",
        entityType: "PARTY", entityId: partyId, metadata: { before: party.status, status },
      } });
      return { id: partyId, status };
    });
  }

  async function updateOrganizationTdsRate(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const tdsRateBps = percentageRate(input?.tdsRateBps, "tdsRateBps");
    return prisma.$transaction(async (client) => {
      const organization = await ensureOrganization(client, organizationId);
      const updated = await client.foundationAccountingOrganization.update({
        where: { id: organization.id },
        data: { tdsRateBps },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "GLOBAL_TDS_RATE_UPDATED",
          entityType: "ORGANIZATION",
          entityId: organization.id,
          actorAdminId,
          metadata: { tdsRateBps },
        },
      });
      return serialize(updated);
    });
  }

  async function updateUserLedgerStorage(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const userLedgerStorage = requiredText(
      input?.userLedgerStorage,
      "userLedgerStorage",
    ).toUpperCase();
    if (!new Set(["CLOUD", "DEVICE"]).has(userLedgerStorage)) {
      throw accountingError("INVALID_USER_LEDGER_STORAGE", "userLedgerStorage");
    }
    return prisma.$transaction(async (client) => {
      const organization = await ensureOrganization(client, organizationId);
      const updated = await client.foundationAccountingOrganization.update({
        where: { id: organization.id },
        data: { userLedgerStorage },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "USER_LEDGER_STORAGE_UPDATED",
          entityType: "ORGANIZATION",
          entityId: organization.id,
          actorAdminId,
          metadata: { userLedgerStorage },
        },
      });
      return serialize(updated);
    });
  }


  async function ensureExpenseCategory(client, organizationId, categoryId) {
    const category = await client.foundationAccountingExpenseCategory.findFirst({
      where: { id: categoryId, organizationId, status: "ACTIVE" },
    });
    if (!category) throw accountingError("EXPENSE_CATEGORY_NOT_FOUND", "categoryId");
    return category;
  }

  async function ensureExpenseProfile(client, organizationId, profileId) {
    const profile = await client.foundationAccountingExpenseProfile.findFirst({
      where: { id: profileId, organizationId, status: "ACTIVE" },
    });
    if (!profile) throw accountingError("EXPENSE_PROFILE_NOT_FOUND", "profileId");
    return profile;
  }

  async function ensureCustomerParty(client, organizationId, partyId) {
    const party = await ensureParty(client, organizationId, partyId);
    if (party.partyType !== "CUSTOMER") {
      throw accountingError("INVALID_CUSTOMER_PARTY", "partyId");
    }
    return party;
  }

  function expenseCategoryAuditData(
    organizationId,
    eventType,
    categoryId,
    actorAdminId,
    name,
  ) {
    return {
      organizationId,
      eventType,
      entityType: "EXPENSE_CATEGORY",
      entityId: categoryId,
      actorAdminId,
      metadata: { name },
    };
  }

  async function recordExpenseProfileAudit(
    client,
    eventType,
    organizationId,
    profileId,
    actorAdminId,
    categoryId,
    name,
    usualAmountPaise,
    scheduleType,
    recurringStartsAt,
  ) {
    await client.foundationLotteryAuditEvent.create({
      data: {
        organizationId,
        eventType,
        entityType: "EXPENSE_PROFILE",
        entityId: profileId,
        actorAdminId,
        metadata: {
          categoryId,
          name,
          usualAmountPaise: usualAmountPaise.toString(),
          scheduleType,
          recurringStartsAt: recurringStartsAt?.toISOString() || null,
        },
      },
    });
  }

  async function createExpenseCategory(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const name = requiredText(input?.name, "name");
    return prisma.$transaction(async (client) => {
      await ensureOrganization(client, organizationId);
      const existing = await client.foundationAccountingExpenseCategory.findMany({where:{organizationId,status:"ACTIVE"}});
      if(existing.some(row=>row.name.normalize("NFKC").trim().toLowerCase()===name.normalize("NFKC").trim().toLowerCase()))throw accountingError("EXPENSE_CATEGORY_ALREADY_EXISTS","name");
      const category = await client.foundationAccountingExpenseCategory.create({
        data: { organizationId, name, status: "ACTIVE" },
      });
      await client.foundationLotteryAuditEvent.create({ data: expenseCategoryAuditData(organizationId, "EXPENSE_CATEGORY_CREATED", category.id, actorAdminId, name) });
      return serialize(category);
    });
  }

  async function updateExpenseCategory(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const categoryId = requiredText(input?.categoryId, "categoryId");
    const name = requiredText(input?.name, "name");
    return prisma.$transaction(async (client) => {
      const category = await ensureExpenseCategory(client, organizationId, categoryId);
      const existing=await client.foundationAccountingExpenseCategory.findMany({where:{organizationId,status:"ACTIVE"}});
      if(existing.some(row=>row.id!==categoryId&&row.name.normalize("NFKC").trim().toLowerCase()===name.normalize("NFKC").trim().toLowerCase()))throw accountingError("EXPENSE_CATEGORY_ALREADY_EXISTS","name");
      const updated = await client.foundationAccountingExpenseCategory.update({
        where: { id: category.id },
        data: { name },
      });
      await client.foundationLotteryAuditEvent.create({ data: expenseCategoryAuditData(organizationId, "EXPENSE_CATEGORY_UPDATED", category.id, actorAdminId, name) });
      return serialize(updated);
    });
  }

  function expenseProfileFields(input) {
    return {
      organizationId: requiredText(input?.organizationId, "organizationId"),
      categoryId: requiredText(input?.categoryId, "categoryId"),
      name: requiredText(input?.name, "name"),
      usualAmountPaise: optionalMoney(
        input?.usualAmountPaise,
        "usualAmountPaise",
      ),
      scheduleType: expenseScheduleType(input?.scheduleType),
    };
  }

  async function deleteExpenseCategory(input, actorAdminId) {
    const organizationId=requiredText(input?.organizationId,"organizationId"), categoryId=requiredText(input?.categoryId,"categoryId");
    return prisma.$transaction(async client=>{
      await ensureExpenseCategory(client,organizationId,categoryId);
      if(await client.foundationAccountingExpenseProfile.count({where:{organizationId,categoryId}})) throw accountingError("EXPENSE_CATEGORY_IN_USE","categoryId");
      const result=await client.foundationAccountingExpenseCategory.update({where:{id:categoryId},data:{status:"ARCHIVED"}});
      await client.foundationLotteryAuditEvent.create({data:{organizationId,eventType:"EXPENSE_CATEGORY_ARCHIVED",entityType:"EXPENSE_CATEGORY",entityId:categoryId,actorAdminId,metadata:{categoryId}}});
      return serialize(result);
    });
  }

  async function createExpenseProfile(input, actorAdminId) {
    const {
      organizationId,
      categoryId,
      name,
      usualAmountPaise,
      scheduleType,
    } = expenseProfileFields(input);
    const recurringStartsAt = scheduleType === "MONTHLY" ? now() : null;
    return prisma.$transaction(async (client) => {
      await ensureExpenseCategory(client, organizationId, categoryId);
      const profile = await client.foundationAccountingExpenseProfile.create({
        data: {
          organizationId,
          categoryId,
          name,
          usualAmountPaise,
          scheduleType,
          recurringStartsAt,
          note: input?.note?.trim() || null,
          status: "ACTIVE",
        },
      });
      await recordExpenseProfileAudit(
        client,
        "EXPENSE_PROFILE_CREATED",
        organizationId,
        profile.id,
        actorAdminId,
        categoryId,
        name,
        usualAmountPaise,
        scheduleType,
        recurringStartsAt,
      );
      return serialize(profile);
    });
  }

  async function updateExpenseProfile(input, actorAdminId) {
    const profileId = requiredText(input?.profileId, "profileId");
    const {
      organizationId,
      categoryId,
      name,
      usualAmountPaise,
      scheduleType,
    } = expenseProfileFields(input);
    return prisma.$transaction(async (client) => {
      const profile = await ensureExpenseProfile(
        client,
        organizationId,
        profileId,
      );
      await ensureExpenseCategory(client, organizationId, categoryId);
      // Freeze every elapsed month at its previous rate before changing the profile.
      // Existing posted bills remain the authoritative historical amounts.
      await ensureRecurringExpenseBillsThrough(client, organizationId, now(), profile.id);
      const recurringStartsAt =
        scheduleType === "MONTHLY"
          ? profile.scheduleType === "MONTHLY" && profile.recurringStartsAt &&
            !(BigInt(profile.usualAmountPaise) === 0n && usualAmountPaise > 0n)
            ? profile.recurringStartsAt
            : now()
          : null;
      const updated = await client.foundationAccountingExpenseProfile.update({
        where: { id: profile.id },
        data: {
          categoryId,
          name,
          usualAmountPaise,
          scheduleType,
          recurringStartsAt,
          note: input?.note?.trim() || null,
        },
      });
      await recordExpenseProfileAudit(
        client,
        "EXPENSE_PROFILE_UPDATED",
        organizationId,
        profile.id,
        actorAdminId,
        categoryId,
        name,
        usualAmountPaise,
        scheduleType,
        recurringStartsAt,
      );
      return serialize(updated);
    });
  }

  async function createExpenseBillPosting(
    client,
    {
      organizationId,
      profileId,
      amountPaise,
      occurredAt,
      actorAdminId,
      suppliedReference = null,
      billingMonth = null,
    },
  ) {
    const reference = await nextReference(client, {
      organizationId,
      occurredAt,
      documentType: "EXB",
      reference: suppliedReference,
    });
    const bill = await client.foundationAccountingExpenseBill.create({
      data: {
        organizationId,
        profileId,
        amountPaise,
        reference,
        billingMonth,
        occurredAt,
        createdByAdminId: actorAdminId,
      },
    });
    await client.foundationLotteryLedgerEntry.createMany({
      data: [
        {
          organizationId,
          transactionId: bill.id,
          sourceType: "ACCOUNTING_EXPENSE_BILL",
          sourceId: bill.id,
          lineNumber: 1,
          accountCode: "OPERATING_EXPENSE",
          side: "DEBIT",
          amountPaise,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
        {
          organizationId,
          transactionId: bill.id,
          sourceType: "ACCOUNTING_EXPENSE_BILL",
          sourceId: bill.id,
          lineNumber: 2,
          accountCode: "EXPENSE_PAYABLE",
          side: "CREDIT",
          amountPaise,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
      ],
    });
    await client.foundationLotteryAuditEvent.create({
      data: {
        organizationId,
        eventType:
          billingMonth === null
            ? "EXPENSE_BILL_RECORDED"
            : "MONTHLY_EXPENSE_BILL_GENERATED",
        entityType: "EXPENSE_BILL",
        entityId: bill.id,
        actorAdminId,
        metadata: {
          profileId,
          reference,
          amountPaise: amountPaise.toString(),
          billingMonth,
        },
      },
    });
    return bill;
  }

  async function ensureRecurringProfileBills(
    client,
    organizationId,
    profile,
    throughDate,
    existing,
  ) {
    if (
      !profile.recurringStartsAt || BigInt(profile.usualAmountPaise) <= 0n ||
      businessDateKey(profile.recurringStartsAt) > businessDateKey(throughDate)
    ) {
      return;
    }
    for (const billingMonth of recurringMonthKeys(
      profile.recurringStartsAt,
      throughDate,
    )) {
      const key = `${profile.id}:${billingMonth}`;
      if (existing.has(key)) continue;
      try {
        await createExpenseBillPosting(client, {
          organizationId,
          profileId: profile.id,
          amountPaise: BigInt(profile.usualAmountPaise),
          occurredAt: new Date(Math.max(
            businessMonthStart(billingMonth).getTime(),
            businessDayRange(profile.recurringStartsAt).startsAt.getTime(),
          )),
          actorAdminId: SYSTEM_MONTHLY_EXPENSE_ACTOR,
          billingMonth,
        });
        existing.add(key);
      } catch (error) {
        if (error?.code !== "P2002") throw error;
      }
    }
  }

  async function ensureRecurringExpenseBillsThrough(
    client,
    organizationId,
    throughDate,
    profileId = null,
  ) {
    const profiles = await client.foundationAccountingExpenseProfile.findMany({
      where: {
        organizationId,
        status: "ACTIVE",
        scheduleType: "MONTHLY",
        ...(profileId ? { id: profileId } : {}),
      },
    });
    if (!profiles.length) return;

    const profileIds = profiles.map((profile) => profile.id);
    const existingBills = await client.foundationAccountingExpenseBill.findMany({
      where: {
        organizationId,
        profileId: { in: profileIds },
        billingMonth: { not: null },
      },
    });
    const existing = new Set(
      existingBills.map((bill) => `${bill.profileId}:${bill.billingMonth}`),
    );

    for (const profile of profiles) {
      if (profile.schedule) continue;
      await ensureRecurringProfileBills(
        client,
        organizationId,
        profile,
        throughDate,
        existing,
      );
    }
  }

  async function recordExpenseBill(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const profileId = requiredText(input?.profileId, "profileId");
    const amountPaise = nonNegativeInteger(input?.amountPaise, "amountPaise");
    if (amountPaise === 0n) {
      throw accountingError("INVALID_PAYMENT", "amountPaise");
    }
    const [occurredAt, suppliedReference] = [
      optionalDate(input?.occurredAt, "occurredAt", now()),
      optionalReference(input?.reference),
    ];
    return prisma.$transaction(async (client) => {
      const profile = await ensureExpenseProfile(client, organizationId, profileId);
      if (profile.schedule) throw accountingError("SCHEDULED_EXPENSE_AUTOMATIC", "profileId");
      const bill = await createExpenseBillPosting(client, {
        organizationId,
        profileId,
        amountPaise,
        occurredAt,
        actorAdminId,
        suppliedReference,
      });
      return serialize(bill);
    });
  }

  function paymentDateFilter(value, occurredAt) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? { lt: businessDayRange(occurredAt).endsAt } : { lte: occurredAt };
  }

  async function effectivePaymentBooks(client, organizationId, occurredAtFilter) {
    const [payments, expensePayments, corrections, clearances] = await Promise.all([
      client.foundationLotteryPayment.findMany({ where: {
        organizationId, status: "POSTED", ...(occurredAtFilter ? { occurredAt: occurredAtFilter } : {}),
      } }),
      client.foundationAccountingExpensePayment.findMany({ where: {
        organizationId, ...(occurredAtFilter ? { occurredAt: occurredAtFilter } : {}),
      } }),
      client.foundationAccountingCorrection.findMany({ where: { organizationId } }),
      client.foundationLotteryEntryClearance.findMany({ where: { organizationId } }),
    ]);
    return {
      payments: visibleAfterClearances(clearances, projectAccountingRows(payments, corrections, "PAYMENT"), "PAYMENT"),
      expensePayments: projectAccountingRows(expensePayments, corrections, "EXPENSE_PAYMENT"),
      corrections,
    };
  }

  async function recordExpensePayment(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const profileId = requiredText(input?.profileId, "profileId");
    const totalAmountPaise = nonNegativeInteger(
      input?.totalAmountPaise,
      "totalAmountPaise",
    );
    const cashPaise = optionalMoney(input?.cashPaise, "cashPaise");
    const bankPaise = optionalMoney(input?.bankPaise, "bankPaise");
    if (
      totalAmountPaise === 0n ||
      cashPaise + bankPaise !== totalAmountPaise
    ) {
      throw accountingError("PAYMENT_SPLIT_MISMATCH", "totalAmountPaise");
    }
    const occurredAt = optionalDate(input?.occurredAt, "occurredAt", now());
    const suppliedReference = optionalReference(input?.reference);
    return prisma.$transaction(async (client) => {
      const expenseProfile = await ensureExpenseProfile(client, organizationId, profileId);
      await ensureRecurringExpenseBillsThrough(
        client,
        organizationId,
        occurredAt,
      );
      const occurredAtFilter = paymentDateFilter(input?.occurredAt, occurredAt);
      const [rawBills, books] = await Promise.all([
        client.foundationAccountingExpenseBill.findMany({ where: {
          organizationId, profileId, occurredAt: occurredAtFilter,
        } }),
        effectivePaymentBooks(client, organizationId, occurredAtFilter),
      ]);
      const bills = projectRecurringExpenseBills([expenseProfile], projectAccountingRows(rawBills, books.corrections, "EXPENSE_BILL"), businessDateKey(occurredAt));
      const billed = bills.reduce((total, bill) => total + BigInt(bill.amountPaise), 0n);
      const alreadyPaid = books.expensePayments.filter((payment) => payment.profileId === profileId)
        .reduce((total, payment) => total + BigInt(payment.totalAmountPaise), 0n);
      if (totalAmountPaise > lotteryOpening(expenseProfile, businessDateKey(occurredAt)) + billed - alreadyPaid) {
        throw accountingError("INVALID_PAYMENT", "totalAmountPaise");
      }
      const reference = await nextReference(client, {
        organizationId,
        occurredAt,
        documentType: "EXP",
        reference: suppliedReference,
      });
      const payment = await client.foundationAccountingExpensePayment.create({
        data: {
          organizationId,
          profileId,
          totalAmountPaise,
          cashPaise,
          bankPaise,
          reference,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
      });
      const methodEntries = [
        ["PAYMENT_CASH", cashPaise],
        ["PAYMENT_BANK", bankPaise],
      ]
        .filter(([, amount]) => amount > 0n)
        .map(([accountCode, amount], index) => ({
          organizationId,
          transactionId: payment.id,
          sourceType: "ACCOUNTING_EXPENSE_PAYMENT",
          sourceId: payment.id,
          lineNumber: index + 1,
          accountCode,
          side: "CREDIT",
          amountPaise: amount,
          occurredAt,
          createdByAdminId: actorAdminId,
        }));
      await client.foundationLotteryLedgerEntry.createMany({
        data: [
          ...methodEntries,
          {
            organizationId,
            transactionId: payment.id,
            sourceType: "ACCOUNTING_EXPENSE_PAYMENT",
            sourceId: payment.id,
            lineNumber: methodEntries.length + 1,
            accountCode: "EXPENSE_PAYABLE",
            side: "DEBIT",
            amountPaise: totalAmountPaise,
            occurredAt,
            createdByAdminId: actorAdminId,
          },
        ],
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "EXPENSE_PAYMENT_RECORDED",
          entityType: "EXPENSE_PAYMENT",
          entityId: payment.id,
          actorAdminId,
          metadata: {
            profileId,
            reference,
            totalAmountPaise: totalAmountPaise.toString(),
          },
        },
      });
      return serialize(payment);
    });
  }

  async function recordCustomerBill(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const partyId = requiredText(input?.partyId, "partyId");
    const quantity = nonNegativeInteger(input?.quantity, "quantity");
    const unitRatePaise = nonNegativeInteger(
      input?.unitRatePaise,
      "unitRatePaise",
    );
    const receivedPaise = optionalMoney(input?.receivedPaise, "receivedPaise");
    if (quantity === 0n || unitRatePaise === 0n) {
      throw accountingError("INVALID_SALE_QUANTITY", "quantity");
    }
    const amountPaise = quantity * unitRatePaise;
    if (receivedPaise > amountPaise) {
      throw accountingError("INVALID_PAYMENT", "receivedPaise");
    }
    const occurredAt = optionalDate(input?.occurredAt, "occurredAt", now());
    const suppliedReference = optionalReference(input?.reference);
    return prisma.$transaction(async (client) => {
      const party = await ensureCustomerParty(client, organizationId, partyId);
      const reference = await nextReference(client, {
        organizationId,
        occurredAt,
        documentType: "CUS",
        reference: suppliedReference,
      });
      const bill = await client.foundationAccountingCustomerBill.create({
        data: {
          organizationId,
          partyId,
          quantity,
          unitRatePaise,
          amountPaise,
          reference,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
      });
      await client.foundationLotteryStockMovement.create({
        data: {
          organizationId,
          partyId,
          movementType: "DISPATCH",
          quantity,
          unitRatePaise,
          grossPurchasePaise: 0n,
          commissionPaise: 0n,
          tdsRateBps: 0,
          tdsPaise: 0n,
          netPayablePaise: 0n,
          reference,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
      });
      await client.foundationLotteryLedgerEntry.createMany({
        data: [
          {
            organizationId,
            transactionId: bill.id,
            sourceType: "ACCOUNTING_CUSTOMER_BILL",
            sourceId: bill.id,
            lineNumber: 1,
            accountCode: "PARTY_RECEIVABLE",
            side: "DEBIT",
            amountPaise,
            occurredAt,
            createdByAdminId: actorAdminId,
          },
          {
            organizationId,
            transactionId: bill.id,
            sourceType: "ACCOUNTING_CUSTOMER_BILL",
            sourceId: bill.id,
            lineNumber: 2,
            accountCode: "LOTTERY_SALES",
            side: "CREDIT",
            amountPaise,
            occurredAt,
            createdByAdminId: actorAdminId,
          },
        ],
      });

      let payment = null;
      if (receivedPaise > 0n) {
        const paymentReference = await nextReference(client, {
          organizationId,
          occurredAt,
          documentType: "PAY",
        });
        const methodSplit = {
          cashPaise: receivedPaise.toString(),
          bankPaise: "0",
          upiPaise: "0",
          chequePaise: "0",
          pwtPaise: "0",
        };
        payment = await client.foundationLotteryPayment.create({
          data: {
            organizationId,
            partyId: party.id,
            periodId: null,
            direction: "RECEIPT",
            totalAmountPaise: receivedPaise,
            methodSplit,
            reference: paymentReference,
            occurredAt,
            status: "POSTED",
            createdByAdminId: actorAdminId,
          },
        });
        await client.foundationLotteryLedgerEntry.createMany({
          data: [
            {
              organizationId,
              transactionId: payment.id,
              sourceType: "LOTTERY_PAYMENT",
              sourceId: payment.id,
              lineNumber: 1,
              accountCode: "PAYMENT_CASH",
              side: "DEBIT",
              amountPaise: receivedPaise,
              occurredAt,
              createdByAdminId: actorAdminId,
            },
            {
              organizationId,
              transactionId: payment.id,
              sourceType: "LOTTERY_PAYMENT",
              sourceId: payment.id,
              lineNumber: 2,
              accountCode: "PARTY_RECEIVABLE",
              side: "CREDIT",
              amountPaise: receivedPaise,
              occurredAt,
              createdByAdminId: actorAdminId,
            },
          ],
        });
      }

      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "CUSTOMER_BILL_RECORDED",
          entityType: "CUSTOMER_BILL",
          entityId: bill.id,
          actorAdminId,
          metadata: {
            partyId,
            reference,
            quantity: quantity.toString(),
            unitRatePaise: unitRatePaise.toString(),
            amountPaise: amountPaise.toString(),
            receivedPaise: receivedPaise.toString(),
            paymentId: payment?.id || null,
          },
        },
      });
      return serialize({ bill, payment });
    });
  }
  async function createPeriod(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const label = requiredText(input?.label, "label");
    const startsAt = optionalDate(input?.startsAt, "startsAt");
    const endsAt = optionalDate(input?.endsAt, "endsAt");
    if (endsAt < startsAt)
      throw accountingError("INVALID_PERIOD_RANGE", "endsAt");
    return prisma.$transaction(async (client) => {
      const period = await client.foundationLotteryAccountingPeriod.create({
        data: { organizationId, label, startsAt, endsAt, status: "OPEN" },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "ACCOUNTING_PERIOD_CREATED",
          entityType: "ACCOUNTING_PERIOD",
          entityId: period.id,
          actorAdminId,
          metadata: { label },
        },
      });
      return serialize(period);
    });
  }

  async function createFinancialYearPeriod(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const period = financialYearRange(input?.financialYearStart);
    return prisma.$transaction(async (client) => {
      const existingPeriods =
        await client.foundationLotteryAccountingPeriod.findMany({
          where: { organizationId },
        });
      const existingFinancialYear = existingPeriods.find((item) =>
        /^FY\d{2}-\d{2}$/.test(item.label),
      );
      // The Admin selects this once during setup. Keeping that selected year
      // prevents a later screen refresh or accidental tap from moving entries
      // to a different financial year.
      if (existingFinancialYear) return serialize(existingFinancialYear);
      const created = await client.foundationLotteryAccountingPeriod.create({
        data: {
          organizationId,
          label: period.label,
          startsAt: period.startsAt,
          endsAt: period.endsAt,
          status: "OPEN",
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "FINANCIAL_YEAR_PERIOD_CREATED",
          entityType: "ACCOUNTING_PERIOD",
          entityId: created.id,
          actorAdminId,
          metadata: {
            label: period.label,
            startsAt: period.startsAt.toISOString(),
            endsAt: period.endsAt.toISOString(),
          },
        },
      });
      return serialize(created);
    });
  }

  async function recordStockMovement(input, actorAdminId) {
    const {
      organizationId,
      occurredAt,
      reference: suppliedReference,
    } = stockPostingContext(input);
    const movementType = requiredText(input?.type, "type").toUpperCase();
    if (
      !new Set(["RECEIPT", "DISPATCH", "RETURN", "STOCKIST_RETURN", "ADJUSTMENT"]).has(
        movementType,
      )
    ) {
      throw accountingError("INVALID_STOCK_TYPE", "type");
    }
    const quantity = inputBigInt(input.quantity, "quantity");
    if (quantity === 0n || (quantity < 0n && movementType !== "ADJUSTMENT")) {
      throw accountingError("INVALID_STOCK_QUANTITY", "quantity");
    }

    // This legacy single-movement route remains for backward compatibility;
    // the new simple daily grid uses saveDailyStockistEntry below.
    // eslint-disable-next-line sonarjs/cognitive-complexity
    return prisma.$transaction(async (client) => {
      let purchase = {
        partyId: null,
        unitRatePaise: 0n,
        grossPurchasePaise: 0n,
        commissionPaise: 0n,
        tdsRateBps: 0,
        tdsPaise: 0n,
        netPayablePaise: 0n,
      };
      let sourceReceiptId = null;
      let returnSession = null;
      if (input?.partyId) {
        if (!new Set(["RECEIPT", "STOCKIST_RETURN"]).has(movementType)) {
          throw accountingError("INVALID_STOCK_PARTY", "partyId");
        }
        const party = await ensureParty(client, organizationId, input.partyId);
        if (!new Set(["STOCKIST", "SERVICE_STOCKIST"]).has(party.partyType)) {
          throw accountingError("INVALID_STOCK_PARTY", "partyId");
        }
        const organization = await ensureOrganization(client, organizationId);
        const suppliedReceiptId = input?.sourceReceiptId ? requiredText(input.sourceReceiptId, "sourceReceiptId") : null;
        const sourceReceipt = suppliedReceiptId
          ? await client.foundationLotteryStockMovement.findFirst({ where: { id: suppliedReceiptId, organizationId, partyId: party.id, movementType: "RECEIPT" } })
          : null;
        if (movementType === "STOCKIST_RETURN" && !sourceReceipt) {
          throw accountingError("STOCKIST_RETURN_NEEDS_RECEIPT", "sourceReceiptId");
        }
        if (sourceReceipt) {
          const receiptCorrections = await client.foundationAccountingCorrection.findMany({ where: { organizationId } });
          if (wasVoided(receiptCorrections, "STOCK_MOVEMENT", sourceReceipt.id)) {
            throw accountingError("TRANSACTION_ALREADY_VOIDED", "sourceReceiptId");
          }
        }
        sourceReceiptId = sourceReceipt?.id || null;
        returnSession = movementType === "STOCKIST_RETURN" ? requiredText(input?.returnSession, "returnSession").toUpperCase() : null;
        if (returnSession && !new Set(["MORNING", "DAY", "EVENING"]).has(returnSession)) throw accountingError("INVALID_RETURN_SESSION", "returnSession");
        const unitRatePaise = sourceReceipt ? BigInt(sourceReceipt.unitRatePaise) : partyProfileFromRow(party).ticketRatePaise;
        const grossPurchasePaise = quantity * unitRatePaise;
        const commissionPaise = sourceReceipt ? (quantity * BigInt(sourceReceipt.commissionPaise)) / BigInt(sourceReceipt.quantity) : optionalMoney(input?.commissionPaise, "commissionPaise");
        if (commissionPaise > grossPurchasePaise) {
          throw accountingError("RATE_OUT_OF_RANGE", "commissionPaise");
        }
        const tdsRateBps = sourceReceipt ? sourceReceipt.tdsRateBps : percentageRate(tdsRateOn(organization, businessDateKey(input?.occurredAt || now())), "tdsRateBps");
        const tdsPaise = roundedPercentage(grossPurchasePaise, tdsRateBps);
        purchase = {
          partyId: party.id,
          unitRatePaise,
          grossPurchasePaise,
          commissionPaise,
          tdsRateBps,
          tdsPaise,
          netPayablePaise: grossPurchasePaise - commissionPaise - tdsPaise,
        };
      }
      const reference = await nextReference(client, {
        organizationId,
        occurredAt,
        documentType: "STK",
        reference: suppliedReference,
      });
      const movement = await client.foundationLotteryStockMovement.create({
        data: {
          organizationId,
          ...purchase,
          sourceReceiptId,
          returnSession,
          movementType,
          quantity,
          reference,
          occurredAt,
          createdByAdminId: actorAdminId,
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "STOCK_MOVEMENT_RECORDED",
          entityType: "STOCK_MOVEMENT",
          entityId: movement.id,
          actorAdminId,
          metadata: {
            movementType,
            quantity: quantity.toString(),
            reference,
            ...(purchase.partyId
              ? {
                  partyId: purchase.partyId,
                  grossPurchasePaise: purchase.grossPurchasePaise.toString(),
                  netPayablePaise: purchase.netPayablePaise.toString(),
                  ...(sourceReceiptId ? { sourceReceiptId, returnSession } : {}),
                }
              : {}),
          },
        },
      });
      return serialize(movement);
    });
  }

  async function saveDailyStockistEntry(input, actorAdminId) {
    const expected = stockistRevisionExpectation(input?.expectedStockistRevision);
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const partyId = requiredText(input?.partyId, "partyId");
    const occurredAt = optionalDate(input?.occurredAt, "occurredAt", now());
    const range = businessDayRange(occurredAt);
    const entryDate = businessDateKey(occurredAt);
    const purchaseQuantity = nonNegativeInteger(
      input?.purchaseQuantity ?? 0,
      "purchaseQuantity",
    );
    const returns = {
      MORNING: nonNegativeInteger(
        input?.morningReturnQuantity ?? 0,
        "morningReturnQuantity",
      ),
      DAY: nonNegativeInteger(
        input?.dayReturnQuantity ?? 0,
        "dayReturnQuantity",
      ),
      EVENING: nonNegativeInteger(
        input?.eveningReturnQuantity ?? 0,
        "eveningReturnQuantity",
      ),
    };
    const totalReturnQuantity = Object.values(returns).reduce(
      (total, quantity) => total + quantity,
      0n,
    );
    const commissionPaise = optionalMoney(input?.commissionPaise, "commissionPaise");

    return prisma.$transaction(async (client) => {
      const [party, organization, allStock, dailyEntries, parties, clearances, corrections] = await Promise.all([
        ensureParty(client, organizationId, partyId),
        ensureOrganization(client, organizationId),
        client.foundationLotteryStockMovement.findMany({
          where: { organizationId },
        }),
        client.foundationLotteryStockistEntry.findMany({
          where: { organizationId },
        }),
        client.foundationAccountingParty.findMany({
          where: { organizationId, status: "ACTIVE" },
        }),
        client.foundationLotteryEntryClearance.findMany({
          where: { organizationId },
        }),
        client.foundationAccountingCorrection.findMany({ where: { organizationId } }),
      ]);
      if (!new Set(["STOCKIST", "SERVICE_STOCKIST"]).has(party.partyType)) {
        throw accountingError("INVALID_STOCK_PARTY", "partyId");
      }

      const visibleStock = projectAccountingRows(allStock, corrections, "STOCK_MOVEMENT").filter(
        (movement) =>
          !rowWasCleared(
            clearances,
            movement,
            clearanceScopeForStockMovement(movement),
          ),
      );
      const visibleDailyEntries = visibleAfterClearances(
        clearances,
        projectAccountingRows(dailyEntries, corrections, "STOCKIST_ENTRY", { includeVoided: true }),
        "STOCKIST",
      );
      const effectiveEntries = effectiveStockistEntries(
        visibleStock,
        visibleDailyEntries,
        parties,
      );
      const existing = effectiveEntries.find(
        (entry) =>
          entry.partyId === partyId &&
          businessDateKey(entry.occurredAt) === entryDate &&
          !wasVoided(corrections, "STOCKIST_ENTRY", entry.id),
      );
      assertStockistRevision(expected, existing);
      const existingDaily = dailyEntries.find(
        (entry) =>
          entry.partyId === partyId &&
          businessDateKey(entry.occurredAt) === entryDate &&
          !wasVoided(corrections, "STOCKIST_ENTRY", entry.id),
      );
      // Seller return reconciliation is advisory; stockist entries are independent.
      const unitRatePaise = partyProfileFromRow(party).ticketRatePaise;
      const netPurchaseQuantity = purchaseQuantity - totalReturnQuantity;
      const commissionLimit =
        netPurchaseQuantity > 0n ? netPurchaseQuantity * unitRatePaise : 0n;
      if (commissionPaise > commissionLimit) {
        throw accountingError("RATE_OUT_OF_RANGE", "commissionPaise");
      }
      const tdsRateBps = percentageRate(
        tdsRateOn(organization, businessDateKey(input?.occurredAt || now())),
        "tdsRateBps",
      );
      const tdsPaise = roundedPercentage(commissionPaise, tdsRateBps);
      const grossPurchasePaise = netPurchaseQuantity * unitRatePaise;
      const entryData = {
        partyId,
        purchaseQuantity,
        morningReturnQuantity: returns.MORNING,
        dayReturnQuantity: returns.DAY,
        eveningReturnQuantity: returns.EVENING,
        totalReturnQuantity,
        netPurchaseQuantity,
        unitRatePaise,
        commissionPaise,
        tdsRateBps,
        tdsPaise,
        grossPurchasePaise,
        netPayablePaise: grossPurchasePaise - commissionPaise + tdsPaise,
        occurredAt: existingDaily ? existingDaily.occurredAt : new Date(range.startsAt.getTime() +
          dailyEntries.filter((row) => row.partyId === partyId && businessDateKey(row.occurredAt) === entryDate).length),
        updatedByAdminId: actorAdminId,
      };
      const priorCorrection = existingDaily ? corrections.filter((row) => row.entityType === "STOCKIST_ENTRY" && row.entityId === existingDaily.id)
        .sort((a, b) => b.version - a.version)[0] : null;
      const priorSnapshot = priorCorrection ? serialize({ ...existingDaily, ...priorCorrection.replacement }) : null;
      const entry = existingDaily
        ? await client.foundationLotteryStockistEntry.update({
            where: { id: existingDaily.id },
            data: entryData,
          })
        : await client.foundationLotteryStockistEntry.create({
            data: {
              organizationId,
              ...entryData,
              reference: await nextReference(client, {
                organizationId,
                occurredAt: range.startsAt,
                documentType: "PUR",
              }),
              createdByAdminId: actorAdminId,
            },
          });
      if (priorCorrection) {
        const correctionId = randomUUID();
        const operationId = `DAILY-STOCKIST-UPDATE:${correctionId}`;
        const version = priorCorrection.version + 1;
        await client.foundationAccountingCorrection.create({ data: {
          id: correctionId, organizationId, entityType: "STOCKIST_ENTRY", entityId: entry.id,
          version, operationId, requestHash: await sha256Hex(JSON.stringify(serialize(entryData))),
          previousSnapshot: priorSnapshot, replacement: serialize(entryData),
          acknowledgement: { correctionId, entityType: "STOCKIST_ENTRY", entityId: entry.id, version, operationId },
          reason: "Daily stockist entry updated", actorAdminId,
        } });
      }
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: purchaseQuantity > 0n || totalReturnQuantity > 0n
            ? "DAILY_STOCKIST_ENTRY_SAVED"
            : "DAILY_STOCKIST_ENTRY_CLEARED",
          entityType: "STOCKIST_DAILY_ENTRY",
          entityId: entry.id,
          actorAdminId,
          metadata: {
            previous: existing ? serialize(existing) : null,
            latest: serialize(entry),
          },
        },
      });
      return serialize(entry);
    });
  }

  async function clearDailyEntries(input, actorAdminId) {
    const organizationId = requiredText(input?.organizationId, "organizationId");
    const occurredAt = optionalDate(input?.occurredAt, "occurredAt", now());
    const scope = requiredText(input?.scope, "scope").toUpperCase();
    if (!new Set(["ALL", "SELLER", "STOCKIST", "PAYMENT"]).has(scope)) {
      throw accountingError("INVALID_CLEARANCE_SCOPE", "scope");
    }
    const range = businessDayRange(occurredAt);
    return prisma.$transaction(async (client) => {
      await ensureOrganization(client, organizationId);
      const clearance = await client.foundationLotteryEntryClearance.create({
        data: {
          organizationId,
          occurredAt: range.startsAt,
          scope,
          createdByAdminId: actorAdminId,
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "DAILY_ENTRIES_CLEARED",
          entityType: "DAILY_ENTRY_CLEARANCE",
          entityId: clearance.id,
          actorAdminId,
          metadata: { day: businessDateKey(range.startsAt), scope },
        },
      });
      return serialize(clearance);
    });
  }

  function assertPositiveDispatch(calculated) {
    if (BigInt(calculated.dispatchQuantity) === 0n) {
      throw accountingError("INVALID_SALE_QUANTITY", "dispatchQuantity");
    }
  }

  function saleData({ context, calculated, reference, status, actorAdminId }) {
    return {
      organizationId: context.organizationId,
      partyId: context.partyId,
      periodId: context.periodId,
      reference,
      occurredAt: context.occurredAt,
      dispatchQuantity: Number(calculated.dispatchQuantity),
      morningReturnQuantity: Number(calculated.morningReturnQuantity),
      dayReturnQuantity: Number(calculated.dayReturnQuantity),
      eveningReturnQuantity: Number(calculated.eveningReturnQuantity),
      returnQuantity: Number(calculated.returnQuantity),
      netTickets: Number(calculated.netTickets),
      ticketRatePaise: asBigInt(calculated.ticketRatePaise),
      commissionRateBps: Number(calculated.commissionRateBps),
      commissionPaise: asBigInt(calculated.commissionPaise),
      tdsRateBps: Number(calculated.tdsRateBps),
      tdsPaise: asBigInt(calculated.tdsPaise),
      grossSalesPaise: asBigInt(calculated.grossSalesPaise),
      netPayablePaise: asBigInt(calculated.netPayablePaise),
      status,
      createdByAdminId: actorAdminId,
    };
  }

  async function writePostedSaleArtifacts(
    client,
    { sale, calculated, organizationId, occurredAt, actorAdminId },
  ) {
    const ledger = buildLotterySaleLedger(calculated);
    const movements = [
      {
        movementType: "DISPATCH",
        quantity: asBigInt(calculated.dispatchQuantity),
      },
      ...(BigInt(calculated.returnQuantity) > 0n
        ? [
            {
              movementType: "RETURN",
              quantity: asBigInt(calculated.returnQuantity),
            },
          ]
        : []),
    ];
    const existingMovements =
      await client.foundationLotteryStockMovement.findMany({
        where: { organizationId },
      });
    const [stockCorrections, dailyStock, stockClearances] = await Promise.all([
      client.foundationAccountingCorrection.findMany({ where: { organizationId } }),
      client.foundationLotteryStockistEntry.findMany({ where: { organizationId } }),
      client.foundationLotteryEntryClearance.findMany({ where: { organizationId } }),
    ]);
    const activeMovements = projectAccountingRows(existingMovements, stockCorrections, "STOCK_MOVEMENT")
      .filter((row) => !rowWasCleared(stockClearances, row, clearanceScopeForStockMovement(row)));
    const effectiveStock = effectiveStockistEntries(activeMovements,
      visibleAfterClearances(stockClearances,
        projectAccountingRows(dailyStock, stockCorrections, "STOCKIST_ENTRY", { includeVoided: true }), "STOCKIST"), []);
    // Lottery accounting allows out-of-order purchases and sales; the shared summary flags negative closing stock.
    stockSummary([
      ...activeMovements.filter((row) => !isStockistMovement(row)).map((movement) => ({
        type: movement.movementType, quantity: movement.quantity,
      })),
      ...effectiveStock.flatMap((row) => [
        { type: "RECEIPT", quantity: row.purchaseQuantity },
        { type: "STOCKIST_RETURN", quantity: row.totalReturnQuantity },
      ]),
      ...movements.map((movement) => ({
        type: movement.movementType,
        quantity: movement.quantity,
      })),
    ], { allowNegative: true });
    await client.foundationLotteryStockMovement.createMany({
      data: movements.map((movement) => ({
        organizationId,
        movementType: movement.movementType,
        quantity: movement.quantity,
        reference: sale.reference,
        occurredAt,
        createdByAdminId: actorAdminId,
      })),
    });
    await client.foundationLotteryLedgerEntry.createMany({
      data: ledger.map((entry) => ({
        organizationId,
        transactionId: sale.id,
        sourceType: "LOTTERY_SALE",
        sourceId: sale.id,
        lineNumber: entry.lineNumber,
        accountCode: entry.accountCode,
        side: entry.side,
        amountPaise: asBigInt(entry.amountPaise),
        occurredAt,
        createdByAdminId: actorAdminId,
      })),
    });
    return ledger;
  }

  async function createSellerSale(
    client,
    { input, actorAdminId, status },
  ) {
    const context = postingContext(input);
    const calculated = await calculateSellerEntry(client, context, input);
    const reference = await nextReference(client, {
      organizationId: context.organizationId,
      occurredAt: context.occurredAt,
      documentType: "SAL",
      reference: context.reference,
    });
    const sale = await client.foundationLotterySale.create({
      data: {
        ...saleData({ context, calculated, reference, status, actorAdminId }),
        syncVersion: 1,
      },
    });
    return { context, calculated, reference, sale };
  }

  async function calculateSellerEntry(client, context, input, storedDraft) {
    const [party, organization] = await Promise.all([
      ensureSellerParty(client, context.organizationId, context.partyId),
      ensureOrganization(client, context.organizationId),
    ]);
    const calculated = saleCalculation(party, organization, input, storedDraft);
    assertPositiveDispatch(calculated);
    return calculated;
  }

  async function findDailySellerDraft(client, organizationId, saleId) {
    const draft = await client.foundationLotterySale.findFirst({
      where: { id: saleId, organizationId, status: "DRAFT" },
    });
    if (!draft) throw accountingError("DRAFT_SALE_NOT_FOUND", "saleId");
    return draft;
  }

  function dailySellerDraftRequest(input) {
    return {
      organizationId: requiredText(input?.organizationId, "organizationId"),
      saleId: requiredText(input?.saleId, "saleId"),
    };
  }

  async function updateVersionedSellerDraft(
    client,
    { existing, organizationId, expectedVersion, data },
  ) {
    const updated = await client.foundationLotterySale.updateMany({
      where: {
        id: existing.id,
        organizationId,
        status: "DRAFT",
        syncVersion: expectedVersion,
      },
      data,
    });
    if (updated.count !== 1) {
      const current = await client.foundationLotterySale.findFirst({
        where: { id: existing.id, organizationId, status: "DRAFT" },
      });
      if (!current) throw accountingError("DRAFT_SALE_NOT_FOUND", "saleId");
      throw sellerDraftConflict(current.syncVersion || 1);
    }
    const sale = await client.foundationLotterySale.findFirst({
      where: { id: existing.id, organizationId, status: "DRAFT" },
    });
    if (!sale) throw accountingError("DRAFT_SALE_NOT_FOUND", "saleId");
    return sale;
  }

  async function persistExistingSellerDraft(
    client,
    { existing, organizationId, expectedVersion, data, operationId },
  ) {
    if (!operationId) {
      return client.foundationLotterySale.update({
        where: { id: existing.id },
        data,
      });
    }
    return updateVersionedSellerDraft(client, {
      existing,
      organizationId,
      expectedVersion,
      data,
    });
  }

  function sellerSyncAuditMetadata(sync, sale, calculated) {
    const metadata = { reference: sale.reference, calculation: calculated };
    if (sync.operationId) {
      metadata.operationId = sync.operationId;
      metadata.syncVersion = sale.syncVersion;
    }
    return metadata;
  }

  async function saveExistingDailySellerDraft(
    client,
    { existing, context, input, actorAdminId, eventType, sync, requestHash },
  ) {
    const effectiveRequestHash =
      requestHash || await sellerSyncRequestHash(input, existing.id);
    const replay = await replaySellerSyncOperation(client, {
      organizationId: context.organizationId,
      operationId: sync.operationId,
      requestHash: effectiveRequestHash,
    });
    if (replay) return replay;

    const calculated = await calculateSellerEntry(client, context, input, existing);
    const currentVersion = Number(existing.syncVersion || 1);
    const expectedVersion = sync.expectedVersion ?? currentVersion;
    if (sync.operationId && expectedVersion !== currentVersion) {
      throw sellerDraftConflict(currentVersion);
    }

    const data = {
      ...saleData({
        context: preserveCorrectionRates && existing.correctionOfSaleId
          ? { ...context, occurredAt: existing.occurredAt } : context,
        calculated,
        reference: existing.reference,
        status: "DRAFT",
        actorAdminId: existing.createdByAdminId,
      }),
      syncVersion: currentVersion + 1,
    };
    const sale = await persistExistingSellerDraft(client, {
      existing,
      organizationId: context.organizationId,
      expectedVersion,
      data,
      operationId: sync.operationId,
    });

    const acknowledgement = { sale: serialize(sale), calculated };
    await client.foundationLotteryAuditEvent.create({
      data: {
        organizationId: context.organizationId,
        eventType,
        entityType: "SALE",
        entityId: sale.id,
        actorAdminId,
        metadata: sellerSyncAuditMetadata(sync, sale, calculated),
      },
    });
    await recordSellerSyncOperation(client, {
      organizationId: context.organizationId,
      operationId: sync.operationId,
      requestHash: effectiveRequestHash,
      expectedVersion,
      sale,
      actorAdminId,
      acknowledgement,
    });
    return acknowledgement;
  }

  async function createDailySellerDraft(input, actorAdminId) {
    return prisma.$transaction(async (client) => {
      const context = postingContext(input);
      const sync = sellerSyncMetadata(input);
      const requestHash = await sellerSyncRequestHash(input);
      const replay = await replaySellerSyncOperation(client, {
        organizationId: context.organizationId,
        operationId: sync.operationId,
        requestHash,
      });
      if (replay) return replay;

      const voids = await client.foundationAccountingCorrection.findMany({ where: {
        organizationId: context.organizationId, entityType: "SELLER_SALE",
      } });
      const matchingVoid = voids.filter((row) => row.replacement?.voided &&
        row.previousSnapshot?.partyId === context.partyId &&
        businessDateKey(row.previousSnapshot.occurredAt) === businessDateKey(context.occurredAt))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      if (matchingVoid && input?.replacesVoidId !== matchingVoid.entityId) {
        throw accountingError("TRANSACTION_ALREADY_VOIDED", "occurredAt");
      }
      const range = businessDayRange(context.occurredAt);
      const [candidate, clearances] = await Promise.all([
        client.foundationLotterySale.findFirst({
          where: {
            organizationId: context.organizationId,
            partyId: context.partyId,
            status: "DRAFT",
            occurredAt: { gte: range.startsAt, lt: range.endsAt },
          },
        }),
        client.foundationLotteryEntryClearance.findMany({
          where: { organizationId: context.organizationId },
        }),
      ]);
      const existing =
        candidate && !rowWasCleared(clearances, candidate, "SELLER")
          ? candidate
          : null;
      if (existing) {
        return saveExistingDailySellerDraft(client, {
          existing,
          context,
          input,
          actorAdminId,
          eventType: "DAILY_SELLER_DRAFT_AUTOSAVED",
          sync,
          requestHash,
        });
      }
      if (sync.operationId && sync.expectedVersion !== 0) {
        throw sellerDraftConflict(0);
      }
      const { context: createdContext, calculated, reference, sale } =
        await createSellerSale(client, { input, actorAdminId, status: "DRAFT" });
      const acknowledgement = { sale: serialize(sale), calculated };
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId: createdContext.organizationId,
          eventType: "DAILY_SELLER_DRAFT_SAVED",
          entityType: "SALE",
          entityId: sale.id,
          actorAdminId,
          metadata: {
            reference,
            calculation: calculated,
            ...(sync.operationId
              ? { operationId: sync.operationId, syncVersion: sale.syncVersion }
              : {}),
          },
        },
      });
      await recordSellerSyncOperation(client, {
        organizationId: createdContext.organizationId,
        operationId: sync.operationId,
        requestHash,
        expectedVersion: sync.expectedVersion ?? 0,
        sale,
        actorAdminId,
        acknowledgement,
      });
      return acknowledgement;
    });
  }

  async function updateDailySellerDraft(input, actorAdminId) {
    const context = postingContext(input);
    const saleId = requiredText(input?.saleId, "saleId");
    const sync = sellerSyncMetadata(input);
    return prisma.$transaction(async (client) => {
      const requestHash = await sellerSyncRequestHash(input, saleId);
      const replay = await replaySellerSyncOperation(client, {
        organizationId: context.organizationId,
        operationId: sync.operationId,
        requestHash,
      });
      if (replay) return replay;

      const existing = await client.foundationLotterySale.findFirst({
        where: {
          id: saleId,
          organizationId: context.organizationId,
          status: "DRAFT",
        },
      });
      if (!existing) throw accountingError("DRAFT_SALE_NOT_FOUND", "saleId");
      return saveExistingDailySellerDraft(client, {
        existing,
        context,
        input,
        actorAdminId,
        eventType: "DAILY_SELLER_DRAFT_UPDATED",
        sync,
      });
    });
  }

  async function deleteDailySellerDraft(input, actorAdminId) {
    const { organizationId, saleId } = dailySellerDraftRequest(input);
    return prisma.$transaction(async (client) => {
      const draft = await findDailySellerDraft(client, organizationId, saleId);
      await client.foundationLotterySale.delete({ where: { id: draft.id } });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "DAILY_SELLER_DRAFT_DELETED",
          entityType: "SALE",
          entityId: draft.id,
          actorAdminId,
          metadata: { reference: draft.reference },
        },
      });
      return { id: draft.id };
    });
  }

  async function postDailySellerDraft(input, actorAdminId) {
    const { organizationId, saleId } = dailySellerDraftRequest(input);
    return prisma.$transaction(async (client) => {
      const draft = await findDailySellerDraft(client, organizationId, saleId);
      const party = await ensureSellerParty(
        client,
        organizationId,
        draft.partyId,
      );
      const organization = await ensureOrganization(client, organizationId);
      const calculated = saleCalculation(party, organization, draft, draft);
      assertPositiveDispatch(calculated);
      const sale = await client.foundationLotterySale.update({
        where: { id: draft.id },
        data: saleData({
          context: {
            organizationId,
            partyId: draft.partyId,
            periodId: draft.periodId,
            occurredAt: draft.occurredAt,
          },
          calculated,
          reference: draft.reference,
          status: "POSTED",
          actorAdminId: draft.createdByAdminId,
        }),
      });
      const ledger = await writePostedSaleArtifacts(client, {
        sale,
        calculated,
        organizationId,
        occurredAt: sale.occurredAt,
        actorAdminId,
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "DAILY_SELLER_ENTRY_POSTED",
          entityType: "SALE",
          entityId: sale.id,
          actorAdminId,
          metadata: { reference: sale.reference, calculation: calculated },
        },
      });
      return { sale: serialize(sale), calculated, ledger };
    });
  }

  async function correctPostedSale(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const saleId = requiredText(input?.saleId, "saleId");
    return prisma.$transaction(async (client) => {
      const original = await client.foundationLotterySale.findFirst({
        where: { id: saleId, organizationId, status: "POSTED" },
      });
      if (!original) throw accountingError("SALE_NOT_FOUND", "saleId");
      const settlementCount = await client.foundationLotterySettlement.count({
        where: { organizationId, saleId: original.id },
      });
      if (settlementCount > 0) {
        throw accountingError("SALE_HAS_SETTLEMENTS", "saleId");
      }
      await ensureSellerParty(client, organizationId, original.partyId);
      const calculated = calculateLotterySale({
        dispatchQuantity: original.dispatchQuantity,
        returnQuantity: original.returnQuantity,
        morningReturnQuantity: original.morningReturnQuantity ?? 0,
        dayReturnQuantity:
          original.dayReturnQuantity ?? original.returnQuantity,
        eveningReturnQuantity: original.eveningReturnQuantity ?? 0,
        ticketRatePaise: original.ticketRatePaise,
        commissionPaise: original.commissionPaise,
        tdsRateBps: original.tdsRateBps,
      });
      const reversalReference = await nextReference(client, {
        organizationId,
        occurredAt: original.occurredAt,
        documentType: "COR",
      });
      await client.foundationLotterySale.update({
        where: { id: original.id },
        data: { status: "REVERSED" },
      });
      const reversalLedger = buildLotterySaleLedger(calculated).map(
        (entry) => ({
          ...entry,
          side: entry.side === "DEBIT" ? "CREDIT" : "DEBIT",
        }),
      );
      if (BigInt(calculated.netTickets) > 0n) {
        await client.foundationLotteryStockMovement.create({
          data: {
            organizationId,
            movementType: "ADJUSTMENT",
            quantity: asBigInt(calculated.netTickets),
            reference: reversalReference,
            occurredAt: original.occurredAt,
            createdByAdminId: actorAdminId,
          },
        });
      }
      await client.foundationLotteryLedgerEntry.createMany({
        data: reversalLedger.map((entry) => ({
          organizationId,
          transactionId: reversalReference,
          sourceType: "LOTTERY_SALE_REVERSAL",
          sourceId: original.id,
          lineNumber: entry.lineNumber,
          accountCode: entry.accountCode,
          side: entry.side,
          amountPaise: asBigInt(entry.amountPaise),
          occurredAt: original.occurredAt,
          createdByAdminId: actorAdminId,
        })),
      });
      const draftReference = await nextReference(client, {
        organizationId,
        occurredAt: original.occurredAt,
        documentType: "SAL",
      });
      const draft = await client.foundationLotterySale.create({
        data: {
          ...saleData({
            context: {
              organizationId,
              partyId: original.partyId,
              periodId: original.periodId,
              occurredAt: original.occurredAt,
            },
            calculated,
            reference: draftReference,
            status: "DRAFT",
            actorAdminId,
          }),
          correctionOfSaleId: original.id,
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "SALE_REVERSED_FOR_CORRECTION",
          entityType: "SALE",
          entityId: original.id,
          actorAdminId,
          metadata: {
            reversalReference,
            replacementDraftReference: draftReference,
          },
        },
      });
      return { draft: serialize(draft), reversalReference };
    });
  }

  async function recordSale(input, actorAdminId) {
    return prisma.$transaction(async (client) => {
      const { context, calculated, reference, sale } = await createSellerSale(
        client,
        { input, actorAdminId, status: "POSTED" },
      );
      const ledger = await writePostedSaleArtifacts(client, {
        sale,
        calculated,
        organizationId: context.organizationId,
        occurredAt: context.occurredAt,
        actorAdminId,
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId: context.organizationId,
          eventType: "SALE_POSTED",
          entityType: "SALE",
          entityId: sale.id,
          actorAdminId,
          metadata: { reference, calculation: calculated },
        },
      });
      return { sale: serialize(sale), calculated, ledger };
    });
  }

  async function recordPayment(input, actorAdminId) {
    const { organizationId, partyId, reference, occurredAt, periodId } =
      postingContext(input);
    const payment = validatePayment(input);

    return prisma.$transaction(async (client) => {
      await ensureParty(client, organizationId, partyId);
      if (payment.direction !== "RECEIPT") {
        const books = await effectivePaymentBooks(
          client, organizationId, paymentDateFilter(input?.occurredAt, occurredAt),
        );
        for (const method of PAYMENT_METHOD_FIELDS) {
          const requested = BigInt(payment.methodSplit[method] || 0);
          if (requested === 0n || method === "cashPaise" || method === "bankPaise") continue;
          const available = paymentMethodBalance(books.payments, method, books.expensePayments);
          if (requested > available) {
            throw accountingError(
              "INVALID_PAYMENT",
              `methodSplit.${method}`,
            );
          }
        }
      }
      if (BigInt(payment.methodSplit.pwtPaise || 0) > 0n) {
        const allBooks = await effectivePaymentBooks(client, organizationId);
        if (!nonnegativePwt([...allBooks.payments, { ...payment, occurredAt }])) {
          throw accountingError("INVALID_PAYMENT", "methodSplit.pwtPaise");
        }
      }
      const resolvedReference = await nextReference(client, {
        organizationId,
        occurredAt,
        documentType: "PAY",
        reference,
      });
      const saved = await client.foundationLotteryPayment.create({
        data: {
          organizationId,
          partyId,
          periodId,
          direction: payment.direction,
          totalAmountPaise: asBigInt(payment.totalAmountPaise),
          methodSplit: payment.methodSplit,
          reference: resolvedReference,
          occurredAt,
          status: "POSTED",
          createdByAdminId: actorAdminId,
        },
      });
      const transactionSide =
        payment.direction === "RECEIPT" ? "DEBIT" : "CREDIT";
      const offsetSide = transactionSide === "DEBIT" ? "CREDIT" : "DEBIT";
      const methodEntries = Object.entries(payment.methodSplit)
        .filter(([, amount]) => BigInt(amount) > 0n)
        .map(([method, amount], index) => ({
          organizationId,
          transactionId: saved.id,
          sourceType: "LOTTERY_PAYMENT",
          sourceId: saved.id,
          lineNumber: index + 1,
          accountCode: `PAYMENT_${method.replace("Paise", "").toUpperCase()}`,
          side: transactionSide,
          amountPaise: asBigInt(amount),
          occurredAt,
          createdByAdminId: actorAdminId,
        }));
      await client.foundationLotteryLedgerEntry.createMany({
        data: [
          ...methodEntries,
          {
            organizationId,
            transactionId: saved.id,
            sourceType: "LOTTERY_PAYMENT",
            sourceId: saved.id,
            lineNumber: methodEntries.length + 1,
            accountCode:
              payment.direction === "RECEIPT"
                ? "PARTY_RECEIVABLE"
                : payment.direction === "PAYMENT"
                  ? "PARTY_PAYABLE"
                  : "OPERATING_EXPENSE",
            side: offsetSide,
            amountPaise: asBigInt(payment.totalAmountPaise),
            occurredAt,
            createdByAdminId: actorAdminId,
          },
        ],
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "PAYMENT_POSTED",
          entityType: "PAYMENT",
          entityId: saved.id,
          actorAdminId,
          metadata: {
            reference: resolvedReference,
            direction: payment.direction,
          },
        },
      });
      return { payment: serialize(saved), verifiedPayment: payment };
    });
  }

  async function recordSettlement(input, actorAdminId) {
    const organizationId = requiredText(
      input?.organizationId,
      "organizationId",
    );
    const saleId = requiredText(input?.saleId, "saleId");
    const paymentId = requiredText(input?.paymentId, "paymentId");
    const amountPaise = inputBigInt(input.amountPaise, "amountPaise");
    if (amountPaise <= 0n)
      throw accountingError("INVALID_SETTLEMENT", "amountPaise");

    return prisma.$transaction(async (client) => {
      const [sale, rawPayments, rawSettlements, corrections] = await Promise.all([
        client.foundationLotterySale.findFirst({ where: { id: saleId, organizationId, status: "POSTED" } }),
        client.foundationLotteryPayment.findMany({ where: { organizationId, status: "POSTED" } }),
        client.foundationLotterySettlement.findMany({ where: { organizationId } }),
        client.foundationAccountingCorrection.findMany({ where: { organizationId } }),
      ]);
      const payments = projectAccountingRows(rawPayments, corrections, "PAYMENT");
      const payment = payments.find((row) => row.id === paymentId && row.direction === "RECEIPT");
      if (!sale) throw accountingError("SALE_NOT_FOUND", "saleId");
      if (!payment) throw accountingError("PAYMENT_NOT_FOUND", "paymentId");
      const paymentIds = new Set(payments.map((row) => row.id));
      const settlements = projectAccountingRows(rawSettlements, corrections, "SETTLEMENT")
        .filter((row) => paymentIds.has(row.paymentId));
      const allocated = (field, id) => settlements.filter((row) => row[field] === id)
        .reduce((sum, row) => sum + BigInt(row.amountPaise), 0n);
      const remainingSale = BigInt(sale.netPayablePaise) - allocated("saleId", saleId);
      const remainingPayment = BigInt(payment.totalAmountPaise) - allocated("paymentId", paymentId);
      if (amountPaise > remainingSale || amountPaise > remainingPayment) {
        throw accountingError("SETTLEMENT_EXCEEDS_BALANCE", "amountPaise");
      }
      const settlement = await client.foundationLotterySettlement.create({
        data: {
          organizationId,
          saleId,
          paymentId,
          amountPaise,
          createdByAdminId: actorAdminId,
        },
      });
      await client.foundationLotteryAuditEvent.create({
        data: {
          organizationId,
          eventType: "PAYMENT_SETTLED",
          entityType: "SETTLEMENT",
          entityId: settlement.id,
          actorAdminId,
          metadata: { saleId, paymentId, amountPaise: amountPaise.toString() },
        },
      });
      return serialize(settlement);
    });
  }

  async function previewSale(input) {
    const context = postingContext(input);
    const party = await ensureSellerParty(
      prisma,
      context.organizationId,
      context.partyId,
    );
    const organization = await ensureOrganization(prisma, context.organizationId);
    const calculated = saleCalculation(party, organization, input);
    assertPositiveDispatch(calculated);
    return {
      calculated,
      ledger: buildLotterySaleLedger(calculated),
    };
  }

  async function getWorkspace({ organizationId }, options = {}) {
    const { materializeRecurringExpenses = true, includeHistory = true } = options;
    const scopedOrganizationId = requiredText(organizationId, "organizationId");
    const organization =
      await prisma.foundationAccountingOrganization.findFirst({
        where: { id: scopedOrganizationId, status: "ACTIVE" },
      });
    if (!organization) {
      throw accountingError("ORGANIZATION_NOT_FOUND", "organizationId");
    }

    if (materializeRecurringExpenses) {
      await prisma.$transaction((client) =>
        ensureRecurringExpenseBillsThrough(
          client,
          scopedOrganizationId,
          now(),
        ),
      );
    }

    const [
      parties,
      periods,
      stockMovements,
      stockistEntries,
      sales,
      draftSales,
      payments,
      settlements,
      ledgerEntries,
      auditEvents,
      clearances,
      expenseCategories,
      expenseProfiles,
      expenseBills,
      expensePayments,
      customerBills,
      corrections,
      summary,
    ] = await Promise.all([
      prisma.foundationAccountingParty.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { name: "asc" },
      }),
      prisma.foundationLotteryAccountingPeriod.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { startsAt: "desc" },
      }),
      prisma.foundationLotteryStockMovement.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationLotteryStockistEntry.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationLotterySale.findMany({
        where: { organizationId: scopedOrganizationId, status: "POSTED" },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationLotterySale.findMany({
        where: { organizationId: scopedOrganizationId, status: "DRAFT" },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationLotteryPayment.findMany({
        where: { organizationId: scopedOrganizationId, status: "POSTED" },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationLotterySettlement.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { createdAt: "desc" },
      }),
      includeHistory ? prisma.foundationLotteryLedgerEntry.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: [{ occurredAt: "desc" }, { lineNumber: "asc" }],
      }) : [],
      includeHistory ? prisma.foundationLotteryAuditEvent.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { createdAt: "desc" },
      }) : [],
      prisma.foundationLotteryEntryClearance.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.foundationAccountingExpenseCategory.findMany({
        where: { organizationId: scopedOrganizationId, status: "ACTIVE" },
        orderBy: { name: "asc" },
      }),
      prisma.foundationAccountingExpenseProfile.findMany({
        where: { organizationId: scopedOrganizationId, status: "ACTIVE" },
        orderBy: { name: "asc" },
      }),
      prisma.foundationAccountingExpenseBill.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationAccountingExpensePayment.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationAccountingCustomerBill.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.foundationAccountingCorrection.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: [{ entityType: "asc" }, { entityId: "asc" }, { version: "asc" }],
      }),
      getVerifiedSummary({ organizationId: scopedOrganizationId }),
    ]);

    const partyNames = new Map(parties.map((party) => [party.id, party.name]));
    const projectedPayments = projectAccountingRows(payments, corrections, "PAYMENT");
    const projectedStockistEntries = projectAccountingRows(
      stockistEntries,
      corrections,
      "STOCKIST_ENTRY",
      { includeVoided: true },
    );
    const projectedExpenseBills = projectAccountingRows(
      expenseBills,
      corrections,
      "EXPENSE_BILL",
    );
    const projectedExpensePayments = projectAccountingRows(
      expensePayments,
      corrections,
      "EXPENSE_PAYMENT",
    );
    const projectedCustomerBills = projectAccountingRows(
      customerBills,
      corrections,
      "CUSTOMER_BILL",
    );
    const visibleStockMovements = projectAccountingRows(stockMovements, corrections, "STOCK_MOVEMENT").filter(
      (movement) =>
        !rowWasCleared(
          clearances,
          movement,
          clearanceScopeForStockMovement(movement),
        ),
    );
    const visibleSales = visibleAfterClearances(clearances, sales, "SELLER");
    const visibleDraftSales = visibleAfterClearances(
      clearances,
      draftSales,
      "SELLER",
    );
    const visiblePayments = visibleAfterClearances(
      clearances,
      projectedPayments,
      "PAYMENT",
    );
    const visibleDailyEntries = visibleAfterClearances(
      clearances,
      projectedStockistEntries,
      "STOCKIST",
    );
    const visibleStockistEntries = effectiveStockistEntries(
      visibleStockMovements,
      visibleDailyEntries,
      parties,
    );
    const periodLabels = new Map(
      periods.map((period) => [period.id, period.label]),
    );
    const saleSettled = new Map();
    const paymentSettled = new Map();
    const visibleSaleIds = new Set(visibleSales.map((sale) => sale.id));
    const visiblePaymentIds = new Set(visiblePayments.map((payment) => payment.id));
    const visibleSettlements = projectAccountingRows(settlements, corrections, "SETTLEMENT").filter(
      (settlement) =>
        visibleSaleIds.has(settlement.saleId) &&
        visiblePaymentIds.has(settlement.paymentId),
    );
    for (const settlement of visibleSettlements) {
      saleSettled.set(
        settlement.saleId,
        (saleSettled.get(settlement.saleId) || 0n) +
          BigInt(settlement.amountPaise),
      );
      paymentSettled.set(
        settlement.paymentId,
        (paymentSettled.get(settlement.paymentId) || 0n) +
          BigInt(settlement.amountPaise),
      );
    }
    const salesById = new Map(visibleSales.map((sale) => [sale.id, sale]));
    const paymentsById = new Map(
      visiblePayments.map((payment) => [payment.id, payment]),
    );

    return serialize({
      organization,
      parties: parties.filter((party) => party.status === "ACTIVE"),
      archivedParties: parties.filter((party) => party.status === "ARCHIVED"),
      periods,
      stockMovements: visibleStockMovements.map((movement) => ({
        ...movement,
        partyName: movement.partyId
          ? partyNames.get(movement.partyId) || UNKNOWN_PARTY_NAME
          : null,
      })),
      stockistEntries: visibleStockistEntries,
      sales: visibleSales.map((sale) => {
        const settledPaise = saleSettled.get(sale.id) || 0n;
        return {
          ...sale,
          partyName: partyNames.get(sale.partyId) || UNKNOWN_PARTY_NAME,
          periodLabel: sale.periodId
            ? periodLabels.get(sale.periodId) || null
            : null,
          settledPaise,
          outstandingPaise: BigInt(sale.netPayablePaise) - settledPaise,
        };
      }),
      draftSales: visibleDraftSales.map((sale) => ({
        ...sale,
        partyName: partyNames.get(sale.partyId) || UNKNOWN_PARTY_NAME,
        periodLabel: sale.periodId
          ? periodLabels.get(sale.periodId) || null
          : null,
      })),
      payments: visiblePayments.map((payment) => {
        const settledPaise = paymentSettled.get(payment.id) || 0n;
        return {
          ...payment,
          partyName: partyNames.get(payment.partyId) || UNKNOWN_PARTY_NAME,
          periodLabel: payment.periodId
            ? periodLabels.get(payment.periodId) || null
            : null,
          settledPaise,
          availablePaise: BigInt(payment.totalAmountPaise) - settledPaise,
        };
      }),
      settlements: visibleSettlements.map((settlement) => ({
        ...settlement,
        saleReference:
          salesById.get(settlement.saleId)?.reference || "Unknown sale",
        paymentReference:
          paymentsById.get(settlement.paymentId)?.reference ||
          "Unknown payment",
      })),
      ledgerEntries,
      auditEvents,
      corrections,
      expenseCategories,
      expenseProfiles,
      expenseBills: projectedExpenseBills.map((bill) => {
        const profile = expenseProfiles.find((item) => item.id === bill.profileId);
        const category = profile
          ? expenseCategories.find((item) => item.id === profile.categoryId)
          : null;
        return {
          ...bill,
          profileName: profile?.name || "Unknown expense",
          categoryId: profile?.categoryId || "",
          categoryName: category?.name || "Expense",
        };
      }),
      expensePayments: projectedExpensePayments.map((payment) => {
        const profile = expenseProfiles.find((item) => item.id === payment.profileId);
        const category = profile
          ? expenseCategories.find((item) => item.id === profile.categoryId)
          : null;
        return {
          ...payment,
          profileName: profile?.name || "Unknown expense",
          categoryId: profile?.categoryId || "",
          categoryName: category?.name || "Expense",
        };
      }),
      customerBills: projectedCustomerBills.map((bill) => ({
        ...bill,
        partyName: partyNames.get(bill.partyId) || UNKNOWN_PARTY_NAME,
      })),
      summary,
      voidedTransactions: corrections.filter((row) => row.replacement?.voided === true).map((row) => ({
        entityType: row.entityType, entityId: row.entityId, createdAt: row.createdAt,
        previousSnapshot: row.previousSnapshot,
      })),
      voidedExpenseMonths: voidedExpenseMonths(corrections),
      insights: analyzeLotterySummary(summary),
    });
  }

  async function getVerifiedSummary({ organizationId, from, to }) {
    const scopedOrganizationId = requiredText(organizationId, "organizationId");
    const occurredAt = {};
    if (from) {
      const parsed = optionalDate(from, "from");
      occurredAt.gte = /^\d{4}-\d{2}-\d{2}$/.test(from)
        ? businessDayRange(parsed).startsAt : parsed;
    }
    if (to) {
      const parsed = optionalDate(to, "to");
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        occurredAt.lt = businessDayRange(parsed).endsAt;
      } else occurredAt.lte = parsed;
    }
    const upper = occurredAt.lt || occurredAt.lte;
    if (occurredAt.gte && upper &&
        (occurredAt.lt ? upper <= occurredAt.gte : upper < occurredAt.gte)) {
      throw accountingError("INVALID_PERIOD_RANGE", "to");
    }
    const dateFilter = Object.keys(occurredAt).length ? { occurredAt } : {};
    const [sales, payments, stockMovements, stockistEntries, parties, clearances, corrections, expenseBills, expensePayments, customerBills, expenseProfiles] = await Promise.all([
      prisma.foundationLotterySale.findMany({
        where: {
          organizationId: scopedOrganizationId,
          status: "POSTED",
          ...dateFilter,
        },
        orderBy: { occurredAt: "asc" },
      }),
      prisma.foundationLotteryPayment.findMany({
        where: {
          organizationId: scopedOrganizationId,
          status: "POSTED",
          ...dateFilter,
        },
        orderBy: { occurredAt: "asc" },
      }),
      prisma.foundationLotteryStockMovement.findMany({
        where: { organizationId: scopedOrganizationId, ...dateFilter },
        orderBy: { occurredAt: "asc" },
      }),
      prisma.foundationLotteryStockistEntry.findMany({
        where: { organizationId: scopedOrganizationId, ...dateFilter },
        orderBy: { occurredAt: "asc" },
      }),
      prisma.foundationAccountingParty.findMany({
        where: { organizationId: scopedOrganizationId },
      }),
      prisma.foundationLotteryEntryClearance.findMany({
        where: { organizationId: scopedOrganizationId },
      }),
      prisma.foundationAccountingCorrection.findMany({
        where: { organizationId: scopedOrganizationId },
        orderBy: [{ entityType: "asc" }, { entityId: "asc" }, { version: "asc" }],
      }),
      prisma.foundationAccountingExpenseBill.findMany({ where: { organizationId: scopedOrganizationId } }),
      prisma.foundationAccountingExpensePayment.findMany({ where: { organizationId: scopedOrganizationId, ...dateFilter } }),
      prisma.foundationAccountingCustomerBill.findMany({ where: { organizationId: scopedOrganizationId, ...dateFilter } }),
      prisma.foundationAccountingExpenseProfile.findMany({ where: { organizationId: scopedOrganizationId, status: "ACTIVE" } }),
    ]);
    const projectedPayments = projectAccountingRows(payments, corrections, "PAYMENT");
    const projectedStockistEntries = projectAccountingRows(
      stockistEntries,
      corrections,
      "STOCKIST_ENTRY",
      { includeVoided: true },
    );
    const visibleSales = visibleAfterClearances(clearances, sales, "SELLER");
    const visiblePayments = visibleAfterClearances(
      clearances,
      projectedPayments,
      "PAYMENT",
    );
    const visibleStockMovements = projectAccountingRows(stockMovements, corrections, "STOCK_MOVEMENT").filter(
      (movement) =>
        !rowWasCleared(
          clearances,
          movement,
          clearanceScopeForStockMovement(movement),
        ),
    );
    const visibleStockistEntries = visibleAfterClearances(
      clearances,
      projectedStockistEntries,
      "STOCKIST",
    );
    const effectiveEntries = effectiveStockistEntries(
      visibleStockMovements,
      visibleStockistEntries,
      parties,
    );
    const nonStockistMovements = visibleStockMovements.filter(
      (movement) =>
        !movement.partyId ||
        !new Set(["RECEIPT", "STOCKIST_RETURN"]).has(movement.movementType),
    );
    const saleInputs = visibleSales.map((sale) => {
      const input = {
        dispatchQuantity: sale.dispatchQuantity,
        returnQuantity: sale.returnQuantity,
        morningReturnQuantity: sale.morningReturnQuantity ?? 0,
        dayReturnQuantity: sale.dayReturnQuantity ?? sale.returnQuantity,
        eveningReturnQuantity: sale.eveningReturnQuantity ?? 0,
        ticketRatePaise: sale.ticketRatePaise,
        commissionPaise: sale.commissionPaise,
        tdsRateBps: sale.tdsRateBps,
      };
      const calculated = calculateLotterySale(input);
      const stored = [
        ["grossSalesPaise", sale.grossSalesPaise],
        ["commissionPaise", sale.commissionPaise],
        ["tdsPaise", sale.tdsPaise],
        ["netPayablePaise", sale.netPayablePaise],
        ["returnQuantity", sale.returnQuantity],
      ];
      if (
        stored.some(([field, value]) => calculated[field] !== String(value))
      ) {
        throw accountingError("DATA_INTEGRITY_ERROR", "sale");
      }
      return input;
    });
    const inScope = (row) => {
      const date = new Date(row.occurredAt);
      return (!occurredAt.gte || date >= occurredAt.gte) &&
        (!occurredAt.lte || date <= occurredAt.lte) && (!occurredAt.lt || date < occurredAt.lt);
    };
    const effectiveExpenseBills = projectRecurringExpenseBills(
      expenseProfiles, projectAccountingRows(expenseBills, corrections, "EXPENSE_BILL"),
      businessDateKey(to ? optionalDate(to, "to") : now()),
      voidedExpenseMonths(corrections),
    ).filter(inScope);
    return summarizeLotteryAccounting({
      sales: saleInputs,
      stockistEntries: effectiveEntries,
      customerBills: projectAccountingRows(customerBills, corrections, "CUSTOMER_BILL"),
      expenseBills: effectiveExpenseBills,
      expensePayments: projectAccountingRows(expensePayments, corrections, "EXPENSE_PAYMENT"),
      payments: visiblePayments.map((payment) => ({
        direction: payment.direction,
        totalAmountPaise: payment.totalAmountPaise,
        methodSplit: payment.methodSplit,
      })),
      stockMovements: [
        ...nonStockistMovements.map((movement) => ({
          type: movement.movementType,
          quantity: movement.quantity,
        })),
        ...effectiveEntries.flatMap((entry) => [
          ...(BigInt(entry.purchaseQuantity) > 0n
            ? [{ type: "RECEIPT", quantity: entry.purchaseQuantity }]
            : []),
          ...(BigInt(entry.totalReturnQuantity) > 0n
            ? [{ type: "STOCKIST_RETURN", quantity: entry.totalReturnQuantity }]
            : []),
        ]),
      ],
    });
  }

  async function analyzeVerifiedAccounting(scope) {
    const summary = await getVerifiedSummary(scope);
    return { summary, insights: analyzeLotterySummary(summary) };
  }

  return {
    analyzeVerifiedAccounting,
    clearDailyEntries,
    correctAccountingTransaction: accountingCorrectionService.correctAccountingTransaction,
    previewAccountingVoid: accountingVoidService.previewAccountingVoid,
    voidAccountingTransaction: accountingVoidService.voidAccountingTransaction,
    correctPostedSale,
    createDailySellerDraft,
    createExpenseCategory,
    createExpenseProfile,
    deleteExpenseCategory,
    createOrganization,
    createParty,
    createFinancialYearPeriod,
    createPeriod,
    deleteDailySellerDraft,
    getWorkspace,
    getVerifiedSummary,
    listOrganizations,
    previewSale,
    recordCustomerBill,
    recordExpenseBill,
    recordExpensePayment,
    recordPayment,
    recordSale,
    recordSettlement,
    recordStockMovement,
    saveDailyStockistEntry,
    postDailySellerDraft,
    updateOrganizationTdsRate,
    updateUserLedgerStorage,
    updateDailySellerDraft,
    updateExpenseCategory,
    updateExpenseProfile,
    updatePartyProfile,
    setPartyActive,
  };
}

export { createLotteryAccountingService, serialize };

