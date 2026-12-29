CREATE TYPE "ProductKind" AS ENUM ('STANDARD', 'PACKAGED', 'LOOSE');
ALTER TABLE "Product"
  ADD COLUMN "kind" "ProductKind" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "packLabel" TEXT,
  ADD COLUMN "mrp" DECIMAL(14,2),
  ADD COLUMN "gstRate" DECIMAL(5,2),
  ADD COLUMN "gstInclusive" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT "valid_inventory_unit" CHECK (
    ("kind" = 'PACKAGED' AND "unit" = 'pack' AND "packLabel" IS NOT NULL AND length(trim("packLabel")) BETWEEN 1 AND 40 AND "stock" = trunc("stock") AND "minimum" = trunc("minimum"))
    OR ("kind" <> 'PACKAGED' AND "packLabel" IS NULL AND ("kind" <> 'LOOSE' OR "unit" IN ('kg','L')))
  ),
  ADD CONSTRAINT "valid_inventory_preview" CHECK ("mrp" >= 0 AND "gstRate" BETWEEN 0 AND 100);
