import {database} from "../src/database.js";
import "dotenv/config";
import { Prisma } from "@prisma/client";
import {
  ensureDefaultAccounts,
  mapExpenseCategoryToAccountCode,
  mapPaymentMethodToAccountCode,
  postJournalEntry,
  reverseJournalEntry,
  type JournalLineInput,
} from "../src/accounting.js";

const db = database(process.env.DATABASE_URL);
const ZERO = new Prisma.Decimal(0);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

async function backfillBusiness(businessId: string, name: string, isGstRegistered: boolean) {
  await ensureDefaultAccounts(db, businessId);

  const fallbackActor = await db.businessMember.findFirst({
    where: { businessId, isActive: true },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: { userId: true },
  });
  const existingKeys = new Set(
    (
      await db.journalEntry.findMany({
        where: { businessId, sourceId: { not: null } },
        select: { sourceType: true, sourceId: true },
      })
    ).map((e) => `${e.sourceType}:${e.sourceId}`),
  );

  let postedCount = 0;

  // 1. Backfill Purchases (if any created before accounting hooks).
  const purchases = await db.purchase.findMany({
    where: { businessId, status: "COMPLETED" },
    include: { payments: true },
    orderBy: [{ purchaseDate: "asc" }, { createdAt: "asc" }],
  });
  for (const p of purchases) {
    if (existingKeys.has(`PURCHASE:${p.id}`)) continue;
    const invDebit = isGstRegistered
      ? p.subtotalExTax.plus(p.freightAmount)
      : p.grandTotal;
    const lines: JournalLineInput[] = [
      { accountCode: "1200", debit: invDebit, memo: p.purchaseNumber },
    ];
    if (isGstRegistered && p.totalInputGst.gt(ZERO)) {
      lines.push({
        accountCode: "1300",
        debit: p.totalInputGst,
        memo: p.purchaseNumber,
      });
    }
    const creditMap = new Map<string, Prisma.Decimal>();
    for (const pay of p.payments) {
      const code = mapPaymentMethodToAccountCode(pay.method);
      creditMap.set(code, (creditMap.get(code) ?? ZERO).plus(pay.amount));
    }
    for (const [code, amt] of creditMap.entries()) {
      lines.push({ accountCode: code, credit: amt, memo: p.purchaseNumber });
    }
    await postJournalEntry(db, {
      businessId,
      entryDate: p.purchaseDate,
      sourceType: "PURCHASE",
      sourceId: p.id,
      description: `Backfill Purchase ${p.purchaseNumber}`,
      createdByUserId: p.createdByUserId,
      lines,
    });
    existingKeys.add(`PURCHASE:${p.id}`);
    postedCount++;
  }

  // 2. Backfill Supplier payments.
  const supplierPayments = await db.supplierLedgerEntry.findMany({
    where: { businessId, entryType: "PAYMENT_MADE" },
    include: { supplier: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  for (const sp of supplierPayments) {
    if (existingKeys.has(`SUPPLIER_PAYMENT:${sp.id}`) || !sp.paymentMethod) {
      continue;
    }
    await postJournalEntry(db, {
      businessId,
      entryDate: sp.createdAt,
      sourceType: "SUPPLIER_PAYMENT",
      sourceId: sp.id,
      description: `Backfill supplier payment to ${sp.supplier.name}`,
      createdByUserId: sp.createdByUserId,
      lines: [
        { accountCode: "2010", debit: sp.amount },
        {
          accountCode: mapPaymentMethodToAccountCode(sp.paymentMethod),
          credit: sp.amount,
        },
      ],
    });
    existingKeys.add(`SUPPLIER_PAYMENT:${sp.id}`);
    postedCount++;
  }

  // 3. Backfill Bills (SALE + COGS).
  const bills = await db.bill.findMany({
    where: { businessId, status: "COMPLETED" },
    include: { payments: true, items: true },
    orderBy: { createdAt: "asc" },
  });
  for (const bill of bills) {
    if (!existingKeys.has(`SALE:${bill.id}`) && bill.grandTotal.gt(ZERO)) {
      const debitMap = new Map<string, Prisma.Decimal>();
      for (const pay of bill.payments) {
        const code = mapPaymentMethodToAccountCode(pay.method);
        debitMap.set(code, (debitMap.get(code) ?? ZERO).plus(pay.amount));
      }
      const lines: JournalLineInput[] = [];
      for (const [code, amt] of debitMap.entries()) {
        lines.push({ accountCode: code, debit: amt, memo: bill.billNumber });
      }
      if (isGstRegistered && bill.totalGst.gt(ZERO)) {
        lines.push({
          accountCode: "4010",
          credit: bill.taxableValue,
          memo: bill.billNumber,
        });
        lines.push({
          accountCode: "2100",
          credit: bill.totalGst,
          memo: bill.billNumber,
        });
      } else {
        lines.push({
          accountCode: "4010",
          credit: bill.grandTotal,
          memo: bill.billNumber,
        });
      }
      await postJournalEntry(db, {
        businessId,
        entryDate: bill.createdAt,
        sourceType: "SALE",
        sourceId: bill.id,
        description: `Backfill Sale ${bill.billNumber}`,
        createdByUserId: bill.createdByUserId,
        lines,
      });
      existingKeys.add(`SALE:${bill.id}`);
      postedCount++;
    }

    if (!existingKeys.has(`COGS:${bill.id}`)) {
      let totalCogs = ZERO;
      for (const item of bill.items) {
        if (item.unitCostSnapshot && item.unitCostSnapshot.gt(ZERO)) {
          totalCogs = totalCogs.plus(
            item.unitCostSnapshot.mul(item.qty).toDecimalPlaces(2, HALF_UP),
          );
        }
      }
      if (totalCogs.gt(ZERO)) {
        await postJournalEntry(db, {
          businessId,
          entryDate: bill.createdAt,
          sourceType: "COGS",
          sourceId: bill.id,
          description: `Backfill COGS ${bill.billNumber}`,
          createdByUserId: bill.createdByUserId,
          lines: [
            { accountCode: "5010", debit: totalCogs, memo: bill.billNumber },
            { accountCode: "1200", credit: totalCogs, memo: bill.billNumber },
          ],
        });
        existingKeys.add(`COGS:${bill.id}`);
        postedCount++;
      }
    }
  }

  // 4. Backfill Customer Udhaar payments.
  const customerPayments = await db.customerLedgerEntry.findMany({
    where: { businessId, entryType: "PAYMENT_RECEIVED" },
    include: { customer: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  for (const cp of customerPayments) {
    if (existingKeys.has(`CUSTOMER_PAYMENT:${cp.id}`) || !cp.paymentMethod) {
      continue;
    }
    await postJournalEntry(db, {
      businessId,
      entryDate: cp.createdAt,
      sourceType: "CUSTOMER_PAYMENT",
      sourceId: cp.id,
      description: `Backfill Udhaar payment from ${cp.customer.name}`,
      createdByUserId: cp.createdByUserId,
      lines: [
        {
          accountCode: mapPaymentMethodToAccountCode(cp.paymentMethod),
          debit: cp.amount,
        },
        { accountCode: "1100", credit: cp.amount },
      ],
    });
    existingKeys.add(`CUSTOMER_PAYMENT:${cp.id}`);
    postedCount++;
  }

  // 5. Backfill Daily Expenses (+ void reversals).
  const expenses = await db.expense.findMany({
    where: { businessId },
    orderBy: [{ incurredAt: "asc" }, { createdAt: "asc" }],
  });
  for (const exp of expenses) {
    let origId: string | null = null;
    if (!existingKeys.has(`EXPENSE:${exp.id}`)) {
      const created = await postJournalEntry(db, {
        businessId,
        entryDate: exp.incurredAt,
        sourceType: "EXPENSE",
        sourceId: exp.id,
        description: exp.note
          ? `Backfill Expense: ${exp.note}`
          : `Backfill Expense: ${exp.category}`,
        createdByUserId: exp.createdByUserId,
        lines: [
          {
            accountCode: mapExpenseCategoryToAccountCode(exp.category),
            debit: exp.amount,
          },
          {
            accountCode: mapPaymentMethodToAccountCode(exp.paymentMethod),
            credit: exp.amount,
          },
        ],
      });
      origId = created.id;
      existingKeys.add(`EXPENSE:${exp.id}`);
      postedCount++;
    }
    if (exp.isVoided && !existingKeys.has(`EXPENSE_VOID:${exp.id}`)) {
      const orig =
        origId ??
        (
          await db.journalEntry.findFirst({
            where: { businessId, sourceType: "EXPENSE", sourceId: exp.id },
            select: { id: true },
          })
        )?.id;
      const actor = exp.voidedByUserId ?? exp.createdByUserId ?? fallbackActor?.userId;
      if (orig && actor) {
        await reverseJournalEntry(db, {
          businessId,
          journalEntryId: orig,
          sourceType: "EXPENSE_VOID",
          sourceId: exp.id,
          reason: `Backfill voided expense: ${exp.voidReason ?? "voided"}`,
          createdByUserId: actor,
          entryDate: exp.voidedAt ?? exp.incurredAt,
        });
        existingKeys.add(`EXPENSE_VOID:${exp.id}`);
        postedCount++;
      }
    }
  }

  // Print trial balance check.
  const agg = await db.journalLine.aggregate({
    where: { journalEntry: { businessId } },
    _sum: { debit: true, credit: true },
  });
  const totalDebits = agg._sum.debit ?? ZERO;
  const totalCredits = agg._sum.credit ?? ZERO;
  const diff = totalDebits.minus(totalCredits);
  console.log(
    `[${name}] posted=${postedCount} debits=${totalDebits.toFixed(2)} credits=${totalCredits.toFixed(2)} diff=${diff.toFixed(2)}`,
  );
}

async function main() {
  const businesses = await db.business.findMany({
    where: { archivedAt: null },
    select: { id: true, name: true, isGstRegistered: true },
    orderBy: { createdAt: "asc" },
  });
  console.log(`Found ${businesses.length} active business(es).`);
  for (const b of businesses) {
    await backfillBusiness(b.id, b.name, b.isGstRegistered);
  }
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
