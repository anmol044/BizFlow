-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "minimum" DECIMAL(15,3) NOT NULL DEFAULT 0,
ADD COLUMN     "purchasePrice" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "sellingPrice" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "stock" DECIMAL(15,3) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "delta" DECIMAL(15,3) NOT NULL,
    "balance" DECIMAL(15,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockMovement_businessId_productId_createdAt_idx" ON "StockMovement"("businessId", "productId", "createdAt");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_productId_fkey" FOREIGN KEY ("businessId", "productId") REFERENCES "Product"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "product_nonnegative" CHECK ("stock" >= 0 AND "minimum" >= 0 AND "purchasePrice" >= 0 AND "sellingPrice" >= 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT "valid_movement" CHECK ("balance" >= 0 AND "delta" <> 0);
