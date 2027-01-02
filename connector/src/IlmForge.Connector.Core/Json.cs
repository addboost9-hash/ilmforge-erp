using System.Text.Json;
using System.Text.Json.Serialization;

namespace IlmForge.Connector.Core;

/// <summary>One JSON style for the ERP API and the stored settings: camelCase, enums as names.</summary>
public static class Json
{
    public static readonly JsonSerializerOptions Options = Create();

    private static JsonSerializerOptions Create()
    {
        var o = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            NumberHandling = JsonNumberHandling.AllowReadingFromString,
        };
        o.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        return o;
    }
}

/// <summary>The program's name and version, for the server and the screens.</summary>
public sealed record AppInfo(string Version, string Product = "Daffodils Biometric Connector");
