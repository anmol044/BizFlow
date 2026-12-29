BEGIN;

-- CreateTable
CREATE TABLE "Journal" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "memo" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "reversalOf" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Journal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodAction" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB,
    "digest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL,

    CONSTRAINT "PeriodAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Journal_businessId_date_idx" ON "Journal"("businessId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_businessId_id_key" ON "Journal"("businessId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_businessId_requestId_key" ON "Journal"("businessId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_businessId_reversalOf_key" ON "Journal"("businessId", "reversalOf");

-- CreateIndex
CREATE INDEX "PeriodAction_businessId_month_idx" ON "PeriodAction"("businessId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodAction_businessId_version_key" ON "PeriodAction"("businessId", "version");

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_businessId_reversalOf_fkey" FOREIGN KEY ("businessId", "reversalOf") REFERENCES "Journal"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodAction" ADD CONSTRAINT "PeriodAction_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodAction" ADD CONSTRAINT "PeriodAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PeriodAction" ADD CHECK (version > 0 AND month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND ((action='CLOSE' AND snapshot IS NOT NULL) OR (action='REOPEN' AND snapshot IS NULL)));
CREATE FUNCTION valid_journal(lines jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
SELECT count(*) BETWEEN 2 AND 30 AND count(DISTINCT line->>'account')=count(*) AND
count(line->>'value')=count(*) AND bool_and((line->>'value') ~ '^-?[0-9]{1,26}[.][0-9]{2}$' AND (line->>'value')::numeric<>0) AND sum((line->>'value')::numeric)=0
FROM jsonb_array_elements(lines) AS line;
$$;
ALTER TABLE "Journal" ADD CHECK (valid_journal(lines) AND kind IN ('OPENING','CAPITAL','DRAWINGS','ADJUSTMENT','REVERSAL') AND ((kind='REVERSAL')=("reversalOf" IS NOT NULL)));
COMMIT;
