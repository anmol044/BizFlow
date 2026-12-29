-- Preserve prior expenses as posted.
BEGIN;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "actorId" UUID,
ADD COLUMN     "cadence" TEXT,
ADD COLUMN     "hasReceipt" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "nextDate" DATE,
ADD COLUMN     "receipt" BYTEA,
ADD COLUMN     "reviewReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewerId" UUID,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'POSTED',
ADD COLUMN     "subcategory" TEXT,
ADD COLUMN     "templateId" UUID,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voiderId" UUID;

-- CreateIndex
CREATE INDEX "Expense_businessId_actorId_date_idx" ON "Expense"("businessId", "actorId", "date");

-- CreateIndex
CREATE INDEX "Expense_businessId_nextDate_idx" ON "Expense"("businessId", "nextDate");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_businessId_id_key" ON "Expense"("businessId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_businessId_templateId_date_key" ON "Expense"("businessId", "templateId", "date");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_voiderId_fkey" FOREIGN KEY ("voiderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_businessId_templateId_fkey" FOREIGN KEY ("businessId", "templateId") REFERENCES "Expense"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Expense" ADD CHECK (
 status IN ('PENDING','POSTED','REJECTED','VOID') AND
 ("actorId" IS NOT NULL OR status IN ('POSTED','VOID')) AND
 ("reviewerId" IS NULL OR "reviewerId" <> "actorId") AND
 (("reviewerId" IS NULL) = ("reviewedAt" IS NULL)) AND
 (status <> 'PENDING' OR "reviewerId" IS NULL) AND
 (status <> 'REJECTED' OR ("reviewerId" IS NOT NULL AND "reviewReason" IS NOT NULL)) AND
 ((status = 'VOID' AND "voiderId" IS NOT NULL AND "voidedAt" IS NOT NULL AND "voidReason" IS NOT NULL)
 OR (status <> 'VOID' AND "voiderId" IS NULL AND "voidedAt" IS NULL AND "voidReason" IS NULL)) AND
 ("hasReceipt" = (receipt IS NOT NULL)) AND
 (receipt IS NULL OR octet_length(receipt) <= 1048576) AND
 (cadence IS NULL OR cadence IN ('WEEKLY','MONTHLY')) AND
 ("nextDate" IS NULL OR (status='POSTED' AND cadence IS NOT NULL AND "nextDate">date))
);
COMMIT;
