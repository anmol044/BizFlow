CREATE TABLE "DrawerAction" (
 "id" UUID PRIMARY KEY,
 "businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "date" DATE NOT NULL,
 "version" INTEGER NOT NULL CHECK ("version" > 0),
 "action" TEXT NOT NULL CHECK ("action" IN ('OPEN','HANDOVER','CLOSE','REOPEN')),
 "note" TEXT NOT NULL,
 "digest" TEXT NOT NULL,
 "snapshot" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "DrawerAction_businessId_date_version_key" ON "DrawerAction"("businessId","date","version");
