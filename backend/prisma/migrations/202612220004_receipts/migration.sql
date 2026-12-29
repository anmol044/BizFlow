ALTER TABLE "Business"
 ADD COLUMN "receiptTagline" TEXT,
 ADD COLUMN "receiptFooter" TEXT;
ALTER TABLE "Sale"
 ADD COLUMN "receiptTagline" TEXT,
 ADD COLUMN "receiptFooter" TEXT,
 ADD COLUMN "sellerPhone" TEXT,
 ADD COLUMN "sellerGstin" TEXT;
