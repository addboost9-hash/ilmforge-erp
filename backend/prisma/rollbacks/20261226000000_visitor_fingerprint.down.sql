-- Undo 20261226000000_visitor_fingerprint (PostgreSQL).
--
-- Prisma has no "down" migrations: run this by hand, only if visitors'
-- fingerprints must be taken out again, AFTER deploying code that no longer
-- uses these tables (the code in the same commit as the migration reads them).
-- While the Render build runs `prisma db push --accept-data-loss`, deploying a
-- schema without these tables already drops them; this script is for databases
-- kept by `prisma migrate deploy`, or to undo it by hand.
--
-- What is lost: every visitor's kept fingerprint (visitors are then found by
-- CNIC or mobile only) and the desk's short-lived read requests. Visitors,
-- visits and attendance fingerprints are not touched.
--
--   psql "$DATABASE_URL" -f prisma/rollbacks/20261226000000_visitor_fingerprint.down.sql

BEGIN;

DROP TABLE IF EXISTS "FingerprintRequest";
DROP TABLE IF EXISTS "VisitorFingerprint";

COMMIT;
