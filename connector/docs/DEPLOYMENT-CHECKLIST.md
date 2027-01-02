# Deployment checklist

From a tested commit to schools using the connector. Tick each line.

## A. Before pushing the server change

- [ ] Backend tests pass: `cd backend && npx vitest run` (the connector's own: `tests/attendance/connector.test.mjs`).
- [ ] The commit contains `backend/prisma/schema.prisma` with `provider = "postgresql"` (the desktop
      working copy uses `sqlite`: never commit that one).
- [ ] A Neon backup or branch exists from today (Neon console → Branches), in case anything must be undone.
- [ ] Decide on the template sealing key (section C) **before** the first school enrols with the connector.

## B. What the deploy does to the database

The Render build in the repository runs `npx prisma db push --accept-data-loss`. For this change it:

- adds `BiometricDevice.keyHash` (unique), `BiometricDevice.campusId`, `BiometricPunch.eventId`
  (unique with `schoolId`), and `BiometricUser.consentBy / consentRel / consentAt / consentUser`;
- drops, renames or rewrites nothing. The two "unique constraint will be added" warnings are expected:
  the columns are new and empty, and PostgreSQL allows many NULLs in a unique index.

This was checked on PostgreSQL 18 from the previous schema (see TESTING.md). The same change is
recorded as the migration `backend/prisma/migrations/20261224000000_biometric_connector`, written with
`IF NOT EXISTS`, so when the build switches to `prisma migrate deploy` it changes nothing on a database
that `db push` already updated. Undo by hand: `backend/prisma/rollbacks/20261224000000_biometric_connector.down.sql`
(read its header first).

### Visitor Desk fingerprints (connector 1.1.0)

The same build (`db push`) adds two **new tables**, `VisitorFingerprint` and `FingerprintRequest`, with
their indexes. Nothing existing changes. Checked on a throwaway PostgreSQL 18 database: previous
schema → migration SQL → again (no-op) → no difference from the schema → rollback → back to the
previous schema exactly. Migration: `backend/prisma/migrations/20261226000000_visitor_fingerprint`
(`IF NOT EXISTS`); undo by hand: `backend/prisma/rollbacks/20261226000000_visitor_fingerprint.down.sql`.
Visitors' fingerprints are sealed with the same `BIOMETRIC_TEMPLATE_KEY` as attendance fingerprints.

## C. Server settings (Render → the backend service → Environment)

| Variable | Value | Notes |
|---|---|---|
| `BIOMETRIC_TEMPLATE_KEY` | 32 random bytes as 64 hex digits | Seals reader fingerprints at rest (AES-256-GCM). Generate once: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `CONNECTOR_LATEST_VERSION` | e.g. `1.0.0` | Optional. Connectors older than this show *a newer version is available* |
| `CONNECTOR_DOWNLOAD_URL` | `https://…/DaffodilsBiometricConnectorSetup.exe` | Optional; must be HTTPS. Shown with the update |
| `BIOMETRIC_ALLOW_SIMULATED` | `1` | **Never on the live server.** Only on a local or staging server for the live check: lets the simulated reader's test fingerprints be enrolled. Without it they are refused, so test fingerprints never land on real students |

About `BIOMETRIC_TEMPLATE_KEY`:

- Keep a copy in the team's password manager. **If it is lost or changed, every fingerprint sealed
  with it becomes unreadable** (connectors report them as unreadable) and those people must enrol again.
- Without it, fingerprints are kept as before (not sealed); the connector's set-up says so. Fingerprints
  saved before the key was set stay readable after it is set.
- It applies to USB-reader fingerprints (connector and Daffodils ERP Desktop's reader), not to wall machines.

## D. After the deploy

- [ ] `GET https://ilmforge-erp.onrender.com/health` → `{"status":"ok"…}`.
- [ ] Render logs show no Prisma error during the build.
- [ ] Daffodils ERP (browser) → **Attendance Tracker → Fingerprint Machines → Machines** opens normally.
- [ ] With a test school and the connector's **simulated reader**: set-up steps 1–12 pass, enrol one
      person, press, and the attendance appears in Daffodils ERP. Then remove that finger and the
      connector from **Machines**. (Or run the live check against a staging copy — BUILD-RELEASE.md.)

- [ ] Visitor Desk (after connector 1.1.0 is installed somewhere): **Visitor Desk → Desk** shows the
      Fingerprint panel with the connector; a visit with **only a name** checks in.

## E. Rolling out to a school

- [ ] A ZKTeco Live20R / SLK20R or ZK9500 reader; Windows 10/11 64-bit computer.
- [ ] ZKFinger SDK (x64) installed; reader visible in Device Manager without a warning ([DEVICE-SETUP.md](DEVICE-SETUP.md)).
- [ ] Windows: sleep *Never*, USB power saving off.
- [ ] Connector installed; set-up passed with the **real** reader (step 6 green, not *skipped*).
- [ ] The school's attendance rules checked in Daffodils ERP (late-after time, staff shifts).
- [ ] Parents' or guardians' agreement collected for students before enrolling them.
- [ ] Two or three people enrolled and tested: present / late, check-in / check-out, *already scanned*.
- [ ] Unplug the network for a few minutes, press, plug it back: the scans arrive in Daffodils ERP.
- [ ] *Start with Windows* on; staff know to minimise, not close, the program.
- [ ] Office staff shown **Enrol fingerprints**, **Attendance → Full screen**, the Dashboard.
- [ ] Reception (if visitors' fingerprints are wanted): connector **1.1.0** on the desk's computer; one
      new visitor read (3 presses) and checked in, then found again with one press; staff know the
      visitor must agree first, and that an admin can remove a visitor's fingerprint.

## F. If something goes wrong

| Problem | Action |
|---|---|
| The build fails at Prisma | Read the Render log and check which of the new columns exist; re-running the migration SQL (it uses `IF NOT EXISTS`) completes a partial change. Restore the Neon branch if data was touched |
| Connectors cannot pair (500) | Check the deploy finished and the columns exist (`keyHash` on `BiometricDevice`) |
| Fingerprints reported *unreadable* | `BIOMETRIC_TEMPLATE_KEY` was changed or removed: put the original back |
| The connector must be taken out | Remove connectors on the **Machines** page; schools uninstall the program. Database columns can stay (unused) or be removed with the rollback script after deploying code without them |
