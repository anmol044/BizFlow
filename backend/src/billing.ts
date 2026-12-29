import { Prisma } from "@prisma/client";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
const D = Prisma.Decimal.clone({
  precision: 40,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});
const money = z.string().regex(/^\d{1,28}(\.\d{1,2})?$/);
const method = z.enum(["CASH", "CARD", "UPI"]);
export const payment = z.strictObject({
  requestId: z.uuid(),
  method,
  amount: money.refine((v) => new D(v).gt(0)),
});
const line = z.strictObject({
  productId: z.uuid().toLowerCase(),
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,3})?$/)
    .refine((v) => new D(v).gt(0)),
  price: money,
  discount: money.default("0"),
  taxRate: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,2})?$/)
    .refine((v) => new D(v).lte(100))
    .default("0"),
});
const original = z.strictObject({
  requestId: z.uuid(),
  customerId: z.uuid().optional(),
  dueDate: z.iso.date().optional(),
  customer: z.string().trim().max(120).default(""),
  method: z.enum(["CASH", "CARD", "UPI", "CREDIT"]),
  paid: money,
  lines: z
    .array(line)
    .min(1)
    .max(50)
    .refine(
      (rows) => new Set(rows.map((r) => r.productId)).size === rows.length,
    ),
});
export const heldInput = original
  .omit({ method: true, paid: true })
  .extend({ revision: z.number().int().positive().optional() });
