// IlmForge Desktop: the USB fingerprint reader plugged into this computer
// (ZKTeco Live20R / SLK20R / ZK9500), driven through ZKTeco's own
// library, libzkfp.dll, which ZKTeco's driver package (ZKFinger SDK) installs.
//
// It runs inside Windows PowerShell (Add-Type), started by the IlmForge server
// (usbReader.service.js). Commands come in on stdin, one per line; events go
// out on stdout as JSON, one per line. The fingerprints themselves are kept
// by IlmForge: this helper only holds them in the reader library's memory to
// find whose finger was pressed.
//
// The calls and their arguments are those of ZKTeco's own C# wrapper
// (libzkfpcsharp.dll, ZKFinger SDK 5.x). Written for the C# 5 compiler that
// Windows PowerShell 5.1 uses: no newer language features.
//
// Commands:  load <fid> <base64> | loaded | add <fid> <base64> | del <fid> |
//            clear | enrol <token> | cancel | red | ping | quit
//            (red: the red light, when a matched press could not be saved)
//            fake-plug 0|1 | fake-press <text>   (tests only, fake mode)
// Events:    ready, error, devices, open, lost, db, added, match, nomatch,
//            enrol, enrolled, enrolFail, pong
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace IlmForge
{
    public interface IZk
    {
        int Init();
        void Terminate();
        int Count();
        IntPtr Open(int index);
        void Close(IntPtr dev);
        void Size(IntPtr dev, out int width, out int height, out int dpi);
        string Serial(IntPtr dev);
        int Acquire(IntPtr dev, byte[] image, byte[] template, ref int size);
        IntPtr DbInit();
        void DbFree(IntPtr db);
        int Merge(IntPtr db, byte[] a, byte[] b, byte[] c, byte[] reg, ref int size);
        int Add(IntPtr db, int fid, byte[] template);
        int Del(IntPtr db, int fid);
        int Clear(IntPtr db);
        int Identify(IntPtr db, byte[] template, out int fid, out int score);
        int Match(IntPtr db, byte[] a, byte[] b);
        void Light(IntPtr dev, int code, bool on);
    }

    static class Native
    {
        const string L = "libzkfp.dll";
        [DllImport(L)] public static extern int ZKFPM_Init();
        [DllImport(L)] public static extern int ZKFPM_Terminate();
        [DllImport(L)] public static extern int ZKFPM_GetDeviceCount();
        [DllImport(L)] public static extern IntPtr ZKFPM_OpenDevice(int index);
        [DllImport(L)] public static extern int ZKFPM_CloseDevice(IntPtr handle);
        [DllImport(L)] public static extern int ZKFPM_GetCaptureParamsEx(IntPtr handle, ref int width, ref int height, ref int dpi);
        [DllImport(L)] public static extern int ZKFPM_SetParameters(IntPtr handle, int code, byte[] value, int size);
        [DllImport(L)] public static extern int ZKFPM_GetParameters(IntPtr handle, int code, byte[] value, ref int size);
        [DllImport(L)] public static extern int ZKFPM_AcquireFingerprint(IntPtr handle, byte[] image, uint imageSize, byte[] template, ref int templateSize);
        [DllImport(L)] public static extern IntPtr ZKFPM_CreateDBCache();
        [DllImport(L)] public static extern int ZKFPM_CloseDBCache(IntPtr db);
        [DllImport(L)] public static extern int ZKFPM_GenRegTemplate(IntPtr db, byte[] t1, byte[] t2, byte[] t3, byte[] reg, ref int regSize);
        [DllImport(L)] public static extern int ZKFPM_AddRegTemplateToDBCache(IntPtr db, uint fid, byte[] template, uint size);
        [DllImport(L)] public static extern int ZKFPM_DelRegTemplateFromDBCache(IntPtr db, uint fid);
        [DllImport(L)] public static extern int ZKFPM_ClearDBCache(IntPtr db);
        [DllImport(L)] public static extern int ZKFPM_Identify(IntPtr db, byte[] template, uint size, ref int fid, ref int score);
        [DllImport(L)] public static extern int ZKFPM_MatchFinger(IntPtr db, byte[] t1, uint size1, byte[] t2, uint size2);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr LoadLibraryW(string path);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool SetDllDirectoryW(string path);
    }

    public class NativeZk : IZk
    {
        public int Init() { return Native.ZKFPM_Init(); }
        public void Terminate() { Native.ZKFPM_Terminate(); }
        public int Count() { return Native.ZKFPM_GetDeviceCount(); }
        public IntPtr Open(int index) { return Native.ZKFPM_OpenDevice(index); }
        public void Close(IntPtr dev) { Native.ZKFPM_CloseDevice(dev); }
        public void Size(IntPtr dev, out int width, out int height, out int dpi)
        {
            int w = 0, h = 0, d = 0;
            Native.ZKFPM_GetCaptureParamsEx(dev, ref w, ref h, ref d);
            width = w; height = h; dpi = d;
        }
        public string Serial(IntPtr dev)
        {
            // 1103: the serial number (as ZKTeco's wrapper reads it on opening).
            byte[] b = new byte[64];
            int n = 64;
            if (Native.ZKFPM_GetParameters(dev, 1103, b, ref n) != 0) return "";
            int len = 0;
            while (len < b.Length && len < n && b[len] != 0) len++;
            return Encoding.ASCII.GetString(b, 0, len).Trim();
        }
        public int Acquire(IntPtr dev, byte[] image, byte[] template, ref int size)
        {
            return Native.ZKFPM_AcquireFingerprint(dev, image, (uint)image.Length, template, ref size);
        }
        public IntPtr DbInit() { return Native.ZKFPM_CreateDBCache(); }
        public void DbFree(IntPtr db) { Native.ZKFPM_CloseDBCache(db); }
        public int Merge(IntPtr db, byte[] a, byte[] b, byte[] c, byte[] reg, ref int size) { return Native.ZKFPM_GenRegTemplate(db, a, b, c, reg, ref size); }
        public int Add(IntPtr db, int fid, byte[] t) { return Native.ZKFPM_AddRegTemplateToDBCache(db, (uint)fid, t, (uint)t.Length); }
        public int Del(IntPtr db, int fid) { return Native.ZKFPM_DelRegTemplateFromDBCache(db, (uint)fid); }
        public int Clear(IntPtr db) { return Native.ZKFPM_ClearDBCache(db); }
        public int Identify(IntPtr db, byte[] t, out int fid, out int score)
        {
            int f = 0, s = 0;
            int r = Native.ZKFPM_Identify(db, t, (uint)t.Length, ref f, ref s);
            fid = f; score = s;
            return r;
        }
        public int Match(IntPtr db, byte[] a, byte[] b) { return Native.ZKFPM_MatchFinger(db, a, (uint)a.Length, b, (uint)b.Length); }
        public void Light(IntPtr dev, int code, bool on)
        {
            byte[] v = new byte[] { (byte)(on ? 1 : 0), 0, 0, 0 };
            Native.ZKFPM_SetParameters(dev, code, v, 4);
        }
    }

    // For tests: a reader that is "plugged in" and "pressed" by commands. A
    // fake fingerprint is text: "ali-index#2" is press 2 of Ali's index finger.
    public class FakeZk : IZk
    {
        public volatile bool Plugged = true;
        public readonly ConcurrentQueue<string> Presses = new ConcurrentQueue<string>();
        readonly Dictionary<int, string> db = new Dictionary<int, string>();
        bool pressed;
        static string Finger(byte[] t)
        {
            string s = Encoding.ASCII.GetString(t);
            int i = s.IndexOf('#');
            return i < 0 ? s : s.Substring(0, i);
        }
        public int Init() { return 0; }
        public void Terminate() { }
        public int Count() { return Plugged ? 1 : 0; }
        public IntPtr Open(int index) { return Plugged ? new IntPtr(1) : IntPtr.Zero; }
        public void Close(IntPtr dev) { }
        public void Size(IntPtr dev, out int width, out int height, out int dpi) { width = 300; height = 400; dpi = 500; }
        public string Serial(IntPtr dev) { return "FAKE20R0001"; }
        public int Acquire(IntPtr dev, byte[] image, byte[] template, ref int size)
        {
            string s;
            if (!Plugged) return -7;
            // A real finger is lifted between two presses: one empty read.
            if (pressed) { pressed = false; return -8; }
            if (!Presses.TryDequeue(out s)) return -8;
            pressed = true;
            byte[] b = Encoding.ASCII.GetBytes(s);
            Array.Copy(b, template, b.Length);
            size = b.Length;
            return 0;
        }
        public IntPtr DbInit() { return new IntPtr(2); }
        public void DbFree(IntPtr db) { }
        public int Merge(IntPtr x, byte[] a, byte[] b, byte[] c, byte[] reg, ref int size)
        {
            string f = Finger(a);
            if (f != Finger(b) || f != Finger(c)) return -22;
            byte[] r = Encoding.ASCII.GetBytes(f + "#saved");
            Array.Copy(r, reg, r.Length);
            size = r.Length;
            return 0;
        }
        public int Add(IntPtr x, int fid, byte[] t)
        {
            string f = Finger(t);
            if (f.Length == 0 || f.StartsWith("bad")) return -13;
            db[fid] = f;
            return 0;
        }
        public int Del(IntPtr x, int fid) { db.Remove(fid); return 0; }
        public int Clear(IntPtr x) { db.Clear(); return 0; }
        public int Identify(IntPtr x, byte[] t, out int fid, out int score)
        {
            string f = Finger(t);
            foreach (KeyValuePair<int, string> kv in db)
            {
                if (kv.Value == f) { fid = kv.Key; score = 90; return 0; }
            }
            fid = 0; score = 0;
            return -17;
        }
        public int Match(IntPtr x, byte[] a, byte[] b) { return Finger(a) == Finger(b) ? 90 : 0; }
        public void Light(IntPtr dev, int code, bool on) { }
    }

    public static class Reader
    {
        const int TMP = 2048;
        const int GREEN = 102, RED = 103;
        static readonly object Gate = new object();
        static IZk zk;
        static FakeZk fake;
        static IntPtr dev = IntPtr.Zero;
        static IntPtr db = IntPtr.Zero;
        static byte[] image = new byte[0];
        static readonly Dictionary<int, bool> fids = new Dictionary<int, bool>();
        static readonly List<int> failed = new List<int>();
        static string enrolToken;
        static readonly List<byte[]> presses = new List<byte[]>();
        static bool waitLift;
        static int failedReads;
        static int lastCount = -1;
        static int emptyChecks;
        static bool openFailSaid;
        static int lightCode;
        static DateTime lightOff = DateTime.MaxValue;

        static void Emit(string json)
        {
            lock (Gate)
            {
                Console.Out.Write(json);
                Console.Out.Write("\n");
                Console.Out.Flush();
            }
        }

        static string Q(string s)
        {
            if (s == null) return "null";
            StringBuilder sb = new StringBuilder("\"");
            foreach (char c in s)
            {
                if (c == '"' || c == '\\') sb.Append('\\').Append(c);
                else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            return sb.Append('"').ToString();
        }

        static void Error(string where, int code, string msg)
        {
            Emit("{\"ev\":\"error\",\"where\":" + Q(where) + ",\"code\":" + code + ",\"msg\":" + Q(msg) + "}");
        }

        public static int Run(string dllPath, bool fakeMode)
        {
            ConcurrentQueue<string> cmds = new ConcurrentQueue<string>();
            Thread input = new Thread(delegate ()
            {
                try
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null) cmds.Enqueue(line);
                }
                catch (Exception) { }
                cmds.Enqueue("quit");
            });
            input.IsBackground = true;
            input.Start();

            if (fakeMode)
            {
                fake = new FakeZk();
                zk = fake;
            }
            else
            {
                if (!string.IsNullOrEmpty(dllPath))
                {
                    try { Native.SetDllDirectoryW(System.IO.Path.GetDirectoryName(dllPath)); } catch (Exception) { }
                    if (Native.LoadLibraryW(dllPath) == IntPtr.Zero)
                    {
                        int why = Marshal.GetLastWin32Error();
                        Error(why == 193 ? "bits" : "dll", why, "Windows could not load " + dllPath);
                        return 3;
                    }
                }
                zk = new NativeZk();
            }

            if (!Start()) return 4;
            Emit("{\"ev\":\"ready\",\"bits\":" + (IntPtr.Size * 8) + ",\"fake\":" + (fakeMode ? "true" : "false") + "}");

            byte[] tmp = new byte[TMP];
            DateTime nextCheck = DateTime.MinValue;
            while (true)
            {
                string c;
                while (cmds.TryDequeue(out c))
                {
                    bool go;
                    try { go = Command(c); }
                    catch (Exception e) { Error("command", 0, e.Message); go = true; }
                    if (!go) { Stop(); return 0; }
                }
                DateTime now = DateTime.UtcNow;
                if (lightCode != 0 && now >= lightOff)
                {
                    try { if (dev != IntPtr.Zero) zk.Light(dev, lightCode, false); } catch (Exception) { }
                    lightCode = 0;
                    lightOff = DateTime.MaxValue;
                }
                if (now >= nextCheck)
                {
                    try { CheckDevice(); } catch (Exception e) { Error("device", 0, e.Message); }
                    nextCheck = DateTime.UtcNow.AddMilliseconds(dev == IntPtr.Zero ? 1500 : 2500);
                }
                if (dev == IntPtr.Zero) { Thread.Sleep(100); continue; }

                int size = TMP;
                int ret;
                try { ret = zk.Acquire(dev, image, tmp, ref size); }
                catch (Exception e) { Error("capture", 0, e.Message); ret = -999; }
                // -8: no finger on the reader. Anything else for two seconds on
                // end: the reader is gone (some library versions still count it).
                if (ret != 0 && ret != -8)
                {
                    if (++failedReads >= 50) { failedReads = 0; Gone(); continue; }
                }
                else failedReads = 0;
                if (ret == 0 && size > 0 && size <= TMP)
                {
                    // One finger on the reader is one press, however long it stays.
                    if (!waitLift)
                    {
                        byte[] t = new byte[size];
                        Array.Copy(tmp, t, size);
                        try { Pressed(t); } catch (Exception e) { Error("press", 0, e.Message); }
                    }
                    waitLift = true;
                }
                else
                {
                    waitLift = false;
                }
                Thread.Sleep(40);
            }
        }

        // The library and its memory of fingerprints (again after the reader
        // was gone: some library versions only see a reader plugged in later
        // once started again).
        static bool Start()
        {
            int r;
            try { r = zk.Init(); }
            catch (DllNotFoundException e) { Error("dll", 0, e.Message); return false; }
            catch (BadImageFormatException e) { Error("bits", 0, e.Message); return false; }
            catch (EntryPointNotFoundException e) { Error("entry", 0, e.Message); return false; }
            if (r != 0 && r != 1) { Error("init", r, "The fingerprint library did not start."); return false; }
            db = zk.DbInit();
            if (db == IntPtr.Zero) { Error("db", 0, "The fingerprint library gave no memory for fingerprints."); return false; }
            fids.Clear();
            return true;
        }

        static void Stop()
        {
            try { if (dev != IntPtr.Zero) zk.Close(dev); } catch (Exception) { }
            dev = IntPtr.Zero;
            try { if (db != IntPtr.Zero) zk.DbFree(db); } catch (Exception) { }
            db = IntPtr.Zero;
            try { zk.Terminate(); } catch (Exception) { }
        }

        static void CheckDevice()
        {
            int n;
            try { n = zk.Count(); } catch (Exception) { n = 0; }
            if (dev != IntPtr.Zero)
            {
                if (n > 0) return;
                Gone();
                return;
            }
            if (n != lastCount) { lastCount = n; Emit("{\"ev\":\"devices\",\"count\":" + n + "}"); }
            if (db == IntPtr.Zero) { Stop(); Start(); return; }
            if (n <= 0)
            {
                // Start the library again now and then, so that a reader
                // plugged in now is seen: every 6 s for a minute, then every 30 s.
                emptyChecks++;
                if (emptyChecks % (emptyChecks <= 40 ? 4 : 20) == 0) { Stop(); Start(); }
                return;
            }
            IntPtr d = zk.Open(0);
            if (d == IntPtr.Zero)
            {
                if (!openFailSaid) Error("open", 0, "The reader is there but could not be opened (another program may be using it).");
                openFailSaid = true;
                return;
            }
            openFailSaid = false;
            int w, h, dpi;
            zk.Size(d, out w, out h, out dpi);
            long px = (long)w * h;
            image = new byte[px > 0 && px <= 4000000 ? (int)px : 1024 * 1024];
            dev = d;
            waitLift = false;
            emptyChecks = 0;
            string sn = "";
            try { sn = zk.Serial(d); } catch (Exception) { }
            Emit("{\"ev\":\"open\",\"serial\":" + Q(sn) + ",\"width\":" + w + ",\"height\":" + h + ",\"dpi\":" + dpi + "}");
        }

        // The reader was unplugged: closed, and the library started again so
        // that it is found when it is plugged back in.
        static void Gone()
        {
            try { zk.Close(dev); } catch (Exception) { }
            dev = IntPtr.Zero;
            if (enrolToken != null) { Emit("{\"ev\":\"enrolFail\",\"token\":" + Q(enrolToken) + ",\"why\":\"lost\"}"); EndEnrol(); }
            lastCount = 0;
            emptyChecks = 0;
            lightCode = 0;
            Emit("{\"ev\":\"lost\"}");
            Stop();
            Start();
        }

        static void Flash(int code)
        {
            try
            {
                if (lightCode != 0 && lightCode != code) zk.Light(dev, lightCode, false);
                zk.Light(dev, code, true);
                lightCode = code;
                lightOff = DateTime.UtcNow.AddMilliseconds(700);
            }
            catch (Exception) { }
        }

        static void Pressed(byte[] t)
        {
            if (enrolToken != null) { EnrolPress(t); return; }
            if (fids.Count == 0 || db == IntPtr.Zero) { Flash(RED); Emit("{\"ev\":\"nomatch\",\"why\":\"empty\"}"); return; }
            int fid, score;
            int r = zk.Identify(db, t, out fid, out score);
            if (r == 0 && fid > 0)
            {
                Flash(GREEN);
                Emit("{\"ev\":\"match\",\"fid\":" + fid + ",\"score\":" + score + "}");
            }
            else
            {
                Flash(RED);
                Emit("{\"ev\":\"nomatch\",\"code\":" + r + "}");
            }
        }

        // Enrolment, as ZKTeco's own demo does it: the same finger three
        // times, a finger already kept is refused, then the three are merged.
        static void EnrolPress(byte[] t)
        {
            string tok = Q(enrolToken);
            if (presses.Count == 0 && fids.Count > 0 && db != IntPtr.Zero)
            {
                int fid, score;
                if (zk.Identify(db, t, out fid, out score) == 0 && fid > 0)
                {
                    Flash(RED);
                    Emit("{\"ev\":\"enrolFail\",\"token\":" + tok + ",\"why\":\"known\",\"fid\":" + fid + "}");
                    EndEnrol();
                    return;
                }
            }
            if (presses.Count > 0 && db != IntPtr.Zero && zk.Match(db, presses[0], t) <= 0)
            {
                Flash(RED);
                Emit("{\"ev\":\"enrol\",\"token\":" + tok + ",\"step\":" + presses.Count + ",\"of\":3,\"again\":\"different\"}");
                return;
            }
            presses.Add(t);
            Flash(GREEN);
            if (presses.Count < 3)
            {
                Emit("{\"ev\":\"enrol\",\"token\":" + tok + ",\"step\":" + presses.Count + ",\"of\":3}");
                return;
            }
            if (db == IntPtr.Zero) { Emit("{\"ev\":\"enrolFail\",\"token\":" + tok + ",\"why\":\"merge\",\"code\":-24}"); EndEnrol(); return; }
            byte[] reg = new byte[TMP];
            int size = TMP;
            int r = zk.Merge(db, presses[0], presses[1], presses[2], reg, ref size);
            if (r != 0 || size <= 0 || size > TMP)
            {
                Emit("{\"ev\":\"enrolFail\",\"token\":" + tok + ",\"why\":\"merge\",\"code\":" + r + "}");
                EndEnrol();
                return;
            }
            byte[] done = new byte[size];
            Array.Copy(reg, done, size);
            Emit("{\"ev\":\"enrolled\",\"token\":" + tok + ",\"size\":" + size + ",\"tmpl\":" + Q(Convert.ToBase64String(done)) + "}");
            EndEnrol();
        }

        static void EndEnrol()
        {
            enrolToken = null;
            presses.Clear();
        }

        static int Num(string[] p, int i)
        {
            int v;
            if (p.Length <= i || !int.TryParse(p[i], out v)) throw new ArgumentException("A number is missing.");
            return v;
        }

        static bool Command(string line)
        {
            string[] p = line.Trim().Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (p.Length == 0) return true;
            switch (p[0])
            {
                case "quit":
                    return false;
                case "ping":
                    Emit("{\"ev\":\"pong\"}");
                    break;
                case "red":
                    if (dev != IntPtr.Zero) Flash(RED);
                    break;
                case "load":
                case "add":
                    {
                        int fid = Num(p, 1);
                        int r;
                        try { r = db == IntPtr.Zero ? -24 : p.Length > 2 ? zk.Add(db, fid, Convert.FromBase64String(p[2])) : -5; }
                        catch (FormatException) { r = -5; }
                        if (r == 0) fids[fid] = true; else failed.Add(fid);
                        if (p[0] == "add") Emit("{\"ev\":\"added\",\"fid\":" + fid + ",\"ok\":" + (r == 0 ? "true" : "false") + ",\"code\":" + r + "}");
                        break;
                    }
                case "loaded":
                    {
                        StringBuilder sb = new StringBuilder();
                        for (int i = 0; i < failed.Count && i < 200; i++) { if (i > 0) sb.Append(','); sb.Append(failed[i]); }
                        Emit("{\"ev\":\"db\",\"count\":" + fids.Count + ",\"failed\":[" + sb + "]}");
                        failed.Clear();
                        break;
                    }
                case "del":
                    {
                        int fid = Num(p, 1);
                        if (db != IntPtr.Zero) zk.Del(db, fid);
                        fids.Remove(fid);
                        break;
                    }
                case "clear":
                    if (db != IntPtr.Zero) zk.Clear(db);
                    fids.Clear();
                    failed.Clear();
                    break;
                case "enrol":
                    if (p.Length < 2) break;
                    if (dev == IntPtr.Zero) { Emit("{\"ev\":\"enrolFail\",\"token\":" + Q(p[1]) + ",\"why\":\"noreader\"}"); break; }
                    enrolToken = p[1];
                    presses.Clear();
                    Emit("{\"ev\":\"enrol\",\"token\":" + Q(enrolToken) + ",\"step\":0,\"of\":3}");
                    break;
                case "cancel":
                    if (enrolToken != null)
                    {
                        Emit("{\"ev\":\"enrolFail\",\"token\":" + Q(enrolToken) + ",\"why\":\"cancelled\"}");
                        EndEnrol();
                    }
                    break;
                case "fake-plug":
                    if (fake != null) fake.Plugged = p.Length > 1 && p[1] == "1";
                    break;
                case "fake-press":
                    if (fake != null && p.Length > 1) fake.Presses.Enqueue(p[1]);
                    break;
            }
            return true;
        }
    }
}
