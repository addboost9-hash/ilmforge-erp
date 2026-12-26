using System.Reflection;
using System.Runtime.InteropServices;

namespace IlmForge.Connector.Devices.ZkTeco;

/// <summary>
/// ZKTeco's fingerprint library, libzkfp.dll (ZKFinger SDK 5.x), which
/// ZKTeco's driver package installs into Windows\System32. The functions and
/// their arguments are those of ZKTeco's own C# wrapper (libzkfpcsharp.dll),
/// exactly as IlmForge Desktop already calls them (backend/src/services/usbReader/ZkReader.cs).
/// Nothing here is guessed: no other function of the library is used.
/// </summary>
internal static class ZkFingerNative
{
    private const string Lib = "libzkfp.dll";

    // Return codes (ZKTeco's libzkfperrdef.h / zkfperrdef.cs).
    public const int Ok = 0;
    public const int AlreadyInitialized = 1;
    public const int ErrInitLib = -1;
    public const int ErrInit = -2;
    public const int ErrNoDevice = -3;
    public const int ErrInvalidParam = -5;
    public const int ErrOpen = -6;
    public const int ErrInvalidHandle = -7;
    public const int ErrCapture = -8;
    public const int ErrExtract = -9;
    public const int ErrBusy = -12;
    public const int ErrAddFinger = -13;
    public const int ErrFail = -17;
    public const int ErrMerge = -22;
    public const int ErrNotOpened = -23;
    public const int ErrNotInit = -24;

    // Parameters (ZKFPM_SetParameters / ZKFPM_GetParameters).
    public const int ParamGreenLight = 102;
    public const int ParamRedLight = 103;
    public const int ParamSerial = 1103;

    /// <summary>The largest template the library makes (as ZKTeco's demo allocates).</summary>
    public const int TemplateBuffer = 2048;

    [DllImport(Lib)] public static extern int ZKFPM_Init();
    [DllImport(Lib)] public static extern int ZKFPM_Terminate();
    [DllImport(Lib)] public static extern int ZKFPM_GetDeviceCount();
    [DllImport(Lib)] public static extern IntPtr ZKFPM_OpenDevice(int index);
    [DllImport(Lib)] public static extern int ZKFPM_CloseDevice(IntPtr handle);
    [DllImport(Lib)] public static extern int ZKFPM_GetCaptureParamsEx(IntPtr handle, ref int width, ref int height, ref int dpi);
    [DllImport(Lib)] public static extern int ZKFPM_SetParameters(IntPtr handle, int code, byte[] value, int size);
    [DllImport(Lib)] public static extern int ZKFPM_GetParameters(IntPtr handle, int code, byte[] value, ref int size);
    [DllImport(Lib)] public static extern int ZKFPM_AcquireFingerprint(IntPtr handle, byte[] image, uint imageSize, byte[] template, ref int templateSize);
    [DllImport(Lib)] public static extern IntPtr ZKFPM_CreateDBCache();
    [DllImport(Lib)] public static extern int ZKFPM_CloseDBCache(IntPtr db);
    [DllImport(Lib)] public static extern int ZKFPM_GenRegTemplate(IntPtr db, byte[] t1, byte[] t2, byte[] t3, byte[] reg, ref int regSize);
    [DllImport(Lib)] public static extern int ZKFPM_AddRegTemplateToDBCache(IntPtr db, uint fid, byte[] template, uint size);
    [DllImport(Lib)] public static extern int ZKFPM_DelRegTemplateFromDBCache(IntPtr db, uint fid);
    [DllImport(Lib)] public static extern int ZKFPM_ClearDBCache(IntPtr db);
    [DllImport(Lib)] public static extern int ZKFPM_Identify(IntPtr db, byte[] template, uint size, ref int fid, ref int score);
    [DllImport(Lib)] public static extern int ZKFPM_MatchFinger(IntPtr db, byte[] t1, uint size1, byte[] t2, uint size2);

    [DllImport("kernel32.dll", EntryPoint = "SetDllDirectoryW", CharSet = CharSet.Unicode, ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetDllDirectory(string path);

    private static readonly object Gate = new();
    private static IntPtr _handle;
    private static string? _loadedFrom;
    private static bool _resolver;

    /// <summary>
    /// Load the library from the file the adapter found (not from wherever
    /// Windows would search first). Returns null, or why it could not be loaded.
    /// </summary>
    public static string? Load(string path)
    {
        lock (Gate)
        {
            // Loaded once per run of the program; Windows keeps it until exit.
            if (_handle != IntPtr.Zero) return null;
            // The library loads more of ZKTeco's files when it starts: from a folder
            // other than Windows' own, Windows must be told to look there too.
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir) && !string.Equals(Path.GetFullPath(dir).TrimEnd('\\'), Environment.SystemDirectory.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                SetDllDirectory(dir);
            if (!NativeLibrary.TryLoad(path, out var h))
                return $"Windows could not load {path}.";
            if (!NativeLibrary.TryGetExport(h, "ZKFPM_Init", out _) || !NativeLibrary.TryGetExport(h, "ZKFPM_AcquireFingerprint", out _))
            {
                NativeLibrary.Free(h);
                return $"{path} is not the ZKFinger library this connector is written for (ZKFinger SDK 5.x).";
            }
            _handle = h;
            _loadedFrom = path;
            if (!_resolver)
            {
                NativeLibrary.SetDllImportResolver(typeof(ZkFingerNative).Assembly, Resolve);
                _resolver = true;
            }
            return null;
        }
    }

    public static bool IsLoaded => _handle != IntPtr.Zero;

    public static string? LoadedFrom => _loadedFrom;

    private static IntPtr Resolve(string name, Assembly assembly, DllImportSearchPath? searchPath)
        => string.Equals(name, Lib, StringComparison.OrdinalIgnoreCase) ? _handle : IntPtr.Zero;
}
