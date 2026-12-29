CREATE TABLE "Category" (
 "id" UUID NOT NULL PRIMARY KEY,
 "businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "name" TEXT NOT NULL,
 "normalized" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "Category_businessId_normalized_key" ON "Category"("businessId","normalized");
CREATE UNIQUE INDEX "Category_businessId_id_key" ON "Category"("businessId","id");
