# IlmForge desktop: what changed

Each section is the text of that version's release on GitHub (scripts/release.js).

## 3.8.0

**USB fingerprint reader on this computer**

- A small ZKTeco reader without a screen (**Live20R**, also sold as SLK20R; ZK9500,
  ZK4500) plugged into this computer marks attendance. Install ZKTeco's driver once
  (**ZKFinger SDK for Windows**), plug the reader in, and **Fingerprint Machines →
  Machines → Fingerprint reader on this computer (USB)** shows **Connected** by itself.
- **Enrol a finger**: choose the person and the finger, press it three times. From then
  on each press marks attendance at once (Present or Late, Left after the check-out
  minutes), whichever page is open. Also from **People & fingers → Enrol**.
- The fingerprints are kept by IlmForge and in its backups, so a replaced reader works
  at once. Unplugging and plugging in again is noticed by itself.
- The panel's **Guide** opens the step-by-step setup guide (PDF): the driver, the
  computer's settings, enrolling, daily use and what to do when something goes wrong.

**Fingerprint machines connect by themselves**

- ZKTeco machines on the school network are found, added with one click and read every
  few seconds: nothing has to be typed into the machine. Their clocks are set right, and
  a machine whose address changed is found again by its serial number.
- A machine in Cloud Server mode that calls this computer is added by itself.
- A USB stick with a machine's punch file is read when it is put into this computer.
- Turning on School network sets Windows Firewall right with one permission prompt.

**Also**

- Attendance Tracker has buttons to Fingerprint Machines, Face Attendance and the
  Attendance Kiosk.
- Safer punch marking: a machine's user number is matched to the Device ID before a roll
  number, and a late upload of an earlier arrival decides Present or Late again.
- A new app icon that stays clear at every size.
- A page that runs into an error shows it inside the page; the sidebar and the other
  pages keep working.

## 3.7.0

**Every record in your own SQL Server too**

- New on This Computer: **SQL Server copy**. Give IlmForge a SQL Server database
  (fill in the server, database and sign-in, or paste a connection string) and every
  record — all 92 tables — is copied there and kept up to date within about half a
  minute. Look at the school's records with your own SQL queries in SQL Server
  Management Studio, Excel or Power BI.
- IlmForge keeps working on its own database as before. If SQL Server is off or cannot
  be reached, the changes wait and are copied when it is back.
- **Bring the records back from SQL Server**: if this computer's database is damaged
  (from This Computer, or from the screen shown when IlmForge cannot start), or on a new
  computer (first start: *Bring the school back from SQL Server*).
- SQL Server installed on this computer? **Get it ready for IlmForge** turns TCP/IP on,
  creates the database and gives your Windows account a login, with one administrator
  permission — no password to keep.
- **Compare record counts** shows every table here and in SQL Server side by side.

**Updates in one click**

- This Computer → **Updates** (or Help → Check for updates): see what is new, then
  **Download and install**. The download is checked against its published checksum and
  a backup is made first.
- No internet: **Install an update from a file** (bring IlmForge-Setup.exe on a USB drive).

**Also**

- Admission form: the photo pasted on a filled paper form is cut out in colour and put
  on the student.
- The setup guide (PDF) covers SQL Server step by step: installing SQL Server Express,
  connecting, ready-made queries, and what to do when something goes wrong.
