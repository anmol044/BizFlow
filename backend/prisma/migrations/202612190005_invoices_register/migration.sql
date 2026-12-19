-- CreateEnum
CREATE TYPE "BillPaymentStatus" AS ENUM ('PAID', 'PARTIAL', 'DUE');

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "amountDue" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "amountPaid" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "paymentStatus" "BillPaymentStatus" NOT NULL DEFAULT 'PAID';

-- CreateTable
CREATE TABLE "BillSettlement" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "ledgerEntryId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillSettlement_billId_idx" ON "BillSettlement"("billId");

-- CreateIndex
CREATE INDEX "BillSettlement_ledgerEntryId_idx" ON "BillSettlement"("ledgerEntryId");

-- CreateIndex
CREATE INDEX "BillSettlement_businessId_createdAt_idx" ON "BillSettlement"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "Bill_businessId_createdByUserId_createdAt_idx" ON "Bill"("businessId", "createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "Bill_businessId_paymentStatus_idx" ON "Bill"("businessId", "paymentStatus");

-- CreateIndex
CREATE INDEX "Bill_businessId_customerId_paymentStatus_idx" ON "Bill"("businessId", "customerId", "paymentStatus");

-- AddForeignKey
ALTER TABLE "BillSettlement" ADD CONSTRAINT "BillSettlement_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSettlement" ADD CONSTRAINT "BillSettlement_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSettlement" ADD CONSTRAINT "BillSettlement_ledgerEntryId_fkey" FOREIGN KEY ("ledgerEntryId") REFERENCES "CustomerLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill existing Bill rows from checkout BillPayment records
UPDATE "Bill" b
SET
  "amountDue" = LEAST(b."grandTotal", u.udhaar_sum),
  "amountPaid" = GREATEST(0, b."grandTotal" - LEAST(b."grandTotal", u.udhaar_sum)),
  "paymentStatus" = CASE
    WHEN LEAST(b."grandTotal", u.udhaar_sum) = 0 THEN 'PAID'::"BillPaymentStatus"
    WHEN b."grandTotal" - LEAST(b."grandTotal", u.udhaar_sum) > 0 THEN 'PARTIAL'::"BillPaymentStatus"
    ELSE 'DUE'::"BillPaymentStatus"
  END
FROM (
  SELECT b2."id" AS bill_id, COALESCE(SUM(CASE WHEN p."method" = 'UDHAAR' THEN p."amount" ELSE 0 END), 0) AS udhaar_sum
  FROM "Bill" b2
  LEFT JOIN "BillPayment" p ON p."billId" = b2."id"
  GROUP BY b2."id"
) u
WHERE b."id" = u.bill_id;
