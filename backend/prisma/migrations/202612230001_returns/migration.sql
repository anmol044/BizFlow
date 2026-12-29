-- DropForeignKey
BEGIN;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "originalTotal" DECIMAL(30,2);

-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "damaged" DECIMAL(15,3) NOT NULL DEFAULT 0,
ADD COLUMN     "packaged" BOOLEAN,
ADD COLUMN     "returned" DECIMAL(15,3) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "replacementId" UUID,
    "actorId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "amount" DECIMAL(30,2) NOT NULL,
    "reduced" DECIMAL(30,2) NOT NULL,
    "restored" DECIMAL(30,2) NOT NULL,
    "applied" DECIMAL(30,2) NOT NULL,
    "refund" DECIMAL(30,2) NOT NULL,
    "collected" DECIMAL(30,2) NOT NULL,
    "method" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cancellation" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "reviewerId" UUID,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Cancellation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditNote_businessId_saleId_idx" ON "CreditNote"("businessId", "saleId");

-- CreateIndex
CREATE INDEX "CreditNote_businessId_replacementId_idx" ON "CreditNote"("businessId", "replacementId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_requestId_key" ON "CreditNote"("businessId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_number_key" ON "CreditNote"("businessId", "number");

-- CreateIndex
CREATE INDEX "Cancellation_businessId_saleId_idx" ON "Cancellation"("businessId", "saleId");

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_businessId_saleId_fkey" FOREIGN KEY ("businessId", "saleId") REFERENCES "Sale"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_businessId_replacementId_fkey" FOREIGN KEY ("businessId", "replacementId") REFERENCES "Sale"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cancellation" ADD CONSTRAINT "Cancellation_businessId_saleId_fkey" FOREIGN KEY ("businessId", "saleId") REFERENCES "Sale"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cancellation" ADD CONSTRAINT "Cancellation_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cancellation" ADD CONSTRAINT "Cancellation_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Payment" DROP CONSTRAINT "Payment_check", ADD CONSTRAINT "Payment_check" CHECK ("method" IN ('CASH','UPI','CARD','STORE_CREDIT','EXCHANGE') AND (("amount">0 AND "reversalOf" IS NULL) OR ("amount"<0 AND "reversalOf" IS NOT NULL)));
ALTER TABLE "SaleItem" ADD CHECK ("returned" BETWEEN 0 AND quantity AND damaged BETWEEN 0 AND returned);
ALTER TABLE "CreditNote" ADD CHECK ("amount"=reduced+restored+applied+refund AND least(reduced,restored,applied,refund,collected)>=0 AND method IN ('CASH','CARD','UPI'));
CREATE UNIQUE INDEX "pending_cancellation" ON "Cancellation" ("businessId","saleId") WHERE status='PENDING';
ALTER TABLE "Cancellation" ADD CHECK ((status='PENDING' AND "reviewerId" IS NULL AND "decidedAt" IS NULL) OR (status IN ('APPROVED','REJECTED') AND "reviewerId" IS NOT NULL AND "reviewerId"<>"actorId" AND "decidedAt" IS NOT NULL));
COMMIT;
