-- Visitors' fingerprints at the Visitor Desk (read on the IlmForge Biometric
-- Connector's USB reader, 1.1.0 or later, through the server).
--
-- Additive only: two new tables and their indexes. Nothing existing is
-- dropped, renamed or rewritten.
--   VisitorFingerprint   one per visitor (the joined template, sealed like the
--                        attendance fingerprints), kept when a visit is saved
--   FingerprintRequest   a desk asking a connector to read a finger; short-lived
--                        (cleared after a day)
--
-- Idempotent (IF NOT EXISTS): production's build still runs `prisma db push`,
-- which creates these tables from schema.prisma on the deploy of this commit.
-- When the build later switches to `prisma migrate deploy`, this migration then
-- finds them in place and changes nothing, instead of failing.
--
-- Rollback: prisma/rollbacks/20261226000000_visitor_fingerprint.down.sql

-- CreateTable
CREATE TABLE IF NOT EXISTS "VisitorFingerprint" (
    "id" SERIAL NOT NULL,
    "schoolId" INTEGER NOT NULL,
    "visitorId" INTEGER NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'reader',
    "data" TEXT NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "deviceId" INTEGER,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitorFingerprint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FingerprintRequest" (
    "id" SERIAL NOT NULL,
    "schoolId" INTEGER NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "step" INTEGER NOT NULL DEFAULT 0,
    "of" INTEGER NOT NULL DEFAULT 3,
    "message" TEXT,
    "visitorId" INTEGER,
    "data" TEXT,
    "size" INTEGER NOT NULL DEFAULT 0,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "FingerprintRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VisitorFingerprint_schoolId_idx" ON "VisitorFingerprint"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "VisitorFingerprint_schoolId_visitorId_key" ON "VisitorFingerprint"("schoolId", "visitorId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FingerprintRequest_token_key" ON "FingerprintRequest"("token");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FingerprintRequest_deviceId_status_idx" ON "FingerprintRequest"("deviceId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FingerprintRequest_schoolId_createdAt_idx" ON "FingerprintRequest"("schoolId", "createdAt");
