using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace FitWolf.Api.Services;

/// <summary>
/// Minimal Cloud Firestore REST client (no NuGet SDK, so the Docker build stays
/// light). Authenticates with a Google service account: we sign a JWT with the
/// service account's private key and exchange it for a short-lived OAuth token.
///
/// We only ever touch one collection ("accounts"), and each account document
/// holds two string fields:
///   • data  — the full <see cref="Models.User"/> serialized to JSON
///   • token — a copy of the user's current auth token (kept for reference)
/// Storing the user as one JSON blob avoids hand-mapping every nested field to
/// Firestore's typed value format.
/// </summary>
public class FirestoreClient
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private readonly ILogger<FirestoreClient> _log;

    private readonly string _projectId;
    private readonly string _clientEmail;
    private readonly string _privateKeyPem;
    private readonly string _tokenUri;
    private readonly string _collection;

    private string? _accessToken;
    private DateTime _accessTokenExpiry = DateTime.MinValue;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);

    /// <summary>True only when a project id + service account were configured.</summary>
    public bool Enabled { get; }

    public FirestoreClient(IConfiguration cfg, ILogger<FirestoreClient> log)
    {
        _log = log;
        _projectId = cfg["Firebase:ProjectId"] ?? "";
        _collection = cfg["Firebase:Collection"] ?? "accounts";
        _tokenUri = "https://oauth2.googleapis.com/token";

        // The service account can be supplied inline (Firebase:ServiceAccount, ideal
        // for a Hugging Face Space secret) or as a path to the downloaded JSON key.
        var saJson = cfg["Firebase:ServiceAccount"];
        var saPath = cfg["Firebase:ServiceAccountPath"];
        if (string.IsNullOrWhiteSpace(saJson) && !string.IsNullOrWhiteSpace(saPath) && File.Exists(saPath))
            saJson = File.ReadAllText(saPath);

        var email = ""; var key = "";
        if (!string.IsNullOrWhiteSpace(saJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(saJson);
                var root = doc.RootElement;
                email = root.TryGetProperty("client_email", out var e) ? e.GetString() ?? "" : "";
                key = root.TryGetProperty("private_key", out var k) ? k.GetString() ?? "" : "";
                if (root.TryGetProperty("token_uri", out var t) && t.GetString() is { Length: > 0 } tu) _tokenUri = tu;
                if (root.TryGetProperty("project_id", out var p) && string.IsNullOrWhiteSpace(_projectId))
                    _projectId = p.GetString() ?? "";
            }
            catch (Exception ex) { _log.LogError(ex, "Firebase: could not parse the service-account JSON."); }
        }

        // An env var may carry the PEM with escaped newlines — normalise them.
        _clientEmail = email;
        _privateKeyPem = key.Replace("\\n", "\n");

        Enabled = !string.IsNullOrWhiteSpace(_projectId)
               && !string.IsNullOrWhiteSpace(_clientEmail)
               && !string.IsNullOrWhiteSpace(_privateKeyPem);

        if (!Enabled)
            _log.LogWarning("Firebase is NOT configured (need Firebase:ProjectId + Firebase:ServiceAccount). "
                          + "Accounts will live in memory only and will NOT survive a restart.");
    }

    private string DocsBase => $"https://firestore.googleapis.com/v1/projects/{_projectId}/databases/(default)/documents";

    // ── OAuth: service-account JWT → access token (cached until ~1 min before expiry) ──
    private async Task<string> GetAccessTokenAsync()
    {
        if (_accessToken != null && DateTime.UtcNow < _accessTokenExpiry) return _accessToken;
        await _tokenLock.WaitAsync();
        try
        {
            if (_accessToken != null && DateTime.UtcNow < _accessTokenExpiry) return _accessToken;

            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var header = B64Url(Encoding.UTF8.GetBytes("{\"alg\":\"RS256\",\"typ\":\"JWT\"}"));
            var claims = B64Url(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new Dictionary<string, object>
            {
                ["iss"] = _clientEmail,
                ["scope"] = "https://www.googleapis.com/auth/datastore",
                ["aud"] = _tokenUri,
                ["iat"] = now,
                ["exp"] = now + 3600,
            })));

            using var rsa = RSA.Create();
            rsa.ImportFromPem(_privateKeyPem);
            var unsigned = $"{header}.{claims}";
            var sig = B64Url(rsa.SignData(Encoding.ASCII.GetBytes(unsigned), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
            var assertion = $"{unsigned}.{sig}";

            using var body = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer",
                ["assertion"] = assertion,
            });
            var resp = await _http.PostAsync(_tokenUri, body);
            var json = await resp.Content.ReadAsStringAsync();
            if (!resp.IsSuccessStatusCode)
                throw new Exception($"token endpoint {(int)resp.StatusCode}: {json}");

            using var parsed = JsonDocument.Parse(json);
            _accessToken = parsed.RootElement.GetProperty("access_token").GetString();
            var ttl = parsed.RootElement.TryGetProperty("expires_in", out var ex) ? ex.GetInt32() : 3600;
            _accessTokenExpiry = DateTime.UtcNow.AddSeconds(ttl - 60);
            return _accessToken!;
        }
        finally { _tokenLock.Release(); }
    }

    private async Task<HttpRequestMessage> Request(HttpMethod method, string url)
    {
        var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await GetAccessTokenAsync());
        return req;
    }

    // ── CRUD ──

    /// <summary>Load every account. Returns docId → the stored User JSON string.</summary>
    public async Task<Dictionary<string, string>> ListAllAsync()
    {
        var result = new Dictionary<string, string>();
        string? pageToken = null;
        do
        {
            var url = $"{DocsBase}/{_collection}?pageSize=300&mask.fieldPaths=data"
                    + (pageToken != null ? $"&pageToken={Uri.EscapeDataString(pageToken)}" : "");
            using var req = await Request(HttpMethod.Get, url);
            using var resp = await _http.SendAsync(req);
            var json = await resp.Content.ReadAsStringAsync();
            if (resp.StatusCode == System.Net.HttpStatusCode.NotFound) break; // empty collection
            if (!resp.IsSuccessStatusCode) throw new Exception($"list {(int)resp.StatusCode}: {json}");

            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("documents", out var docs))
            {
                foreach (var d in docs.EnumerateArray())
                {
                    var name = d.GetProperty("name").GetString() ?? "";
                    var id = name[(name.LastIndexOf('/') + 1)..];
                    if (d.TryGetProperty("fields", out var f)
                        && f.TryGetProperty("data", out var dataField)
                        && dataField.TryGetProperty("stringValue", out var sv))
                        result[id] = sv.GetString() ?? "";
                }
            }
            pageToken = doc.RootElement.TryGetProperty("nextPageToken", out var nt) ? nt.GetString() : null;
        } while (!string.IsNullOrEmpty(pageToken));
        return result;
    }

    /// <summary>Create or overwrite one account document.</summary>
    public async Task UpsertAsync(string docId, string userJson, string token)
    {
        // updateMask ensures a plain overwrite of exactly these two fields.
        var url = $"{DocsBase}/{_collection}/{Uri.EscapeDataString(docId)}"
                + "?updateMask.fieldPaths=data&updateMask.fieldPaths=token";
        using var req = await Request(HttpMethod.Patch, url);
        var payload = new
        {
            fields = new Dictionary<string, object>
            {
                ["data"] = new { stringValue = userJson },
                ["token"] = new { stringValue = token ?? "" },
            }
        };
        req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        using var resp = await _http.SendAsync(req);
        if (!resp.IsSuccessStatusCode)
            throw new Exception($"upsert {(int)resp.StatusCode}: {await resp.Content.ReadAsStringAsync()}");
    }

    public async Task DeleteAsync(string docId)
    {
        var url = $"{DocsBase}/{_collection}/{Uri.EscapeDataString(docId)}";
        using var req = await Request(HttpMethod.Delete, url);
        using var resp = await _http.SendAsync(req);
        if (!resp.IsSuccessStatusCode && resp.StatusCode != System.Net.HttpStatusCode.NotFound)
            throw new Exception($"delete {(int)resp.StatusCode}: {await resp.Content.ReadAsStringAsync()}");
    }

    private static string B64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
