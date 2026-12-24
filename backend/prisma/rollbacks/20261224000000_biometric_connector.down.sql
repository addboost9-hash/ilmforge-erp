-- Undo 20261224000000_biometric_connector (PostgreSQL).
--
-- Prisma has no "down" migrations: run this by hand, only if the connector
-- must be taken out again, AFTER deploying code that no longer uses these
-- columns (the code in the same commit as the migration reads them). While the
-- Render build runs `prisma db push --accept-data-loss`, deploying a schema
-- without these columns already drops them; this script is for databases kept
-- by `prisma migrate deploy`, or to undo it by hand.
--
-- What is lost: which computer each connector is (its key hash and branch),
-- the connector's id on each punch (the punches and the attendance stay), and
-- the recorded guardian / staff consent for fingerprints. Fingerprints and
-- attendance are not touched. Connectors stop working until paired again.
--
--   psql "$DATABASE_URL" -f prisma/rollbacks/20261224000000_biometric_connector.down.sql

BEGIN;

DROP INDEX IF EXISTS "BiometricPunch_schoolId_eventId_key";
DROP INDEX IF EXISTS "BiometricDevice_keyHash_key";

ALTER TABLE "BiometricPunch" DROP COLUMN IF EXISTS "eventId";

ALTER TABLE "BiometricDevice" DROP COLUMN IF EXISTS "keyHash",
DROP COLUMN IF EXISTS "campusId";

ALTER TABLE "BiometricUser" DROP COLUMN IF EXISTS "consentAt",
DROP COLUMN IF EXISTS "consentBy",
DROP COLUMN IF EXISTS "consentRel",
DROP COLUMN IF EXISTS "consentUser";

-- So that a later `prisma migrate deploy` applies the migration again (only
-- where migrate has been used: a database kept by `db push` has no such table).
DO $$
BEGIN
  IF to_regclass('"_prisma_migrations"') IS NOT NULL THEN
    DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224000000_biometric_connector';
  END IF;
END $$;

COMMIT;
