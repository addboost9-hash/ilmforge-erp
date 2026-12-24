using System.Security.Cryptography;
using System.Text;
using IlmForge.Connector.Core.Storage;

namespace IlmForge.Connector.Data;

/// <summary>
/// Windows Data Protection (DPAPI) for this Windows account: what it protects
/// can be read only by the same account on the same computer. Used for the
/// connector's key and for the key that encrypts the fingerprints.
/// </summary>
public sealed class DpapiProtector : ISecretProtector
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("IlmForge.BiometricConnector.v1");

    public byte[] Protect(byte[] plain) => ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);

    public byte[] Unprotect(byte[] cipher)
    {
        try
        {
            return ProtectedData.Unprotect(cipher, Entropy, DataProtectionScope.CurrentUser);
        }
        catch (CryptographicException e)
        {
            throw new CryptographicException("This data was protected by another Windows account or computer and cannot be read here.", e);
        }
    }
}

/// <summary>
/// AES-256-GCM for fingerprints at rest: nonce (12) | tag (16) | ciphertext.
/// The 32-byte key is random, made once, and kept protected by DPAPI.
/// </summary>
public sealed class TemplateCipher
{
    private readonly byte[] _key;

    public TemplateCipher(byte[] key)
    {
        if (key.Length != 32) throw new ArgumentException("The key must be 32 bytes.", nameof(key));
        _key = key;
    }

    public byte[] Encrypt(byte[] plain, int id)
    {
        var nonce = RandomNumberGenerator.GetBytes(12);
        var tag = new byte[16];
        var cipher = new byte[plain.Length];
        using var aes = new AesGcm(_key, 16);
        aes.Encrypt(nonce, plain, cipher, tag, Aad(id));
        var all = new byte[12 + 16 + cipher.Length];
        nonce.CopyTo(all, 0);
        tag.CopyTo(all, 12);
        cipher.CopyTo(all, 28);
        return all;
    }

    public byte[] Decrypt(byte[] all, int id)
    {
        if (all.Length < 28) throw new CryptographicException("A stored fingerprint is damaged.");
        var plain = new byte[all.Length - 28];
        using var aes = new AesGcm(_key, 16);
        aes.Decrypt(all.AsSpan(0, 12), all.AsSpan(28), all.AsSpan(12, 16), plain, Aad(id));
        return plain;
    }

    // The template's id is bound in, so a stored fingerprint cannot be moved to another row.
    private static byte[] Aad(int id) => BitConverter.GetBytes(id);
}
