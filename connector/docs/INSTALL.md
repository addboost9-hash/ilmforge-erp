# Installing the Daffodils Biometric Connector at a school

For the person who sets up fingerprint attendance on a school computer, and the office staff who
use it every day. A shorter guide written for schools is [CONNECTOR_GUIDE.md](../../CONNECTOR_GUIDE.md)
(the **Setup guide (PDF)** on Daffodils ERP's **Add a machine or reader → Small USB fingerprint reader**).

## What you need

| | |
|---|---|
| Computer | Windows 10 (version 1607 or later) or Windows 11, **64-bit**, a free USB port, internet (it keeps working through outages) |
| Reader | ZKTeco USB reader: **Live20R** / **SLK20R** or ZK9500 — one per computer |
| Driver | ZKTeco's **ZKFinger SDK for Windows** (5.x), installed once — see [DEVICE-SETUP.md](DEVICE-SETUP.md) |
| Daffodils ERP | The school's Daffodils ERP address (online: `https://ilmforge-erp.onrender.com`, already filled in) and either a **pairing code** that the school's administrator makes on the website (connector 1.3.0 or later) or the school's **administrator (admin)** account. Enrolling fingerprints always needs the admin account (a principal's account cannot enrol) |
| Installer | `DaffodilsBiometricConnectorSetup.exe`, version 1.4.0 (earlier versions: `IlmForgeBiometricConnectorSetup.exe`): on Daffodils ERP's **Add a machine or reader → Small USB fingerprint reader → Download the connector**, or the [download page](https://github.com/addboost9-hash/ilmforge-erp/releases?q=connector) (under *Assets*; its SHA-256 is on the same page) |

No administrator rights are needed to install the connector, and nothing else has to be installed
first (it includes the .NET runtime). Installing the ZKTeco driver may need an administrator.

> Do not run the connector and **Daffodils ERP Desktop's own USB reader** with the same reader on the
> same computer: only one program can use a reader at a time.

## Install

1. Install the ZKTeco driver and plug the reader in ([DEVICE-SETUP.md](DEVICE-SETUP.md)).
2. Run **DaffodilsBiometricConnectorSetup.exe** → **Next** → choose a desktop shortcut if you want → **Install**.
   If the ZKTeco driver is missing, the installer says so; you can carry on and install it later.
3. Leave **Open the connector now** ticked → **Finish**.

Windows SmartScreen may warn about an unknown publisher if the installer is not code-signed:
**More info → Run anyway** only if you got the file from Daffodils ERP.

## First-run set-up (12 steps)

The connector opens its set-up and does not take attendance until every required step is green.
Steps can be left and resumed; the list on the left shows each step's result.

| Step | What to do | Passes when |
|---|---|---|
| 1. Daffodils ERP server | Enter the address (`https://…`) | It is a valid HTTPS address |
| 2. Test the connection | Nothing (it runs by itself; a sleeping server can take a minute) | Daffodils ERP answers |
| 3. Connect to your school | **Pairing code** (easiest): on the Daffodils ERP website, **Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader → Get a pairing code**, type the 8 letters/digits → **Check code**. Or **Admin email and password**: the same email (or mobile number) and password as on the website; the school code only if that account is in several schools | The code is right, or the admin signed in |
| 4. School and branch | Choose **All branches** or one branch, name the connector (e.g. *Main gate reader*), **Pair this computer** | Daffodils ERP gave this computer its key |
| 5. Connect the reader | Plug the reader in | The reader is open |
| 6. Driver and library | Nothing (it checks by itself) | USB, Windows driver, ZKFinger library and reader all OK |
| 7. Test a press | **Start the test**, press a finger | The reader read a finger (nothing is kept) |
| 8. Attendance rules *(optional)* | Check the school's rules (from Daffodils ERP); choose *Automatic*, *Check-in only* or *Check-out only*; the "already scanned" time | Saved |
| 9. Offline storage | Keep **Back up every day** ticked | The data folder is writable with at least 100 MB free |
| 10. Test sync | **Test sync** | Connected; the school's fingerprints downloaded |
| 11. Save securely | Keep **Start the connector when this Windows user signs in** ticked (recommended), **Save securely** | The key is stored protected by Windows |
| 12. Finish | Read the summary, **Finish** | Every required step passed |

The **simulated reader** is for Daffodils ERP support's tests without a reader only: on step 5 it is under
**Advanced (for Daffodils ERP support)**, needs the admin's sign-in and a confirmation, and **Finish** stays
blocked while it is on. It reads no real fingers, step 6 shows as skipped, and every screen shows a red
*SIMULATED READER — TESTING ONLY* banner. Switch it off (step 5, or the **Fingerprint reader** page)
before real use.

When the reader or its driver is missing, step 5 lists what Windows sees (USB, Windows driver, ZKTeco's
driver) with **Reconnect reader** and **Open the setup guide**. **Next** runs the step's check (check the
code, sign in, pair, test sync…) instead of only moving on.

A pairing code works once and for 15 minutes; making a new one ends the earlier one. With a code the
connector never sees a password. If the sign-in is refused, the connector says why: wrong email/mobile or
password, the school's Daffodils ERP account expired or switched off, the account switched off, or too many
tries (wait 15 minutes). The connector remembers the email or mobile number (never the password).

## Enrol students and staff

Only the administrator can enrol; the connector asks them to sign in (the sign-in ends
after 15 minutes without use).

