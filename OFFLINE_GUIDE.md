# Daffodils ERP without internet — the desktop app
## اِنٹرنیٹ کے بغیر Daffodils ERP 🇵🇰

**Daffodils ERP Desktop** پورا Daffodils ERP ہے جو school کے اپنے computer پر install ہوتا ہے۔
انٹرنیٹ کی ضرورت نہیں۔ School کا سارا record اسی computer پر رہتا ہے، اور school کے
WiFi سے باقی computers اور mobiles بھی استعمال کر سکتے ہیں۔ چاہیں تو ہر record
school کے اپنے **SQL Server** میں بھی copy ہوتا رہتا ہے۔

This guide is for the person who sets Daffodils ERP up at a school. It goes step by step:
download, install, activate, set up the school, other computers, backups, the **SQL
Server copy** (install SQL Server, connect, look at the records with SQL queries, bring
them back), and updates. Day-to-day use is in the staff manual, **Part 14**
(`docs/USER-MANUAL.md`, and **User Manual → Daffodils ERP Desktop** inside the app).

**Contents**

1. [What you need](#1-what-you-need)
2. [Download](#2-download)
3. [Install](#3-install)
4. [Activate](#4-activate)
5. [Set up the school (once)](#5-set-up-the-school-once)
6. [Other computers and phones](#6-other-computers-and-phones)
7. [Backups](#7-backups-very-important)
8. [The SQL Server copy](#8-the-sql-server-copy)
9. [Updates](#9-updates)
10. [What works without internet](#10-what-works-without-internet)
11. [Problems](#11-problems)

---

## 1. What you need

| | Minimum | Recommended |
|---|---|---|
| Windows | 10 (64-bit) | 11 |
| Memory | 4 GB | 8 GB (16 GB with SQL Server on the same computer) |
| Free disk space | 1 GB | 10 GB (room for records and backups); +6 GB for SQL Server Express |
| For other devices | — | A Wi-Fi router the school's devices connect to |

Also: the installer, and a licence from Daffodils ERP. No Node.js, no command prompt and no
internet are needed on the school's computer. SQL Server is optional (section 8).

---

## 2. Download

On any computer with internet:

- In **Daffodils ERP online**: **Settings → Backup & Restore → Move the school to Daffodils ERP
  desktop → Download Daffodils ERP Desktop for Windows** (and **Setup guide (PDF)**: this
  guide).
- Or directly: `https://github.com/addboost9-hash/ilmforge-erp/releases/latest`
  → **DaffodilsERP-Setup.exe**. Every version is listed under *Releases*, with
  `SHA256SUMS.txt` to check a download.

Copy the file to the school's computer (USB drive, email, WhatsApp) if that computer has
no internet.

## 3. Install

1. Double-click **DaffodilsERP-Setup.exe** (or **DaffodilsERP-Setup-<version>.exe**; versions
   before 3.9.0 are called **IlmForge-Setup.exe**).
   If Windows says *Windows protected your PC*: **More info → Run anyway** (the
   installer is not yet code-signed).
2. Accept the licence agreement → **Install**. No administrator password is needed.
   An update installs into the same folder and keeps every record.
3. Daffodils ERP opens. A shortcut is put on the desktop and in the Start menu.

> **Many computers:** `DaffodilsERP-Setup.exe /S` installs with no questions, for the
> Windows user who runs it (for example from a shared folder or a script). Each computer
> still needs its licence (section 4).

## 4. Activate

The licence screen shows **This computer's ID**, for example `A684-640A-00FA-8899`.

- For a licence that works on this computer only, send this ID to Daffodils ERP.
- Paste the licence (it starts with `ILMF1.`) or click **Open a licence file…** → **Activate**.

The licence is checked on the computer itself. It cannot be changed or made up: a
changed licence, one for another computer, or an expired one is refused with a message
saying what to do.

## 5. Set up the school (once)

| Choice | When |
|---|---|
| **Start a new school** | The school has not used Daffodils ERP before. Enter the school name, the admin's name, email and password. |
| **Bring the school from Daffodils ERP online** | The school already uses Daffodils ERP online. Online, an admin opens **Backup & Restore → Download everything for the desktop app**. Bring the **.ilmforge** file to this computer and choose it. Every record comes across, and everyone keeps their sign-in. |
| **Restore a desktop backup** | Moving to a new computer: choose the **.ilmbackup** file saved from the old one. |
| **Bring the school back from SQL Server** | The old computer copied every record to SQL Server (section 8) and that computer is gone or broken. Give the SQL Server connection → **Look for the copy** → **Bring the school back**. |

> After bringing a school over from online, use the desktop app only. The online school
> is copied, not moved, and the two do not stay in step.

## 6. Other computers and phones

On the Daffodils ERP computer: **This Computer** (sidebar) → **Other computers and phones in
the school** → **On**. It shows an address such as `http://192.168.1.10:8090`.

- On each other device, connected to the same Wi-Fi: open that address in Chrome or Edge.
- When Windows asks about the network, tick **Private networks** → **Allow**.
- Keep Daffodils ERP open on the main computer. Closing its window keeps it running by the
  clock; right-click the Daffodils ERP icon → **Quit Daffodils ERP** to stop it. Turning this
  on also makes Daffodils ERP open by itself when Windows starts (**File → Open when
  Windows starts** turns that off).
- Daffodils ERP checks the Windows firewall when it starts. If the other devices could not
  reach it (after an update, or on a new network), it says so and offers **Fix now (one
  Windows prompt)**.
- Ask whoever looks after the Wi-Fi router to give the main computer a fixed address
  (a "DHCP reservation"), so the address never changes.

---

## 7. Backups (very important)

- Daffodils ERP backs up the whole school **every day** by itself and keeps the last 14,
  plus one before every update and every restore.
- **Every week**: This Computer → **Save a copy to…** → a USB drive. Keep the USB away
  from the computer. A backup on the same computer does not survive a broken disk,
  theft or a virus.
- To put a backup back: This Computer → **Put back**, or **Restore from a file…**.

The school's files are in `C:\Users\<Windows user>\AppData\Roaming\IlmForge`:

| Folder | What it holds |
|---|---|
| `data` | The records (`ilmforge.db`) |
| `backups` | Automatic and saved backups |
| `logs` | What support may ask for |
| `config.json` | This computer's settings (the SQL Server password in it is sealed by Windows) |

Installing, updating or uninstalling Daffodils ERP never touches this folder.

---

## 8. The SQL Server copy
### ہر record SQL Server میں بھی

Daffodils ERP keeps working on its own database on the computer (SQLite), exactly as before.
Give it a **SQL Server** database as well, and it copies **every record** there (all 92
tables: students, parents, staff, classes, fees and payments, attendance, exams and
marks, payroll, settings) and keeps it up to date **within about half a minute** of
every change. That gives the school:

- **SQL queries on its own records**, in SQL Server Management Studio (SSMS), Excel,
  Power BI or any reporting tool.
- **A second place the records live.** If this computer's database is ever lost or
  damaged, Daffodils ERP makes it again from SQL Server — on this computer or a new one.

If SQL Server is stopped or cannot be reached, **Daffodils ERP keeps working**: the changes
wait in a list and are copied as soon as SQL Server answers again.

> The copy is for **reading**. Make changes in Daffodils ERP, not in SQL Server: Daffodils ERP
> keeps the copy equal to its own records, so a change made only in SQL Server is
> overwritten at the next update of that record.

### 8.1 Install SQL Server Express (free)

On the same computer as Daffodils ERP (or on the school's server — see 8.7):

1. Search the web for **"SQL Server 2022 Express download"** (Microsoft's site) and
   download **SQL Server 2022 Express**.
2. Run it → **Basic** → **Accept** → choose a folder → **Install**. It takes 5–15 minutes.
3. At the end it shows **Instance name: SQLEXPRESS** and a **connection string**.
   Note them. (On this computer the server's name is `localhost\SQLEXPRESS`.)
4. Click **Install SSMS** on the same screen (or search "Download SSMS") and install
   **SQL Server Management Studio**: the program for looking at the records with queries.

The person who installs SQL Server becomes its administrator. Do the next step with
that same Windows account (or have them approve it).

### 8.2 Get SQL Server ready — the easy way

1. In Daffodils ERP: **This Computer** → **SQL Server copy** → **SQL Server is installed on
   this computer? Get it ready for Daffodils ERP**.
2. Leave the database name **IlmForge** (or type another). Tick:
   - **Also make a SQL Server login `ilmforge` with a password** — only if other
     computers or tools must sign in with a password;
   - **Let other computers reach it (firewall)** — only if other computers will run
     queries on this SQL Server.
3. **Get SQL Server ready** → Windows asks *"Do you want to allow this app to make
   changes?"* → **Yes** (an administrator's password may be asked).
4. A blue window shows what it does, then closes:
   - turns **TCP/IP** on for SQL Server (Daffodils ERP connects over TCP/IP), keeping the
     port SQL Server already has, or **1433**, and restarts SQL Server;
   - creates the database **Daffodils ERP**;
   - gives **your Windows account** a login that owns that database (no password
     stored anywhere);
   - (if ticked) the `ilmforge` login with a new password — **write it down**, it is
     shown once — and the firewall rule.
5. The form is filled in for you: **Test the connection** → **Start copying**.

The helper changes nothing else on SQL Server. Its file is
`<install folder>\resources\tools\sqlserver-setup.ps1`, to read or run by hand.

### 8.3 Get SQL Server ready — by hand (for IT staff)

Do this instead of 8.2 if the school's IT person prefers, or SQL Server is on another
computer.

**a) Turn on TCP/IP (Daffodils ERP cannot use named pipes or shared memory)**

1. Start menu → **SQL Server 2022 Configuration Manager**.
2. **SQL Server Network Configuration → Protocols for SQLEXPRESS** → right-click
   **TCP/IP** → **Enable**.
3. Double-click **TCP/IP** → **IP Addresses** tab → scroll to **IPAll**:
   **TCP Dynamic Ports** = *(empty)*, **TCP Port** = `1433` → **OK**.
4. **SQL Server Services** → right-click **SQL Server (SQLEXPRESS)** → **Restart**.

**b) Create the database** — SSMS → connect to `localhost\SQLEXPRESS` → right-click
**Databases** → **New Database…** → name `IlmForge` → **OK**. Or in a query:

```sql
CREATE DATABASE Daffodils ERP;
```

**c) A login for Daffodils ERP** — choose one:

*Windows sign-in (recommended on the same computer).* The Windows account that runs
Daffodils ERP (for example `OFFICE-PC\Admin`):

```sql
CREATE LOGIN [OFFICE-PC\Admin] FROM WINDOWS WITH DEFAULT_DATABASE = IlmForge;
USE IlmForge;
CREATE USER [OFFICE-PC\Admin] FOR LOGIN [OFFICE-PC\Admin];
ALTER ROLE db_owner ADD MEMBER [OFFICE-PC\Admin];
```

*A SQL Server login (user name and password).* First allow such logins: SSMS →
right-click the server → **Properties → Security → SQL Server and Windows
Authentication mode** → **OK**, then restart SQL Server (as in a.4). Then:

```sql
CREATE LOGIN ilmforge WITH PASSWORD = 'Choose-A-Strong-Password-1', DEFAULT_DATABASE = IlmForge;
USE IlmForge;
CREATE USER ilmforge FOR LOGIN ilmforge;
ALTER ROLE db_owner ADD MEMBER ilmforge;
```

Daffodils ERP's login must own the database (**db_owner**): it creates its tables there.

### 8.4 Connect Daffodils ERP to SQL Server

**This Computer → SQL Server copy**. Either **Fill in**:

| Field | What to put |
|---|---|
| Server | On this computer: `localhost\SQLEXPRESS` or `localhost,1433`. Another computer: `OFFICE-PC\SQLEXPRESS`, `192.168.1.10,1433` |
| Database | `IlmForge` |
| Sign in with | **This Windows account**, or **A SQL Server login** + login name and password |
| Trust the server's certificate | Ticked (normal for a SQL Server inside the school) |

or **Paste a connection string** — as SSMS, Visual Studio or the SQL Server installer
gives it. Examples:

```text
Server=localhost\SQLEXPRESS;Database=IlmForge;Trusted_Connection=True;TrustServerCertificate=True
Server=localhost,1433;Database=IlmForge;User ID=ilmforge;Password=…;TrustServerCertificate=True
Data Source=192.168.1.10,1433;Initial Catalog=IlmForge;User ID=ilmforge;Password=…;Encrypt=True;TrustServerCertificate=True
sqlserver://localhost:1433;database=IlmForge;user=ilmforge;password=…;trustServerCertificate=true
```

Then:

1. **Test the connection.** Daffodils ERP shows the SQL Server version, the login and how
   many tables the database has — or says exactly what is wrong (see 8.8).
   If the database does not exist yet: **Create the database**.
2. **Start copying.** The first copy takes from seconds (a small school) to a few
   minutes (a big school with years of attendance). The card shows each table as it
   goes, then **Up to date**.

The password is sealed by Windows for this Windows user (it cannot be read on another
computer or by another user) and is never shown again. **Turn off** stops copying;
**Change the connection** moves the copy to another database.

> Use an **empty database made for Daffodils ERP**. Daffodils ERP never touches tables it did not
> make; if the database already has tables with Daffodils ERP's names, or is another
> computer's copy, it stops and asks you.

### 8.5 Check that it works

- On the card: **Last update** (seconds ago), **Changes waiting** (normally 0).
- **Compare record counts**: every table counted on this computer and in SQL Server,
  side by side. *"Every table matches"* means the copy is complete.
- Add a test student in Daffodils ERP, wait half a minute, and find them in SSMS (8.6).

### 8.6 Look at the records with SQL (SSMS)

1. Open **SQL Server Management Studio** → **Server name**: the same as in Daffodils ERP
   (`localhost\SQLEXPRESS`) → **Authentication**: *Windows Authentication* (or *SQL
   Server Authentication* with the login) → tick **Trust server certificate** →
   **Connect**.
2. **Databases → Daffodils ERP → Tables**: one table per kind of record (`dbo.Student`,
   `dbo.FeeInvoice`, `dbo.Attendance`, …), with the same columns and ids as in Daffodils ERP.
3. **New Query** and try these (press **F5** to run):

```sql
-- How many students
SELECT COUNT(*) AS students FROM Student WHERE deletedAt IS NULL AND status = 'active';

-- Students with their class and section
SELECT s.id, s.rollNo, s.name, s.fatherName, c.name AS class, sec.name AS section
FROM Student s
LEFT JOIN Class c     ON c.id = s.classId
LEFT JOIN Section sec ON sec.id = s.sectionId
WHERE s.deletedAt IS NULL
ORDER BY c.orderNo, sec.name, s.name;

-- Students per class
SELECT c.name AS class, COUNT(*) AS students
FROM Student s JOIN Class c ON c.id = s.classId
WHERE s.deletedAt IS NULL AND s.status = 'active'
GROUP BY c.name, c.orderNo ORDER BY c.orderNo;

-- Fee still due, per student (largest first)
SELECT s.name, s.fatherName, c.name AS class, SUM(f.dueAmount) AS due
FROM FeeInvoice f
JOIN Student s    ON s.id = f.studentId
LEFT JOIN Class c ON c.id = s.classId
WHERE f.dueAmount > 0
GROUP BY s.name, s.fatherName, c.name
ORDER BY due DESC;

-- Fee collected per day this month (voided receipts left out)
SELECT CAST(paymentDate AS date) AS day, SUM(amountPaid) AS collected, COUNT(*) AS receipts
FROM FeePayment
WHERE voidedAt IS NULL AND paymentDate >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
GROUP BY CAST(paymentDate AS date) ORDER BY day;

-- Today's attendance per class
SELECT c.name AS class, a.status, COUNT(*) AS students
FROM Attendance a JOIN Class c ON c.id = a.classId
WHERE CAST(a.date AS date) = CAST(GETDATE() AS date)
GROUP BY c.name, a.status ORDER BY c.name, a.status;

-- A student's marks in an exam
SELECT e.title AS exam, s.name, m.obtainedMarks, m.totalMarks, m.grade
FROM ExamMark m
JOIN Exam e    ON e.id = m.examId
JOIN Student s ON s.id = m.studentId
WHERE s.name LIKE '%Ayesha%'
ORDER BY e.dateStart DESC;

-- Which column links to which table (for your own JOINs)
SELECT fromTable, fromColumn, toTable, toColumn FROM _IlmForgeRelations ORDER BY fromTable;

-- When the copy was last updated, and from which computer
SELECT computer, appVersion, copiedAt, syncedAt FROM _IlmForgeCopy;
```

Dates and times are stored in **UTC** (Pakistan time is UTC + 5 hours). Money is in whole
rupees. Records deleted with "move to bin" keep a `deletedAt` date; leave them out with
`WHERE deletedAt IS NULL`.

**Excel / Power BI**: *Data → Get Data → From Database → From SQL Server Database* →
server and database as above. Give report users their own read-only login
(`ALTER ROLE db_datareader ADD MEMBER …`) rather than Daffodils ERP's.

### 8.7 SQL Server on another computer

The copy can go to a SQL Server on the school's server or the principal's computer:

1. On that computer: do 8.3 (TCP/IP on, port 1433, the database, a **SQL Server login**
   with a password — Windows sign-in only works within a Windows domain).
2. Open port **1433** in its Windows Firewall: *Windows Defender Firewall → Advanced
   settings → Inbound Rules → New Rule → Port → TCP 1433 → Allow → Domain, Private*.
3. In Daffodils ERP, Server = that computer's name or IP and port, e.g. `192.168.1.20,1433`.

Use **one database per Daffodils ERP computer**. If two computers point at the same database,
the second one stops and asks before it would replace the first one's copy.

### 8.8 When something goes wrong

| Daffodils ERP says | What to do |
|---|---|
| *SQL Server did not answer at …* | SQL Server running? (Configuration Manager → SQL Server Services.) TCP/IP enabled and the port right (8.3 a)? Another computer: firewall (8.7) and the name/IP. |
| *SQL Server has no database named …* | Press **Create the database**, or create it in SSMS (8.3 b). |
| *SQL Server did not accept the login* | Wrong user name or password; or SQL Server logins are off (8.3 c, mixed mode). With Windows sign-in: give this Windows account a login (8.2 or 8.3 c). |
| *The secure connection to SQL Server failed* | Tick **Trust the server's certificate**. |
| *The login … cannot make tables* | Make the login **db_owner** of the database (8.3 c). |
| *LocalDB cannot be used* / *Named pipes cannot be used* | Install SQL Server Express (8.1) and turn TCP/IP on. |
| *This database is the copy of another computer's Daffodils ERP* | Use a separate database for this computer, or **Use it for this computer** to replace that copy. |
| *This database already has tables Daffodils ERP did not make* | Use an empty database, or **Replace those tables** (their rows are deleted). |
| *Cannot reach SQL Server* (on the card) | Nothing is lost: Daffodils ERP keeps working and copies the waiting changes when SQL Server is back. |
| *N records could not be copied* | Open the list to see which and why; they stay safe in Daffodils ERP and are copied again when they change, or with **Copy everything again**. |

**Copy everything again** empties Daffodils ERP's tables in SQL Server and fills them again
from this computer. It also happens by itself after an Daffodils ERP update that changes the
tables, after a backup is restored, and the first time.

### 8.9 Bring the records back from SQL Server

| Situation | What to do |
|---|---|
| Daffodils ERP opens, but its records are damaged | **This Computer → SQL Server copy → Bring the records back from SQL Server** (press twice to confirm). |
| Daffodils ERP does not open (database damaged) | The error screen shows **Bring the records back from SQL Server**. |
| New computer (old one broken or stolen) | Install and activate Daffodils ERP (sections 3–4) → **Bring the school back from SQL Server** → the connection → **Look for the copy** (it shows the school, the number of students and when it was last updated) → **Bring the school back**. |

Every record comes back as it was at the copy's **last update**, with the same ids;
everyone signs in with their own passwords. The database that was there is kept in the
`backups` folder, not deleted. The new computer keeps copying to the same SQL Server
database. The copy must be from the **same Daffodils ERP version** (update the new
computer to the version shown, if it says so).

> The SQL Server copy does **not** replace backups. A record deleted in Daffodils ERP is
> deleted in the copy too; keep saving a weekly backup to a USB drive (section 7).

---

## 9. Updates

New versions bring the changes made to Daffodils ERP online. Updating keeps every record.

**With internet**

1. **This Computer → Updates → Check for updates** (or **Help → Check for updates…**).
   Daffodils ERP also tells you once, by itself, when a new version is out.
2. It shows the new version and what changed → **Download and install**.
3. Daffodils ERP downloads it, checks the file against its published checksum, makes a
   backup, starts the installer and closes. Follow the installer (**Install**), and
   Daffodils ERP opens again on the new version.

**Without internet**

1. On any computer with internet, download **DaffodilsERP-Setup.exe** (section 2).
2. Bring it on a USB drive → **This Computer → Updates → Install an update from a
   file…** → choose it. Daffodils ERP says which version it is (and warns if it is older),
   makes a backup, and runs it.

Running a new installer by double-clicking it also works. If the new version changes
the database's tables, it updates them when it first opens (after keeping a copy in
`backups`), and the SQL Server copy is then filled again in full by itself.

---

## 10. What works without internet

Everything in Daffodils ERP: admissions, fees and receipts, attendance (including ID-card
scanning and fingerprint machines on the school network), exams, question papers, marks
and result cards, ID cards, certificates, HR and payroll, reports and printing, the
parent, student and teacher portals on the school network, and the SQL Server copy.

Needs the internet (works whenever the computer has it): SMS, WhatsApp and email messages
to parents, and checking for updates. AI help is not switched on in the desktop app.

---

## 11. Problems

| Problem | What to do |
|---|---|
| Forgot a password | On the main computer: **Forgot Password?** on the sign-in page, or **Help → Reset a password…** |
| Other devices cannot open the address | Same Wi-Fi as the main computer? Daffodils ERP open there? Network **On** in This Computer? Allowed in the Windows firewall question? Check the address in This Computer: it may have changed. |
| "This licence has expired" | Ask Daffodils ERP for a renewal; enter it at the licence screen. The records are untouched. |
| "This computer's date is earlier…" | Set the correct date and time in Windows, then open Daffodils ERP again. |
| Daffodils ERP does not start | Restart the computer. Still not? With a SQL Server copy: **Bring the records back from SQL Server** on the error screen. Otherwise send the files in the `logs` folder to support. |
| Moving to a new computer | Old: **Save a copy to…** a USB. New: install, activate (a one-computer licence needs a new licence for the new computer's ID), **Restore a desktop backup** — or **Bring the school back from SQL Server**. |
| SQL Server copy problems | Section 8.8. |

---

## The old way (LOCAL_SETUP.bat, START_LOCAL.bat, Setup.ps1)

These scripts installed Node.js from the internet and ran Daffodils ERP from a folder. They
are replaced by the desktop app and are kept only for schools that still use them.

To move such a school to the desktop app:

1. Stop the old Daffodils ERP (`STOP_LOCAL.bat`, or close its windows).
2. Copy its records file, `<old install folder>\backend\prisma\dev.db`, to a USB drive or
   the desktop. Keep this copy until the school has checked everything in the desktop app.
3. Install and activate Daffodils ERP Desktop, choose **Restore a desktop backup**, and pick
   that copy of `dev.db`. Daffodils ERP brings it up to the current version by itself, and
   everyone signs in with the passwords they had.

If it says the database could not be updated, nothing was changed: send the message and
the `logs` folder to support.

---

## Help

WhatsApp **0346-5146609**

*Daffodils ERP — اِلم کو آسان بنائے*
