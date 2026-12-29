ALTER TABLE "User"
  ALTER COLUMN "email" DROP NOT NULL,
  ADD COLUMN "username" TEXT,
  ADD COLUMN "disabledAt" TIMESTAMP(3),
  ADD COLUMN "managedById" UUID REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "user_identity" CHECK (
    ("email" IS NOT NULL AND "username" IS NULL AND "managedById" IS NULL)
    OR ("email" IS NULL AND "username" IS NOT NULL AND "username" ~ '^[a-z0-9][a-z0-9_.-]{2,31}$' AND "managedById" IS NOT NULL AND NOT "platformAdmin")
  );
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
