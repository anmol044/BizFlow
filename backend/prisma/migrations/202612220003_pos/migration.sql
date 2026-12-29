ALTER TABLE "Sale" ADD COLUMN "cashTendered" DECIMAL(30,2),
 ADD COLUMN "cashChange" DECIMAL(30,2) NOT NULL DEFAULT 0,
 ADD CONSTRAINT "valid_change" CHECK ("cashChange" >= 0 AND "cashChange" <= COALESCE("cashTendered",0));
CREATE TABLE "HeldBill" (
 "id" UUID PRIMARY KEY,
 "businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "revision" INTEGER NOT NULL DEFAULT 1,
 "draft" JSONB NOT NULL,
 "closedAt" TIMESTAMP(3),
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "HeldBill_businessId_actorId_closedAt_updatedAt_idx" ON "HeldBill"("businessId","actorId","closedAt","updatedAt");
