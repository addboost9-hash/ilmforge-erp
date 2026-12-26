namespace IlmForge.Connector.App.Services;

/// <summary>
/// The two sounds of the attendance screen, made in memory as WAV (16-bit PCM,
/// mono) so that nothing has to be installed and they sound the same on every
/// computer. Windows' own sounds are often soft, alike, or switched off, so a
/// child at the gate could not tell "done" from "try again": here a bright
/// rising two-note chime means recorded (or already scanned), and a low buzz
/// means not recognised or not done.
/// </summary>
public static class Tones
{
    public const int SampleRate = 22050;

    /// <summary>Recorded / already scanned: E5 then A5, short and bell-like.</summary>
    public static byte[] Chime() => Wave(new[] { (659.25, 0.12), (880.0, 0.20) }, buzz: false, volume: 0.55);

    /// <summary>Not recognised / not done: a low, rough buzz.</summary>
    public static byte[] Buzz() => Wave(new[] { (155.0, 0.38) }, buzz: true, volume: 0.45);

    internal static byte[] Wave((double Hz, double Seconds)[] notes, bool buzz, double volume)
    {
        var samples = new List<short>();
        foreach (var (hz, seconds) in notes)
        {
            var n = (int)(SampleRate * seconds);
            var attack = SampleRate * 0.005;
            var release = SampleRate * 0.015;
            for (var i = 0; i < n; i++)
            {
                var t = (double)i / SampleRate;
                var w = 2 * Math.PI * hz * t;
                // Soft start and end: no click.
                var env = Math.Min(1, i / attack) * Math.Min(1, (n - i) / release);
                double v;
                if (buzz)
                {
                    // Odd harmonics (a rounded square wave): heard even on small speakers.
                    v = (Math.Sin(w) + Math.Sin(3 * w) / 3 + Math.Sin(5 * w) / 5 + Math.Sin(7 * w) / 7) * 0.75;
                }
                else
                {
                    // A bell dies away.
                    env *= Math.Exp(-3.0 * t / seconds);
                    v = Math.Sin(w) + 0.3 * Math.Sin(2 * w);
                }
                samples.Add((short)(Math.Clamp(v * env * volume, -1, 1) * short.MaxValue));
            }
        }

        using var ms = new MemoryStream();
        using (var w = new BinaryWriter(ms, System.Text.Encoding.ASCII, leaveOpen: true))
        {
            var data = samples.Count * 2;
            w.Write("RIFF"u8);
            w.Write(36 + data);
            w.Write("WAVE"u8);
            w.Write("fmt "u8);
            w.Write(16);                // size of this part
            w.Write((short)1);          // PCM
            w.Write((short)1);          // mono
            w.Write(SampleRate);
            w.Write(SampleRate * 2);    // bytes per second
            w.Write((short)2);          // bytes per sample
            w.Write((short)16);         // bits per sample
            w.Write("data"u8);
            w.Write(data);
            foreach (var s in samples) w.Write(s);
        }
        return ms.ToArray();
    }
}
