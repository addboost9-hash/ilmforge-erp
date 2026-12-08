# IlmForge desktop: what changed

Each section is the text of that version's release on GitHub (scripts/release.js).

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
