# Daffodils ERP Desktop — USB fingerprint reader (ZKTeco Live20R)

This guide is for the person who sets up a small USB fingerprint reader at a school, and
for the office staff who enrol students and staff on it. It goes from start to end: what
to buy, installing ZKTeco's driver, the computer's settings, connecting the reader to
Daffodils ERP, enrolling fingers, daily use, and what to do when something does not work.

The reader is the small kind **without a screen** that plugs into a computer's USB port:
**ZKTeco Live20R** (the same reader is also sold as **SLK20R**), and the older **ZK9500**. A wall-mounted fingerprint machine with its own screen (K40, MB160,
uFace…) is set up differently: see the *Attendance Devices Guide*.

## Mukhtasar tareeqa (Roman Urdu)

**1.** Reader ke saath ZKTeco ka driver **ZKFinger SDK for Windows** aata hai (CD par, ya
dukaan wale se, ya ZKTeco ki website se). Usay computer par **aik dafa** install karein.

**2.** Reader ko usi computer ke USB port mein lagayein jis par **Daffodils ERP Desktop** install
hai aur chal raha hai.

**3.** Daffodils ERP kholein: **Attendance Tracker → Fingerprint Machines → Machines**. Neeche
**Fingerprint reader on this computer (USB)** mein aik minute ke andar **Connected** likha
aa jayega. Kuch add nahi karna, kuch type nahi karna.

**4.** **Enrol a finger** dabayein, student ya staff ka naam likh kar chunein, ungli chunein
(pehle se **Right index**), **Start** dabayein, aur **wohi ungli teen dafa** reader par
rakhein (har dafa utha kar dobara).

**5.** Bas. Ab jab bhi woh ungli reader par rakhein, hazri **foran** lag jati hai: Present
ya Late, aur chhutti ke waqt dobara rakhne par Left. Daffodils ERP ka koi bhi page khula ho.

**6.** Pehli dafa window band karne par Daffodils ERP poochhta hai: **Keep running in the
background** chunein. Phir window band karne par bhi reader kaam karta rahega, aur Daffodils ERP
Windows ke saath khud khul jayega.

---

**Contents**

