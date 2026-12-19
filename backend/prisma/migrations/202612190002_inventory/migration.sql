-- CreateEnum
CREATE TYPE "CatalogSource" AS ENUM ('SEED', 'ADMIN');

-- CreateEnum
CREATE TYPE "PackUnit" AS ENUM ('g', 'kg', 'ml', 'L', 'pcs', 'pack');

-- CreateEnum
CREATE TYPE "BaseUnit" AS ENUM ('pcs', 'kg', 'L');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('PACKAGED', 'LOOSE');

-- CreateEnum
CREATE TYPE "StockReason" AS ENUM ('STOCK_IN', 'SALE', 'ADJUSTMENT', 'DAMAGE');

-- CreateTable
CREATE TABLE "CatalogProduct" (
    "id" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "isLoosePreset" BOOLEAN NOT NULL DEFAULT false,
    "defaultGstRatePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "hsnCode" TEXT,
    "source" "CatalogSource" NOT NULL DEFAULT 'SEED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogVariant" (
    "id" UUID NOT NULL,
    "catalogProductId" UUID NOT NULL,
    "packLabel" TEXT NOT NULL,
    "unit" "PackUnit" NOT NULL,
    "barcode" TEXT,
    "referenceMrp" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreProduct" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "catalogVariantId" UUID,
    "itemType" "ItemType" NOT NULL,
    "brand" TEXT,
    "name" TEXT NOT NULL,
    "packLabel" TEXT,
    "category" TEXT,
    "barcode" TEXT,
    "hsnCode" TEXT,
    "baseUnit" "BaseUnit" NOT NULL,
    "currentQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "mrp" DECIMAL(12,2),
    "sellingPrice" DECIMAL(12,2) NOT NULL,
    "lastPurchasePrice" DECIMAL(12,2),
    "purchasePriceIsTaxInclusive" BOOLEAN NOT NULL DEFAULT false,
    "gstRatePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "priceIsTaxInclusive" BOOLEAN NOT NULL DEFAULT true,
    "lowStockThreshold" DECIMAL(12,3),
    "trackExpiry" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "storeProductId" UUID NOT NULL,
    "deltaQty" DECIMAL(12,3) NOT NULL,
    "unitCost" DECIMAL(12,2),
    "costIsTaxInclusive" BOOLEAN,
    "reason" "StockReason" NOT NULL,
    "note" TEXT,
    "expiryDate" TIMESTAMP(3),
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CatalogProduct_category_idx" ON "CatalogProduct"("category");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_brand_name_key" ON "CatalogProduct"("brand", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogVariant_barcode_key" ON "CatalogVariant"("barcode");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogVariant_catalogProductId_packLabel_key" ON "CatalogVariant"("catalogProductId", "packLabel");

-- CreateIndex
CREATE INDEX "StoreProduct_businessId_isActive_idx" ON "StoreProduct"("businessId", "isActive");

-- CreateIndex
CREATE INDEX "StoreProduct_businessId_barcode_idx" ON "StoreProduct"("businessId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "StoreProduct_businessId_catalogVariantId_key" ON "StoreProduct"("businessId", "catalogVariantId");

-- CreateIndex
CREATE INDEX "StockMovement_businessId_storeProductId_createdAt_idx" ON "StockMovement"("businessId", "storeProductId", "createdAt");

-- AddForeignKey
ALTER TABLE "CatalogVariant" ADD CONSTRAINT "CatalogVariant_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreProduct" ADD CONSTRAINT "StoreProduct_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreProduct" ADD CONSTRAINT "StoreProduct_catalogVariantId_fkey" FOREIGN KEY ("catalogVariantId") REFERENCES "CatalogVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_storeProductId_fkey" FOREIGN KEY ("storeProductId") REFERENCES "StoreProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
