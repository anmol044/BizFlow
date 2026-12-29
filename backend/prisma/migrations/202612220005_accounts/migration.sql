-- DropForeignKey
BEGIN;
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_check",
ADD CONSTRAINT "Payment_check" CHECK ("method" IN ('CASH','UPI','CARD','STORE_CREDIT') AND (("amount">0 AND "reversalOf" IS NULL) OR ("amount"<0 AND "reversalOf" IS NOT NULL)));

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "freight" DECIMAL(30,2) NOT NULL DEFAULT 0,
ADD COLUMN     "payableTotal" DECIMAL(30,2);

-- AlterTable
ALTER TABLE "PurchaseItem" ADD COLUMN     "freightShare" DECIMAL(30,2),
ADD COLUMN     "landedCost" DECIMAL(14,2);

-- CreateTable
CREATE TABLE "CustomerCollection" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amount" DECIMAL(30,2) NOT NULL,
    "method" TEXT NOT NULL,
    "creditDelta" DECIMAL(30,2) NOT NULL,
    "allocations" JSONB NOT NULL,

    CONSTRAINT "CustomerCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "purchaseId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cash" DECIMAL(30,2) NOT NULL,
    "upi" DECIMAL(30,2) NOT NULL,
    "card" DECIMAL(30,2) NOT NULL,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerCollection_businessId_customerId_idx" ON "CustomerCollection"("businessId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerCollection_businessId_requestId_key" ON "CustomerCollection"("businessId", "requestId");

-- CreateIndex
CREATE INDEX "SupplierPayment_businessId_purchaseId_idx" ON "SupplierPayment"("businessId", "purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_businessId_requestId_key" ON "SupplierPayment"("businessId", "requestId");

-- AddForeignKey
ALTER TABLE "CustomerCollection" ADD CONSTRAINT "CustomerCollection_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCollection" ADD CONSTRAINT "CustomerCollection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_businessId_purchaseId_fkey" FOREIGN KEY ("businessId", "purchaseId") REFERENCES "Purchase"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Purchase" ADD CHECK ("freight">=0 AND ("payableTotal" IS NULL OR ("receivedAt" IS NOT NULL AND "payableTotal"="total"+"freight")));
ALTER TABLE "SupplierPayment" ADD CHECK ("cash">=0 AND "upi">=0 AND "card">=0 AND "cash"+"upi"+"card">0);
ALTER TABLE "CustomerCollection" ADD CHECK ("amount">0 AND (
 ("method" IN ('CASH','UPI','CARD') AND "creditDelta" BETWEEN 0 AND "amount")
 OR ("method"='STORE_CREDIT' AND "creditDelta"=-"amount")
 OR ("method"='RESTORE' AND "creditDelta"="amount")));
COMMIT;