1. [What you need](#1-what-you-need)
2. [Install ZKTeco's driver (once)](#2-install-zktecos-driver-once)
3. [Settings on the computer](#3-settings-on-the-computer)
4. [Plug in: Daffodils ERP connects by itself](#4-plug-in-daffodils-erp-connects-by-itself)
5. [Attendance rules (once)](#5-attendance-rules-once)
6. [Enrol students and staff](#6-enrol-students-and-staff)
7. [Every day](#7-every-day)
8. [Where the attendance shows](#8-where-the-attendance-shows)
9. [Another reader, another computer, backups](#9-another-reader-another-computer-backups)
10. [Problems and what to do](#10-problems-and-what-to-do)
11. [What the reader does not do](#11-what-the-reader-does-not-do)
12. [Checklist: start to end](#12-checklist-start-to-end)

---

## 1. What you need

| | What | Notes |
|---|---|---|
| Reader | ZKTeco **Live20R** / **SLK20R** (or ZK9500) | One reader per computer. Other makes (Mantra, SecuGen, DigitalPersona) are not supported. |
| Computer | Windows 10 or 11, 64-bit, a free USB port | The computer where **Daffodils ERP Desktop** is installed and runs (the school's main Daffodils ERP computer). |
| Driver | **ZKFinger SDK for Windows** (version 5.x) | ZKTeco's driver package for these readers. Free; see section 2. |
| Daffodils ERP | **Daffodils ERP Desktop**, installed and activated, with the school set up | See the *Offline Setup Guide*. One school on the computer. |
| Who | An admin or principal account in Daffodils ERP | Only they can enrol fingers. |

> This guide is for **Daffodils ERP Desktop**, which reads the reader itself. A school on
> **Daffodils ERP online** (in a browser) uses the same reader with the free **Daffodils ERP Biometric
> Connector** instead: see the *Biometric Connector guide* (Daffodils ERP online → Attendance
> Tracker → Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader).

The reader must be plugged into **the computer that runs Daffodils ERP Desktop**. Other
computers that open Daffodils ERP over the school network (in a browser) cannot use a reader
plugged into them.

---

## 2. Install ZKTeco's driver (once)

The reader needs ZKTeco's driver package, **ZKFinger SDK for Windows**. It installs the
driver for the reader and ZKTeco's fingerprint library (`libzkfp.dll`), which Daffodils ERP uses.
You install it **once per computer**.

**Where to get it**

- On the **CD** (or download link) that came with the reader: a folder named like
  *ZKFinger SDK* with a setup file inside.
- From the **seller** of the reader: ask for "ZKFinger SDK for Windows, version 5".
- From **ZKTeco's website**:
  `https://www.zkteco.com/en/Biometrics_Module_SDK/ZKFinger-SDK-for-Windows` (the
  **Driver needed** panel in Daffodils ERP opens this page too). The download there needs a
  ZKTeco account, so the seller is usually quicker.

**Install it**

1. Copy the SDK folder to the computer and unzip it if it is a `.zip`.
2. Open the folder and run its **setup** file (the name changes with the version, for
   example *ZKFinger SDK … Setup.exe*). Right-click → **Run as administrator** if
   Windows asks.
3. If the setup offers **x64** and **x86**, choose **x64** (64-bit Windows).
4. Click **Next** to the end and **Finish**. If it asks to restart Windows, restart.

**Check it**

- Plug the reader in. In **Device Manager** (right-click **Start** → **Device Manager**) the
  reader is listed (for example as *Live20R* or *SLK20R*) **without a yellow warning
  sign**.
- The file `C:\Windows\System32\libzkfp.dll` exists. Daffodils ERP needs this 64-bit one: if the
  file is only in `C:\Windows\SysWOW64`, the 32-bit setup was installed. Run the SDK setup
  again and choose **x64**.

> Do not leave another fingerprint program open on that computer (ZKTime, ZKBio Time, the
> SDK's own demo program): only one program can use the reader at a time.

---

## 3. Settings on the computer

These keep the reader working all day. Set them once.

| Setting | Where | Set to |
|---|---|---|
| Sleep | Windows **Settings → System → Power** (*Power & sleep*, or *Screen and sleep*) | **Never** while plugged in (the screen may still turn off) |
| USB power saving | **Device Manager → Universal Serial Bus controllers →** each **USB Root Hub → Properties → Power Management** | Untick **Allow the computer to turn off this device to save power** |
| USB port | — | Plug the reader **directly** into the computer, not into a hub without its own power |
| Daffodils ERP on closing the window | The first time the window is closed, Daffodils ERP asks; later, its menu **File → Keep running when this window is closed** | **Keep running in the background**: closing the window keeps Daffodils ERP running next to the clock (tray), and the reader keeps working |
| Daffodils ERP when Windows starts | Its menu **File → Open when Windows starts** (ticked by itself when you choose Keep running) | Daffodils ERP opens by itself every morning, next to the clock, without a window |

---

## 4. Plug in: Daffodils ERP connects by itself

1. Open **Daffodils ERP Desktop** and sign in as an admin.
2. Plug the reader into a USB port.
3. Go to **Attendance Tracker → Fingerprint Machines**, tab **Machines**.
4. Under the school's machines is **Fingerprint reader on this computer (USB)**. Within
   a minute it shows **Connected**, with the reader's serial number (SN) and how many
   fingers are saved.

Nothing has to be added or typed: Daffodils ERP finds the reader by itself, and finds it again
whenever it is unplugged and plugged back in. The first time, the reader is also added to
the school's machines as **Fingerprint reader (USB)**, so its punches can be picked out in
the punch log.

What the panel's label means:

| Label | Meaning | What to do |
|---|---|---|
| **Connected** | Ready: enrol and use | — |
| **Starting…** | Daffodils ERP is starting ZKTeco's driver (a few seconds) | Wait |
| **Not plugged in** | The driver is there, no reader is found | Plug the reader in; see section 10 if it stays |
| **Driver needed** | ZKTeco's driver (ZKFinger SDK) is not installed, or could not be used | Section 2. The panel also says what Windows sees on its USB ports. |

---

## 5. Attendance rules (once)

The reader marks attendance by the same rules as every machine and scanner in Daffodils ERP.
Check them once in **Fingerprint Machines → Rules → Late times and check-out**:

- **Students late after**: a first press after this time is marked **Late**, before it
  **Present**.
- **Staff without a shift late after**, and **Staff shifts** for staff with fixed times.
- **Minutes before a second punch is a check-out**: a press within these minutes of the
  arrival is "already marked"; a press after them is the check-out (**Left**).

---

## 6. Enrol students and staff

Every person has a **Device ID** in Daffodils ERP (shown on **People & fingers**). The reader
saves each finger under that number by itself; nothing has to be typed.

### From the Machines tab

1. In the reader's panel, click **Enrol a finger**.
2. Under **Whose finger?**, type a name, roll number or employee code, and click the
   person.
3. Choose the finger (**Right index** is chosen already). Click **Start**.
4. The panel says **Press [name]'s right index on the reader.** Put the finger flat on the
   reader, hold it still for a moment, lift it.
5. **Good. Lift the finger and press it again (1 of 3 done).** Press again, then a third
   time. The three bars fill up.
6. **Saved: [name]'s right index. From now on a press on the reader marks attendance.**
7. **Enrol another finger** for the same person, or **Someone else** for the next person.
   **Close** when done.

### From the People & fingers tab

On a person's row click **Enrol**, choose the machine **Fingerprint reader (USB)** and the
finger, click **Start on the reader**, and press the finger three times. The progress
shows in the person's row.

### Good to know

- **Enrol two fingers** per person (for example right index and left index): if one is
  cut or dirty, the other still works.
- Press with a **clean, dry** finger, **flat** on the middle of the glass, and hold it
  still for about a second. Very dry fingers: breathe on the finger or touch the forehead
  first.
- Small children: a **thumb** is often read better than the index finger.
- A finger can belong to **one person only**: Daffodils ERP refuses to save a finger that is
  already saved for someone else, and says for whom.
- To enrol someone again (a poor first enrolment, the wrong person chosen): pick the
  person and click **Take their fingers off the reader**, then enrol again.
- Only the fingerprint pattern (a template, numbers) is saved in Daffodils ERP, not a picture
  of the finger.

What the messages mean while enrolling:

| Message | What to do |
|---|---|
| **That was another finger: press … again** | A different finger was pressed: press the same finger as the first time |
| **This finger is already saved for [name]** | That finger is someone else's: check who is enrolling |
| **This finger is already saved for [same person]: nothing to do** | It is saved already. To redo it: **Take their fingers off the reader**, then enrol |
| **The three presses could not be joined…** | Start again; press flat and still each time |
| **Nobody pressed the finger for a minute and a half** | Start again |
| **The fingerprint reader was unplugged** | Plug it in, wait for **Connected**, start again |
| **User number … belongs to someone else on the machines** | That number is linked to another person: **People & fingers → Users on the machines**, link or remove it first |

---

## 7. Every day

1. Open Daffodils ERP Desktop in the morning (or let it start with Windows, section 3) and keep
   it open. The reader works whichever Daffodils ERP page is open, and when the window is
   minimised.
2. Each student and staff member puts their enrolled finger on the reader when they arrive.
3. Attendance is marked **at once**. The panel's **Last presses** shows each press:

| Shown | Meaning |
|---|---|
| **Present** / **Late** · name | Arrival marked |
| **Already marked** · name | Pressed again soon after: nothing changes |
| **Left** · name | Pressed again after the check-out minutes: marked as leaving |
| **Not recognised** | Finger not enrolled, or pressed badly: press again flat and still, or enrol it |
| **Not marked** | For example a student who has left the school |

On readers with a coloured light it flashes green for a recognised finger and red for one
that is not.

---

## 8. Where the attendance shows

- **Fingerprint Machines → Machines → Today's punches**: each press, with the machine
  **Fingerprint reader (USB)**.
- **Fingerprint Machines → Punch log**: any days; choose the machine **Fingerprint reader
  (USB)** to see only the reader's punches; CSV download.
- **Attendance Register**, **Attendance Report** and the other attendance reports, exactly
  as a punch on a wall machine or a scanned card.
- **Fingerprint Machines → Staff timesheet** (admin): each staff member's month against
  their shift: arrived, left, hours, late and early minutes.
- **People & fingers**: how many fingers each person has saved (**Kept**), and
  **Fingerprint reader (USB)** under *On machines*.

---

## 9. Another reader, another computer, backups

- **The fingerprints are kept by Daffodils ERP, not in the reader.** A new or replaced reader of
  the same kind works at once with everyone already enrolled.
- **Backups**: the fingerprints are part of Daffodils ERP's records, so every Daffodils ERP backup
  (**File → Back up now**) includes them.
- **Another computer**: install ZKTeco's driver there (section 2), restore the school's
  backup in Daffodils ERP Desktop on it, and plug the reader in.
- **Wall-mounted machines**: fingers saved with the USB reader are kept for the USB reader
  only and are **not** copied to a wall machine; fingers on a wall machine are not used by
  the USB reader. Enrol on each.

---

## 10. Problems and what to do

| Problem | What to do |
|---|---|
| **Driver needed**, and *Windows sees no ZKTeco reader plugged in now* | Check the cable; try another USB port (directly on the computer); try the reader on another computer to see if its light comes on |
| **Driver needed**, and *Windows sees … but its driver is not installed* | Install the ZKFinger SDK (section 2), then unplug and plug the reader in |
| **Driver needed**, and Windows sees the reader | The SDK is not installed or not complete: install it again (section 2). No restart of Daffodils ERP needed |
| *The ZKTeco driver on this computer is the 32-bit one…* | Install the ZKFinger SDK again and choose **x64** |
| **Not plugged in**, but the reader is plugged in | Close other fingerprint programs (ZKTime, ZKBio Time, the SDK demo); unplug the reader, wait 5 seconds, plug it in |
| The reader stops working after some time | Section 3: USB power saving off, sleep **Never** |
| **Not recognised** often for one person | Clean, dry finger, flat and still; **Take their fingers off the reader** and enrol again; enrol a second finger |
| **Not recognised** for everybody | Wipe the reader's glass with a soft dry cloth; check that the people are enrolled on this reader (the panel shows how many fingers are saved) |
| The reader's panel is not on the Machines page | You are in Daffodils ERP online (a browser): use the Daffodils Biometric Connector (its own guide), or Daffodils ERP Desktop on the computer the reader is plugged into |
| *The reader works for one school on this computer* | Daffodils ERP Desktop holds more than one school: the reader is used only where there is one school |
| Presses stop being marked when the window is closed | Daffodils ERP was closed. Tick **File → Keep running when this window is closed** so closing keeps it running (section 3) |

If something else goes wrong: **Help → Open the logs folder** in Daffodils ERP Desktop, and send
the files to Daffodils ERP support (WhatsApp 0346-5146609) with a photo of the reader's panel.

---

## 11. What the reader does not do

- It is not read by **Daffodils ERP online** in a browser: online, the Daffodils Biometric Connector reads it (section 1).
- It does not read **cards or faces** (the Live20R reads fingers only).
- Fingers saved with it are not sent to **wall-mounted machines** (section 9).
- One reader per computer: if two are plugged in, the first one found is used.
- Readers of other makes (Mantra, SecuGen, DigitalPersona…) are not supported.

---

## 12. Checklist: start to end

| ✓ | Step | Section |
|---|---|---|
| ☐ | Daffodils ERP Desktop installed, activated, school set up, admin account | 1 |
| ☐ | ZKFinger SDK installed (x64); reader in Device Manager without a warning sign | 2 |
| ☐ | Sleep **Never**, USB power saving off, reader directly on the computer | 3 |
| ☐ | Reader plugged in: **Connected** in **Fingerprint reader on this computer (USB)** | 4 |
| ☐ | **Rules → Late times and check-out** checked | 5 |
| ☐ | Everyone enrolled (two fingers each), from **Machines** or **People & fingers** | 6 |
| ☐ | A test press: **Present** / **Late** with the right name in **Last presses** | 7 |
| ☐ | The press is in **Today's punches** and the **Attendance Register** | 8 |
| ☐ | A backup made after enrolling (**File → Back up now**) | 9 |
