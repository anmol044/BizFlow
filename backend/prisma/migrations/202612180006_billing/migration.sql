-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "invoiceSequence" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Sale" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "seller" TEXT NOT NULL,
    "address" TEXT,
    "customer" TEXT NOT NULL,
    "total" DECIMAL(30,2) NOT NULL,
    "paid" DECIMAL(30,2) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleItem" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "cost" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(30,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "tax" DECIMAL(30,2) NOT NULL,
    "amount" DECIMAL(30,2) NOT NULL,

    CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "amount" DECIMAL(30,2) NOT NULL,
    "reversalOf" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Sale_businessId_createdAt_idx" ON "Sale"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_businessId_id_key" ON "Sale"("businessId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_businessId_number_key" ON "Sale"("businessId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_businessId_requestId_key" ON "Sale"("businessId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleItem_businessId_saleId_productId_key" ON "SaleItem"("businessId", "saleId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_reversalOf_key" ON "Payment"("reversalOf");

-- CreateIndex
CREATE INDEX "Payment_businessId_saleId_idx" ON "Payment"("businessId", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_businessId_requestId_key" ON "Payment"("businessId", "requestId");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_businessId_saleId_fkey" FOREIGN KEY ("businessId", "saleId") REFERENCES "Sale"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_businessId_productId_fkey" FOREIGN KEY ("businessId", "productId") REFERENCES "Product"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_businessId_saleId_fkey" FOREIGN KEY ("businessId", "saleId") REFERENCES "Sale"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CHECK ("total" >= "paid" AND "paid" >= 0);
ALTER TABLE "SaleItem" ADD CHECK ("quantity" > 0 AND "discount" >= 0 AND "amount" >= 0 AND "tax" >= 0 AND "taxRate" BETWEEN 0 AND 100);
ALTER TABLE "Payment" ADD CHECK ("method" IN ('CASH','UPI','CARD') AND (("amount" > 0 AND "reversalOf" IS NULL) OR ("amount" < 0 AND "reversalOf" IS NOT NULL)));
ALTER TABLE "Payment" ADD FOREIGN KEY ("reversalOf") REFERENCES "Payment"("id");
