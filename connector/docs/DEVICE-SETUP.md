# Fingerprint reader: driver, SDK and Windows settings

## Supported readers

| Make | Models | USB vendor ID | Status in this version |
|---|---|---|---|
| ZKTeco | Live20R (also sold as SLK20R), ZK9500 | 1B55 | **Supported** through ZKTeco's ZKFinger SDK (`libzkfp.dll`) |
| ZKTeco | ZK6500, ZK8500R | — | Listed by ZKTeco for the same SDK; not tried with the connector |
| ZKTeco | ZK4500 (older) | — | **Not** in ZKTeco's list for ZKFinger SDK 5.x: do not buy it for the connector |
| DigitalPersona (HID) | U.are.U 4500/5x00 | 05BA | Recognised only — *"Fingerprint device is not supported. Please install the correct driver or SDK."* |
| SecuGen | Hamster family | 1162 | Recognised only — same message |
| Any other | | | Not recognised: treated as no reader |

The connector never installs or ships a driver or SDK: they are licensed by the reader's maker.
It finds the reader by its USB vendor ID, checks Windows' driver state (Device Manager), then the
maker's library and whether it is 64-bit, before opening the reader.

## ZKTeco: install the ZKFinger SDK (once per computer)

**Where to get it**

- The **CD** or download link that came with the reader (a folder named like *ZKFinger SDK*).
- The **seller** of the reader: ask for *ZKFinger SDK for Windows, version 5*.
- **ZKTeco's website** (zkteco.com, search *ZKFinger SDK for Windows*); it may need a partner login.

**Install it**

1. Copy the SDK folder to the computer; unzip it if it is a `.zip`.
2. Run its **setup** file (the name changes with the version). **Run as administrator** if Windows asks.
3. If it offers **x64** and **x86**, choose **x64**.
4. **Next** to the end, **Finish**; restart Windows if it asks.

**Check it**

- Plug the reader in. In **Device Manager** it is listed (e.g. *Live20R* / *SLK20R*) with **no yellow warning sign**.
- `C:\Windows\System32\libzkfp.dll` exists. The connector is 64-bit and needs the **64-bit** library;
  a 32-bit library (only in `C:\Windows\SysWOW64`) is reported as *for a different kind of Windows (32/64-bit)*.
- If the library is somewhere else, set the user environment variable `ILMFORGE_ZKFP_DLL` to its full path.
- In the connector: **Fingerprint reader → Check drivers and libraries** shows each check.

> Only one program can use the reader at a time. Close ZKTeco's demo program, ZKTime / ZKBio Time,
> and do not use **Daffodils ERP Desktop's own USB reader** with the same reader on the same computer.

## Windows settings (keep the reader working all day)

| Setting | Where | Set to |
|---|---|---|
| Sleep | **Settings → System → Power** | **Never** while plugged in (the screen may turn off) |
| USB power saving | **Device Manager → Universal Serial Bus controllers →** each **USB Root Hub → Properties → Power Management** | Untick **Allow the computer to turn off this device to save power** |
| USB port | — | Plug the reader **directly** into the computer, not into an unpowered hub |
| Start with Windows | Connector set-up step 11 or **Settings** | On, so the connector is running every morning |

## How the connector handles the reader

- Unplugged → *The fingerprint reader was unplugged…*; plugged in again → found and reopened by itself.
- Missing driver → it names the problem (Device Manager code) and what to install.
- Missing or wrong-bitness SDK → it says which library is missing and which version to install.
- Busy (another program has the reader) → it says so and keeps trying; **Reconnect reader** forces a new try.
- Every SDK call runs on the reader's own thread: a hanging driver never freezes the screen (a call that
  never comes back is not interrupted; **Reconnect reader** or restarting the connector starts the reader again).
- One press is one press: the reader must look empty for a quarter of a second before the next press
  counts, so a finger that loses contact for a moment is not scanned twice. An unclear first look as the
  finger lands is not reported if a clear look follows; *press again* is shown when the finger is lifted
  with no clear look, or after about a second of unclear looks.
- The reader is taken as unplugged only after two status checks in a row miss it (about 5 seconds).
- Library answers the connector does not expect are written to **Logs** with their code (the first time
  each, then every 500th), and recognised fingers with their fingerprint number and score, never the
  fingerprint itself. Send these lines to Daffodils ERP support when tuning a reader.

## Simulated reader (testing only)

**Fingerprint reader → Switch on the simulated reader**, or set-up step 5 → **Advanced (for Daffodils ERP
support)** (administrator sign-in and a confirmation; set-up cannot finish while it is on).
It reads no real fingers: *Simulate a press* uses a name as the "finger", and a red banner is on every
screen. It exists to try the program and train staff without hardware. Daffodils ERP's **Machines** page
also shows a red warning for a connector running it. Never use it for real attendance.

## Templates

The reader's library turns a finger into a **template** (numbers describing the ridges); no image is
kept. Templates are specific to the maker's algorithm: ZKTeco templates work only with ZKTeco
readers, so changing to another make means enrolling again.
