# Troubleshooting

Messages are shown as the connector shows them. **Logs** (in the connector) lists what happened;
**Copy selected** or **Open the logs folder** gives the files to send to Daffodils ERP support. Logs never
contain fingerprints, passwords, keys or sign-in tokens.

## Reader

| Message | What to do |
|---|---|
| *No fingerprint reader is plugged in…* | Check the cable; use a USB port on the computer itself; try another port; check the reader's light comes on |
| *A ZKTeco fingerprint reader is plugged in, but Windows has no working driver for it…* | Install the ZKFinger SDK ([DEVICE-SETUP.md](DEVICE-SETUP.md)), then unplug and plug the reader in |
| *The ZKTeco fingerprint library (libzkfp.dll) is not installed…* | Install the ZKFinger SDK (x64), then **Reconnect reader** |
| *…is for a different kind of Windows (32/64-bit)…* | Install the **64-bit** ZKFinger SDK |
| *…could not be opened: another program is using it…* | Close ZKTeco's demo, ZKTime / ZKBio Time, Daffodils ERP Desktop's USB reader; **Reconnect reader** |
| *The ZKTeco library sees no reader…* | Unplug, wait 5 seconds, plug in directly (not through a hub) |
| *The fingerprint reader stopped answering…* / stops after a while | Windows USB power saving off and sleep **Never** ([DEVICE-SETUP.md](DEVICE-SETUP.md)) |
| *Fingerprint device is not supported. Please install the correct driver or SDK.* | The reader is not a supported make (DigitalPersona, SecuGen…): use a ZKTeco Live20R / SLK20R or ZK9500 |
| Red banner *SIMULATED READER — TESTING ONLY* | **Fingerprint reader** page → switch the simulated reader off |

## Attendance screen

| Message | What to do |
|---|---|
| *Fingerprint not recognised* | Press again, flat and still. If it keeps failing for one person, enrol that finger again or a second finger; check they are enrolled (Enrol page) |
| *Not recognised* for everybody | Wipe the reader's glass with a soft dry cloth; check **Dashboard → People enrolled** is not 0; **Sync now** |
| *The finger could not be read clearly…* | Clean, dry finger, flat and still, covering the reader |
| *Already scanned* | The same person pressed again within the "already scanned" time (Settings): nothing new is sent |
| *Saved on this computer: it is sent to Daffodils ERP when the internet is back.* | Nothing: it is sent by itself. **Sync** shows what is waiting |
| *Not marked* / rejected scans on the Dashboard | Daffodils ERP refused them (for example the person left, or the scan was older than 30 days); see **History** for the reason |
| *No fingerprints are loaded yet…* | Enrol people, or wait for the first sync |
| Attendance does not start | Set-up is not finished (every required step green), or the reader is not connected |
| *Visitor* — "… is a visitor (kept by the Visitor Desk)" | That finger is a visitor's: visitors check in at the desk, not here. If it is really a staff member or student, an admin removes it on the Visitor Desk (open the visit, **Remove fingerprint**), then enrols it |

## Visitor Desk (visitors' fingerprints)

| Message on the desk | What to do |
|---|---|
| *Update the Daffodils Biometric Connector … to version 1.1.0* | Install 1.1.0 over the old version on that computer (settings, fingerprints and scans are kept) |
| *To read visitors' fingerprints, install the Daffodils Biometric Connector…* | No connector is paired with this school, or all are switched off (**Machines**) |
| *… looks offline* | Open the connector on that computer and check its internet; it shows *Connected* on the Dashboard |
| *The fingerprint reader on … is not connected* | Plug the reader in and wait for *Connected* |
| *The reader on … is busy with …* | An enrolment or capture test is running on that computer: finish or cancel it, then read again |
| *This finger is enrolled for attendance (…)* | It is a student's or staff member's finger: they are not kept as visitors |
| *Nobody pressed a finger for a minute* / *The connector did not answer* | Read again; check the connector is open (it waits for the desk only while running) |
| *…comes from the connector's simulated reader* | **Fingerprint reader → Switch off the simulated reader (use the real one)**, then use the real reader |

## Daffodils ERP connection

