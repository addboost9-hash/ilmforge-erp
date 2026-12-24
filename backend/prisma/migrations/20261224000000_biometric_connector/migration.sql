-- IlmForge Biometric Connector (a Windows program with a USB fingerprint
-- reader, on a school computer, for schools that use IlmForge online).
--
-- Additive only: three nullable columns on BiometricDevice / BiometricPunch,
-- four on BiometricUser, two unique indexes. No table or column is dropped,
-- renamed or rewritten, and existing rows keep their values (the new columns
-- are NULL). PostgreSQL lets any number of rows share NULL in a unique index,
-- so the old punches (eventId NULL) never clash.
--
-- Idempotent (IF NOT EXISTS): production's build still runs `prisma db push`,
-- which creates these columns from schema.prisma on the deploy of this commit.
-- When the build later switches to `prisma migrate deploy`, this migration then
-- finds them in place and changes nothing, instead of failing.
--
-- Rollback: prisma/rollbacks/20261224000000_biometric_connector.down.sql

-- AlterTable
ALTER TABLE "BiometricDevice" ADD COLUMN IF NOT EXISTS "campusId" INTEGER,
ADD COLUMN IF NOT EXISTS "keyHash" TEXT;

-- AlterTable
ALTER TABLE "BiometricPunch" ADD COLUMN IF NOT EXISTS "eventId" TEXT;

-- AlterTable
ALTER TABLE "BiometricUser" ADD COLUMN IF NOT EXISTS "consentAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "consentBy" TEXT,
ADD COLUMN IF NOT EXISTS "consentRel" TEXT,
ADD COLUMN IF NOT EXISTS "consentUser" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BiometricDevice_keyHash_key" ON "BiometricDevice"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BiometricPunch_schoolId_eventId_key" ON "BiometricPunch"("schoolId", "eventId");
