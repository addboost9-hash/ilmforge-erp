# Daffodils ERP — USB fingerprint reader with Daffodils ERP online (Biometric Connector)

This guide is for the person who sets up a small USB fingerprint reader at a school that
uses **Daffodils ERP online** (in a browser), and for the office staff who enrol students and
staff and take attendance with it. It goes from start to end: which option is yours, what
to buy, installing, pairing with the school's Daffodils ERP, enrolling, daily use, the Visitor
Desk, and what to do when something does not work.

A browser cannot reach a USB reader by itself, so a small free Windows program, the
**Daffodils Biometric Connector**, runs on the computer the reader is plugged into. It reads
the fingers and sends each scan to Daffodils ERP within seconds. With no internet it keeps the
scans on that computer and sends them when the internet comes back.

## Mukhtasar tareeqa (Roman Urdu)

**1.** Reader (ZKTeco **Live20R**) ke saath ZKTeco ka driver **ZKFinger SDK 5 (64-bit)** aata
hai. Usay us computer par **aik dafa** install karein jis mein reader lagana hai. Phir reader
USB port mein lagayein (hub mein nahi, seedha computer mein).

**2.** Daffodils ERP website kholein: **Attendance Tracker → Fingerprint Machines → Add a machine or
reader → Small USB fingerprint reader → Download the connector**. File chala kar install karein.
Agar Windows kahe *"Windows protected your PC"* to **More info → Run anyway**.

**3.** Connector khud set-up kholta hai. **Server address** pehle se likha hota hai
(`https://ilmforge-erp.onrender.com`): **Next** dabayein. **Connect to your school** step par
sab se aasaan tareeqa **Pairing code** hai: website par (admin ke account se) **Get a pairing
code** dabayein, jo 8 harf ka code aaye (maslan `K7M4-QX9P`) woh connector mein likhein →
**Check code** → branch chunein → **Pair this computer**. Is computer par koi password nahi
likhna parta. Code 15 minute tak, sirf aik dafa chalta hai (connector 1.3.0 ya naya).
Doosra tareeqa: **Admin email and password**, wohi jo website par istemal karte hain. Website
par aik minute mein *"paired"* aa jata hai. Baqi steps khud check hote hain: har step par
**Next** dabate jayein.

**4.** Connector mein **Enrol fingerprints** → naam ya roll number likh kar bachay ko chunein →
**Enrol** → **wohi ungli teen dafa** reader par rakhein (har dafa utha kar).

**5.** Phir **Attendance** page khula chhod dein. Har ungli rakhne par hazri Daffodils ERP mein foran
lag jati hai. Internet na ho to scan computer mein mehfooz rehte hain aur baad mein khud chale
jate hain.

**6.** School ke waqt computer **on** rakhein, Windows sleep **Never**, aur connector **band na
karein** (minimise kar sakte hain).

Madad ke liye: WhatsApp **0346-5146609**.

---

**Contents**