export const sale = z.union([
  original,
  heldInput.extend({
    tender: z.strictObject({ cash: money, upi: money, card: money }),
  }),
]);
type Method = z.infer<typeof method>;
export function allocate(total: Prisma.Decimal, input: z.infer<typeof sale>) {
  const payments: { method: Method; amount: string }[] = [];
  if ("method" in input) {
    if (total.lt(input.paid)) throw new Refused("OVERPAYMENT");
    if ((input.method === "CREDIT") !== new D(input.paid).isZero())
      throw new Refused("CHECK_PAYMENT_METHOD");
    if (input.method !== "CREDIT")
      payments.push({ method: input.method, amount: input.paid });
    return {
      payments,
      paid: input.paid,
      cashTendered: input.method === "CASH" ? input.paid : null,
      cashChange: "0",
    };
  }
  const { cash, upi, card } = input.tender;
  const digital = new D(upi).plus(card);
  if (digital.gt(total)) throw new Refused("DIGITAL_OVERPAYMENT");
  const applied = D.min(cash, new D(total).minus(digital));
  const change = new D(cash).minus(applied);
  for (const [method, value] of [
    ["CASH", applied],
    ["UPI", upi],
    ["CARD", card],
  ] as const) {
    if (new D(value).gt(0))
      payments.push({ method, amount: new D(value).toFixed(2) });
  }
  return {
    payments,
    paid: digital.plus(applied).toFixed(2),
    cashTendered: cash,
    cashChange: change.toFixed(2),
  };
}
export class Refused extends Error {}
type Tx = Prisma.TransactionClient;
type Scope = { businessId: string; actorId: string };
export function amounts(
  price: string,
  quantity: string,
  discount: string,
  rate: string,
) {
  const net = new D(price).times(quantity).toDecimalPlaces(2).minus(discount);
  if (net.lt(0)) throw new Refused("DISCOUNT_EXCEEDS_LINE");
  const tax = net.times(rate).div(100).toDecimalPlaces(2);
  return { tax: tax.toFixed(2), amount: net.plus(tax).toFixed(2) };
}
export async function checkout(
  tx: Tx,
  scope: Scope,
  input: z.infer<typeof sale>,
  exchange = "0",
) {
  const { businessId, actorId } = scope;
  // Serialize number allocation and replay checks per business.
  await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId}::uuid FOR UPDATE`;
  const { requestId, customerId } = input;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  const prior = await tx.sale.findFirst({ where: { businessId, requestId } });
  if (prior) {
    if (prior.actorId !== actorId || prior.fingerprint !== fingerprint)
      throw new Refused("REQUEST_ID_REUSED");
    return prior.id;
  }
  const customer = customerId
    ? (
        await tx.customer.findFirstOrThrow({
          where: { businessId, id: customerId, archivedAt: null },
        })
      ).name
    : input.customer;
  if ("revision" in input && input.revision) {
    const closed = await tx.heldBill.updateMany({
      where: {
        id: requestId,
        ...scope,
        revision: input.revision,
        closedAt: null,
      },
      data: { closedAt: new Date(), draft: {} },
    });
    if (!closed.count) throw new Refused("PARKED_BILL_CHANGED");
  } else if (
    await tx.heldBill.findUnique({
      where: { id: requestId },
      select: { id: true },
    })
  )
    throw new Refused("REQUEST_ID_REUSED");
  const shop = await tx.business.update({
    where: { id: businessId, archivedAt: null },
    data: { invoiceSequence: { increment: 1 } },
  });
  const number = "BF-" + String(shop.invoiceSequence).padStart(6, "0");
  const items = [];
  let total = new D(0);
  for (const row of [...input.lines].sort((a, b) =>
    a.productId.localeCompare(b.productId),
  )) {
    const { productId, quantity, discount, taxRate } = row;
    const [p] = await tx.product.updateManyAndReturn({
      where: {
        businessId,
        id: productId,
        archivedAt: null,
        kind: new D(quantity).isInteger() ? undefined : { not: "PACKAGED" },
        sellingPrice: row.price,
        stock: { gte: quantity },
      },
      data: { stock: { decrement: quantity } },
    });
    if (!p) throw new Refused("CHECK_PRICE_AND_STOCK");
    const price = p.sellingPrice.toFixed(2);
    const { tax, amount } = amounts(price, quantity, discount, taxRate);
    total = total.plus(amount);
    items.push({
      businessId,
      productId,
      quantity,
      discount,
      taxRate,
      tax,
      amount,
      price,
      cost: p.purchasePrice,
      packaged: p.kind === "PACKAGED",
      name: p.name,
      sku: p.sku,
      unit: p.unit,
    });
    await tx.stockMovement.create({
      data: {
        ...scope,
        productId,
        reason: "Sale " + number,
        delta: new D(quantity).negated().toFixed(3),
        balance: p.stock,
      },
    });
  }
  const {
    payments,
    paid: tendered,
    cashTendered,
    cashChange,
  } = allocate(total.minus(exchange), input);
  const paid = new D(tendered).plus(exchange).toFixed(2);
  if (total.gt(paid) && !customerId)
    throw new Refused("CUSTOMER_PROFILE_REQUIRED");
  const invoice = await tx.sale.create({
    data: {
      ...scope,
      requestId,
      fingerprint,
      number,
      customer,
      customerId,
      cashTendered,
      cashChange,
      dueDate: total.gt(paid) && input.dueDate ? new Date(input.dueDate) : null,
      paid,
      total: total.toFixed(2),
      seller: shop.name,
      sellerPhone: shop.phone,
      sellerGstin: shop.gstin,
      receiptTagline: shop.receiptTagline,
      receiptFooter: shop.receiptFooter,
      address: shop.address,
    },
  });
  await tx.saleItem.createMany({
    data: items.map((item) => ({ ...item, saleId: invoice.id })),
  });
  if (new D(exchange).gt(0))
    await tx.payment.create({
      data: {
        ...scope,
        saleId: invoice.id,
        requestId: randomUUID(),
        amount: exchange,
        method: "EXCHANGE",
      },
    });
  if (payments.length)
    await tx.payment.createMany({
      data: payments.map((part, index) => ({
        ...scope,
        ...part,
        requestId: index === 0 ? requestId : randomUUID(),
        saleId: invoice.id,
      })),
    });
  await tx.auditLog.create({
    data: { ...scope, action: "invoice.created", targetId: invoice.id },
  });
  return invoice.id;
}
export async function settle(
  tx: Tx,
  scope: Scope,
  id: string,
  input: z.infer<typeof payment> | { reason: string },
) {
  const { businessId } = scope;
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${id}::uuid AND "businessId"=${businessId}::uuid FOR UPDATE`;
  const current = await tx.sale.findFirstOrThrow({
    where: { businessId, id },
    include: { items: { orderBy: { productId: "asc" } }, payments: true },
  });
  if (current.cancelledAt) throw new Refused("ALREADY_CANCELLED");
  if (
    !("amount" in input) &&
    (current.originalTotal ||
      (await tx.creditNote.findFirst({
        where: { businessId, replacementId: id },
      })) ||
      (await tx.cancellation.findFirst({
        where: { businessId, saleId: id, status: "PENDING" },
      })))
  )
    throw new Refused("REVIEW_REQUEST_OR_USE_RETURN");
  if ("amount" in input) {
    const previous = current.payments.find(
      (p) => p.requestId === input.requestId.toLowerCase(),
    );
    if (previous) {
      if (
        previous.actorId !== scope.actorId ||
        !previous.amount.eq(input.amount) ||
        previous.method !== input.method
      )
        throw new Refused("REQUEST_ID_REUSED");
      return;
    }
    const updated = new D(current.paid.toFixed(2)).plus(input.amount);
    if (updated.gt(current.total.toFixed(2))) throw new Refused("OVERPAYMENT");
    await tx.payment.create({ data: { ...scope, ...input, saleId: id } });
    await tx.sale.update({
      where: { businessId, id },
      data: { paid: updated.toFixed(2) },
    });
  } else {
    for (const item of current.items) {
      const [p] = await tx.product.updateManyAndReturn({
        where: {
          id: item.productId,
          businessId,
          stock: {
            lte: new D("999999999999.999")
              .minus(item.quantity.toFixed(3))
              .toFixed(3),
          },
        },
        data: { stock: { increment: item.quantity }, archivedAt: null },
      });
      if (!p) throw new Refused("STOCK_CAPACITY_EXCEEDED");
      await tx.stockMovement.create({
        data: {
          ...scope,
          productId: p.id,
          delta: item.quantity,
          balance: p.stock,
          reason: "Reversal " + current.number,
        },
      });
    }
    const restored = current.payments
      .filter((p) => p.method === "STORE_CREDIT")
      .reduce((sum, p) => sum.plus(p.amount.toString()), new D(0));
    if (current.customerId && restored.gt(0)) {
      const amount = restored.toFixed(2);
      await tx.customerCollection.create({
        data: {
          ...scope,
          customerId: current.customerId,
          method: "RESTORE",
          amount,
          creditDelta: amount,
          requestId: randomUUID(),
          allocations: [{ saleId: id, number: current.number, amount }],
        },
      });
    }
    for (const p of current.payments)
      await tx.payment.create({
        data: {
          ...scope,
          saleId: id,
          method: p.method,
          requestId: randomUUID(),
          amount: p.amount.negated(),
          reversalOf: p.id,
        },
      });
    await tx.sale.update({
      where: { businessId, id },
      data: { paid: 0, cancelledAt: new Date(), reason: input.reason },
    });
  }
  await tx.auditLog.create({
    data: {
      ...scope,
      action: "amount" in input ? "payment.recorded" : "invoice.cancelled",
      targetId: id,
    },
  });
}