1. **Enrol fingerprints** → **Student** or **Teacher / staff** → type a name, roll number or ID → **Search** → choose the person.
2. For a student, enter the **parent or guardian** who agreed and their relation, and tick the
   agreement box. (Staff agree for themselves.)
3. Choose the finger (right index is the default) → **Enrol** → press the **same finger three times**,
   lifting it each time. Poor presses and a different finger are asked again.
4. *Saved* — the finger works on this reader at once and is in Daffodils ERP.

A finger already kept for someone else is refused. To replace a person's finger use **Re-enrol**;
**Remove** deletes one finger; **Withdraw agreement** deletes all of a person's fingers and the
agreement. Every change is in Daffodils ERP's audit log with who did it.

Enrolling needs the internet (the fingerprint is saved in Daffodils ERP first). Attendance does not.

## Every day

- The connector opens on **Attendance** (version 1.2.0 and later; full screen at start only when
  **Settings → Open the attendance screen full screen when the connector starts** is ticked).
  **Full screen** makes it a kiosk; **Esc** leaves full screen. Keep the program
  open — minimise it rather than closing it.
- A press shows the person's name, roll number or staff code, class and section, time and status:
  *Present*, *Late*, *Checked in*, *Checked out*, or *Already scanned*.
- *Fingerprint not recognised*, *press again* (poor quality) and *reader not connected* are explained on screen.
- With no internet, scans show *Saved on this computer* and are sent later by themselves.
  The sidebar shows how many are waiting.

The **Dashboard** shows the reader, Daffodils ERP and sync state (green / yellow / red), today's
counts, people enrolled, recent scans and problems.

**In Daffodils ERP** (a browser): **Attendance Tracker → Fingerprint Machines → Machines** shows the
connector as a card (**Connected**, **Reader unplugged**, or **Last heard …**) with today's scans
below it; **Punch log** lists every scan by day; the attendance register is filled at the same
moment. A scan the server did not accept is on the connector's **History** page with the reason.

## Visitors' fingerprints (Visitor Desk, version 1.1.0 and later)

Put the connector and its reader at **reception** (or on the computer the Visitor Desk is used on).
Nothing else to set up: once paired, the connector waits for the desk's requests by itself.

1. On the website: **Visitor Desk → Desk**. The **Fingerprint** panel lists this connector (choose it
   if there are several).
2. Tick **The visitor agrees to give their fingerprint**, then **Read fingerprint**. The connector's
   Attendance screen shows *Visitor Desk: Ask the visitor to press a finger on the reader*.
3. A visitor who came before is found with one press (their details fill the desk's form). A new
   visitor presses the same finger three times; the fingerprint is kept when the desk checks them in,
   and reaches every connector of the school within a minute or two.

While the desk is reading, the reader belongs to it: the press is never attendance. A student's or
staff member's finger is refused; a visitor pressing for attendance sees *Visitor* and no scan is
made. An older connector (1.0.0) keeps marking attendance but is not offered for visitors: install
1.1.0 over it. The Visitor Desk needs the internet (attendance does not).

## Upgrade

Run the new installer over the old one. From 1.2.0 the installer closes an open connector by itself
(an older one: it asks you to close its window, then **Retry**). Settings, fingerprints and waiting
scans are kept. When the school's Daffodils ERP server offers a newer version, **About & updates** shows it
with **Download from {site}** (only Daffodils ERP's own download sites are opened); the connector never
installs anything by itself.

Version 1.2.0 also: keeps Windows awake while the attendance screen shows; reconnects the reader and
syncs after sleep; restarts by itself after a crash or a Windows update; shows a red banner when scans
are kept but not sent (removed or switched off on the website, or the computer's clock is wrong).

Version 1.3.0: connects with a **pairing code** from the website (no password typed on that computer);
the admin's sign-in picks the right account when an email or mobile number is in several schools, and a
refused sign-in says why; **Show password** and a Caps Lock warning; moving a computer to another school
asks first and never sends the old school's waiting scans to the new one.

Version 1.4.0: now the **Daffodils Biometric Connector** (installs over 1.3.0 and keeps everything);
a scan kept while offline is corrected by the computer's clock as it was at that moment; a blocked
connection (office proxy, antivirus, Wi-Fi sign-in page) is told apart from a wrong clock; enrolling
says at once when there is no internet; a pairing key that Windows can no longer read says so; start
with Windows is set again after a reinstall; a Daffodils ERP Desktop address is explained (Desktop
reads the reader itself); the installer has a button to ZKTeco's driver page.

## Uninstall

**Settings → Apps → Daffodils Biometric Connector → Uninstall.** The data folder
`%LocalAppData%\IlmForge\BiometricConnector` is **kept** so no unsent scan is lost. To remove
everything from the computer, first check the sidebar shows *0 scan(s) waiting to send*, then delete
that folder. To stop the connector being used by Daffodils ERP, also remove it from Daffodils ERP's
**Machines** page (or **Settings → Unpair this computer** in the connector).

## Backups

The connector backs itself up daily (the last 7 are kept). **Backup & restore** makes a backup now
(to Documents by default) or restores one (the program restarts). A backup contains encrypted
fingerprints that only this Windows user on this computer can read. Restored on another computer
(or by another Windows user), its scans waiting to be sent are kept, the fingerprints are downloaded
again from Daffodils ERP by themselves, and the connector may ask to be paired again.