1. [Which option is yours](#1-which-option-is-yours)
2. [Before you buy](#2-before-you-buy)
3. [Install the reader's driver (once)](#3-install-the-readers-driver-once)
4. [Install the connector](#4-install-the-connector)
5. [Set-up: pair the computer with Daffodils ERP](#5-set-up-pair-the-computer-with-daffodils-erp)
6. [Enrol students and staff](#6-enrol-students-and-staff)
7. [Every day](#7-every-day)
8. [Visitors' fingerprints at the Visitor Desk](#8-visitors-fingerprints-at-the-visitor-desk)
9. [When something does not work](#9-when-something-does-not-work)
10. [A new version, a new computer, removing it](#10-a-new-version-a-new-computer-removing-it)

## 1. Which option is yours

| You have | You use Daffodils ERP | What to do |
|---|---|---|
| A small USB reader (no screen) | Online, in a browser | **This guide**: the Daffodils Biometric Connector |
| A small USB reader (no screen) | Daffodils ERP Desktop on that same computer | No connector needed: Desktop reads the reader itself (*USB fingerprint reader guide*) |
| A ZKTeco or eSSL wall machine with a screen | Online or Desktop | Add it as a ZKTeco machine: it sends by itself over the network |
| A Hikvision face or finger terminal | Online or Desktop | Add it as Hikvision |
| Any other machine | Online or Desktop | Upload its log file from a USB stick, or give it the private web link |

All of these are added at **Attendance Tracker → Fingerprint Machines → Add a machine or reader**;
the page explains each one.

## 2. Before you buy

| Works | Model |
|---|---|
| Yes (recommended) | **ZKTeco Live20R** (also sold as **SLK20R**) |
| Yes | ZKTeco ZK9500 |
| No | ZK4500, ZK6500, Mantra, SecuGen, DigitalPersona / U.are.U, Futronic, Suprema: they use other makers' libraries |

- Ask the seller for the **ZKFinger SDK 5 for Windows (64-bit)** with the reader (on a CD, a
  USB stick or a download link).
- The computer: **Windows 10 or 11, 64-bit**, a free USB port, internet most of the day.
  One reader per computer. No server and no static IP are needed.
- One reader handles a school gate well: a press takes about one second. A large school
  can use two or more computers, each with its own reader and connector.

## 3. Install the reader's driver (once)

1. Run the **ZKFinger SDK** setup from the seller. If it asks, choose **x64 (64-bit)**.
   Click through to the end. (Windows may ask for an administrator's permission.)
   No CD? ZKTeco's page is
   `https://www.zkteco.com/en/Biometrics_Module_SDK/ZKFinger-SDK-for-Windows` (the
   connector's installer has a button for it). The download there needs a ZKTeco account,
   so the seller is usually quicker.
2. Plug the reader **straight into a USB port of the computer** (not a hub or extension).
   Its light comes on.
3. Check: Windows **Device Manager** shows the reader with no yellow warning mark.

> If only the 32-bit library was installed, the connector cannot open the reader. Run the
> SDK setup again and choose the 64-bit (x64) option.

## 4. Install the connector

1. In Daffodils ERP (a browser, signed in as the school's admin): **Attendance Tracker →
   Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader**.
2. Press **Download the connector** on that computer and run
   `DaffodilsBiometricConnectorSetup.exe` (before version 1.4.0:
   `IlmForgeBiometricConnectorSetup.exe`) → **Next** → **Install** → leave **Open the
   connector now** ticked → **Finish**. It installs over an older connector and keeps its
   pairing, fingers and unsent scans.
3. If Windows SmartScreen says *"Windows protected your PC"*: **More info → Run anyway**.
   (Only for the file you downloaded from Daffodils ERP's page.)

No administrator rights are needed for the connector itself, and nothing else has to be
installed first. The connector starts by itself when this Windows user signs in (set-up
ticks **Start the connector when this Windows user signs in**; Settings can change it).

> **Many computers:** `DaffodilsBiometricConnectorSetup.exe /VERYSILENT /SUPPRESSMSGBOXES`
> installs with no questions. Each computer is then paired once (next step).

> Keep that Daffodils ERP page open: it shows the **Server address** to type into the connector,
> and it says *"paired"* by itself once the next step is done.

## 5. Set-up: pair the computer with Daffodils ERP

The connector opens its set-up the first time. The steps on the left turn green one by one;
most check themselves. Press **Next** after each.

| Step | What you do |
|---|---|
| Daffodils ERP server | Type `https://ilmforge-erp.onrender.com` (the address on Daffodils ERP's page). Not the website address ending in *vercel.app* |
| Test the connection | Nothing. The first time a sleeping server can take up to a minute |
| Connect to your school | **Pairing code (easiest, connector 1.3.0 and later)**: on Daffodils ERP's page press **Get a pairing code**, type the 8-character code here → **Check code**. No password is typed on this computer; a code works once, for 15 minutes. **Or Admin email and password**: the same email (or mobile number) and password as on the website (the school code only if your account is in more than one school; the school's link can be pasted instead). The password is never stored |
| School and branch | Choose **All branches** or one branch, give the reader a name (e.g. *Main gate reader*), press **Pair this computer** |
| Connect the reader | Plug the reader in, if it is not already |
| Driver and library | Nothing: it checks the USB port, Windows' driver and ZKTeco's library |
| Test a press | **Start the test**, press any finger once (nothing is kept) |
| Attendance rules | Usually leave **Automatic**: Daffodils ERP decides check-in or check-out by the school's rules |
| Offline storage, Test sync, Save securely | Leave the boxes ticked and press the buttons shown |
| Finish | Read the summary, press **Finish** |

After **Pair this computer**, Daffodils ERP's page shows *"{name} is paired on {computer}"* and the
reader appears as a card on the **Machines** tab.

## 6. Enrol students and staff

Only the school's admin can enrol (the connector asks them to sign in; the sign-in ends after
15 minutes without use). Enrolling needs the internet; attendance does not.

1. In the connector: **Enrol fingerprints** → **Student** or **Teacher / staff** → type a name,
   roll number or ID → **Search** → choose the person.
2. For a student, write the parent or guardian who agreed and tick the agreement box.
3. Choose the finger (**Right index** is the default) → **Enrol** → press the **same finger
   three times**, lifting it each time.
4. *Saved*: the finger works at once, and Daffodils ERP shows it on **People & fingers**.

**Plan it by class.** About one minute per person: a class of 40 takes 40–45 minutes. Enrol
staff first, then one class at a time, with the class teacher calling names. Enrol a second
finger for children whose first finger reads poorly.

## 7. Every day

- Open the connector's **Attendance** page (or **Full screen** for a kiosk; **Esc** leaves it).
  Keep the program open all school day: minimise it, do not close it.
- Each press shows the name, class, time and *Present*, *Late*, *Checked in*, *Checked out*
  or *Already scanned*. Daffodils ERP's attendance register is filled at the same moment.
- With no internet, presses show *Saved on this computer* and go to Daffodils ERP by themselves
  later. Nothing is lost.
- In Daffodils ERP, **Fingerprint Machines → Machines** shows the reader's card: **Connected**,
  **Reader unplugged** or **Last heard …**, with today's presses below.
- Windows settings for that computer: **Sleep: Never** (Settings → System → Power), and the
  connector set to start when Windows starts (the set-up does this).

## 8. Visitors' fingerprints at the Visitor Desk

Put the connector and its reader at reception. Nothing else to set up.

1. Daffodils ERP: **Visitor Desk → Desk**. The **Fingerprint (optional)** panel shows *"Reader:
   {name} on {computer}"*.
2. Tick **The visitor agrees to give their fingerprint** → **Read fingerprint**.
3. A visitor who came before is found with one press: their details fill the form. A new
   visitor presses the same finger three times; it is kept when you check them in.
4. Wrong person found? **Not this person? Clear** empties what it filled in.

A visit can always be saved without a fingerprint. While the desk is reading, a press is
never attendance.

## 9. When something does not work

| You see | What to do |
|---|---|
| Daffodils ERP's card: **Last heard 10 min ago** (red) | Check that the computer is switched on and the connector is open. Presses made meanwhile are kept there and sent by themselves |
| **Reader unplugged** (yellow) | Plug the reader into a USB port of the computer itself. In the connector: **Reconnect reader** (on its Attendance or Fingerprint reader page) |
| Set-up stops at **Driver and library** | Install the ZKFinger SDK (64-bit), unplug and plug the reader in, then **Check again**. **Open the setup guide** on that step opens this guide |
| *Fingerprint not recognised* | That finger is not enrolled on this school's Daffodils ERP, or it was pressed lightly. Press flat and still; enrol it again if it keeps happening |
| Pressed, but not in the attendance register | Look at the connector's **History** page: it says why a scan was not accepted (for example a person not on the school's lists, or a holiday) |
| Times are off by minutes or hours | Set the computer's date, time and time zone to automatic (Settings → Time & language) |
| The card says **Waiting for the connector** | The set-up was not finished: open the connector and finish its steps |
| **Server address** step fails | Type `https://ilmforge-erp.onrender.com` exactly. Check the computer has internet |
| Sign-in refused | Use a **pairing code** instead (step 5): no password needed. Otherwise the connector says why: *not right* → type the website's email/mobile and password exactly, Caps Lock off (**Show password** helps); *not an admin account* → use the school's admin account (a teacher's or principal's cannot pair); *mobile number not verified* → sign in once on the website and verify it; *school not active* → renew the school's plan; *too many wrong passwords* → wait 15 minutes |
| *That pairing code is not right, or it has expired* | Press **Get a new code** on Daffodils ERP's page and type the new one (a code works once, for 15 minutes) |
| The connector asks to **move this computer to another school** | It was set up for another school before. **Yes** removes that school's fingerprints from this computer; its scans not sent yet are kept aside in History and never sent to the new school |
| Two cards for the same computer | Remove the older one on Daffodils ERP's **Machines** tab (**Remove**) |

Still stuck? In the connector, open **Logs**, select the last lines → **Copy selected**, and
send them on WhatsApp to **0346-5146609** with a photo of the screen.

## 10. A new version, a new computer, removing it

- **A new version**: when Daffodils ERP offers one, the connector's **About & updates** page shows it
  with a download button. Run the new installer over the old one; settings, fingerprints and
  waiting scans are kept. It never updates by itself.
- **A new computer**: install the connector there and pair it (step 5). The fingerprints come
  from Daffodils ERP by themselves. Then remove the old computer's card on the **Machines** tab.
- **Stop using a computer**: on Daffodils ERP's **Machines** tab, open its card → **Remove**. Then
  uninstall from Windows: **Settings → Apps → Daffodils Biometric Connector → Uninstall**.