| Message | What to do |
|---|---|
| *The address must start with https://…* | Use the HTTPS address (`https://ilmforge-erp.onrender.com` for Daffodils ERP online). The website address (`…vercel.app`) does not work here |
| Connection test slow, then OK | Normal: a sleeping server can take up to a minute to wake |
| *This connector is not paired any more…* | It was re-paired elsewhere or removed in Daffodils ERP: **Settings → Pair again** (administrator) |
| *Something on this network is blocking the secure connection (a Wi-Fi sign-in page, a finished internet package, or a firewall)…* | The clock is not the problem: do not change it. Open any website in a browser on this computer: finish the Wi-Fi sign-in page, recharge the internet package, or ask whoever runs the firewall to allow the Daffodils ERP server address. Scans are kept and sent by themselves once the connection works |
| *The connection to Daffodils ERP could not be trusted: this computer's date or time is wrong…* | This computer's date is outside the server certificate's dates (often a flat CMOS battery): **Set time automatically** on, then **Sync now** |
| *This looks like a Daffodils ERP Desktop address on the school network…* | The connector is for Daffodils ERP online (`https://ilmforge-erp.onrender.com`). With Daffodils ERP Desktop, plug the USB reader into the Desktop computer: Desktop reads it by itself |
| *The pairing key on this computer can't be read…* | Windows' password was reset by an administrator, or the data was copied from another computer or user. **Settings → Pair again / change branch** (administrator); scans waiting here are kept and sent after pairing |
| Sign-in does not work at step 3 | Easiest: choose **Pairing code** instead. On the Daffodils ERP website: **Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader → Get a pairing code**, type it into the connector → **Check code** (connector 1.3.0 or later) |
| *The email/phone or password is not right…* | Use exactly what works on the Daffodils ERP website (try signing in there). The password is case-sensitive: watch the **Caps Lock is on** warning, or tick **Show password**. If the account is in several schools, also type the **school code** (on the website's connector page) |
| *This school's Daffodils ERP account is not active…* | The school's plan expired or it was switched off: renew it (or ask Daffodils ERP support), then sign in again |
| *This account is switched off in Daffodils ERP…* | The school's owner switches it on again, or sign in with another admin account |
| *Too many wrong passwords from this computer…* | Wait 15 minutes (or use a pairing code), then try again with the right password |
| *This account's mobile number is not verified yet…* | Sign in once on the Daffodils ERP website and type the code sent to the phone, then sign in in the connector |
| *… is a principal (teacher, …) account… Only the school's administrator…* | Sign in with the school's admin account, or use a pairing code made by the admin on the website |
| *Daffodils ERP asks you to change your password first…* | Sign in on the website, set a new password, then use it in the connector |
| *That pairing code is not right, or it has expired…* | Codes work once and for 15 minutes: **Get a new code** on the website and type it (letters and digits only; the dash is optional) |
| *This Daffodils ERP server does not have pairing codes yet…* | The server is older: choose **Admin email and password** instead |
| *This computer was set up for … Move it to …?* | It was paired with another school before. **Yes** removes that school's fingerprints from this computer and keeps its unsent scans aside (in **History**, never sent to the new school); then remove the old connector on that school's **Machines** page. **No** keeps the old pairing |
| *This computer is paired with … Sign in with an account of that school…* | Outside the set-up the connector only accepts the admin of the school it is paired with. To move it, open **Set-up** |
| Sign-in asked again | The administrator's sign-in ends after 15 minutes without use; scans carry on without it |
| *Enrolling needs the internet: connect first. Attendance scans still work offline.* | Enrolment saves the fingerprint in Daffodils ERP: connect, then enrol. It is said before any press; attendance carries on offline meanwhile |
| *This fingerprint comes from the connector's simulated reader…* | The simulated reader (testing only) is on: Daffodils ERP does not keep its test fingerprints. **Fingerprint reader → Switch off the simulated reader (use the real one)**, plug in the real reader, enrol again |
| *…is in another branch than this connector serves…* | The connector was paired for one branch. Enrol that student on their branch's connector, or pair this one again for **All branches** |
| *The fingerprint reader was unplugged or stopped answering…* during enrolment | Plug the reader in, wait for **Connected**, start the enrolment again (nothing was saved) |
| Daffodils ERP's machine card says the connector's clock is off | If scans are waiting to be sent, let them send first when you can (**Sync** shows *0 waiting*). Then Windows **Settings → Time & language → Date & time**: *Set time automatically* on. Up to two days off, Daffodils ERP corrects the scan times. From connector 1.4.0 each scan keeps the clock difference known when it was taken, so scans kept offline are corrected rightly even if the clock is fixed before they are sent (a scan taken before the first check-in since the connector started has none, and is corrected by the next check-in). More than two days off, scan times are **not** corrected: a clock ahead has its scans refused, a clock behind puts them on the wrong day |
| *This Daffodils ERP server does not accept this reader's fingerprints. Update Daffodils ERP.* | The server is older than the connector: update Daffodils ERP |

## Data

| Situation | What happens / what to do |
|---|---|
| Power cut during the day | Scans are written to disk before the screen confirms them; on restart the database is checked |
| *The connector's database … is damaged* | It is moved aside (kept as `damaged-…db`) and the newest good backup is used; you are told. Scans after that backup may need to be pressed again |
| Restored a backup on a new computer | Scans waiting are kept; fingerprints are downloaded again; pair again if asked |
| Moving to a new computer | Install the connector there and run the set-up (pair again). The old connector: check *0 scans waiting*, then remove it from Daffodils ERP's **Machines** page |

Support: WhatsApp **0346-5146609** with the files from **Logs → Open the logs folder** (or the lines
from **Copy selected**) and a photo or screenshot of the Dashboard.
