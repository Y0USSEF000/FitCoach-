using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace FitWolf.Api.Services;

/// <summary>Email verification codes, password hashing, and access tokens.</summary>
public class AuthService
{
    // email (lowercased) -> issued code, its expiry, wrong-attempt count, and when it was issued
    private readonly ConcurrentDictionary<string, (string Code, DateTime Expiry, int Attempts, DateTime IssuedAt)> _codes = new();

    // A code is burned after this many wrong guesses, so a 6-digit code can't be
    // brute-forced (an attacker gets 5 tries, then must trigger a brand-new email).
    private const int MaxAttempts = 5;
    // Don't send a fresh code (or a duplicate email) more than once per this window.
    private static readonly TimeSpan ResendCooldown = TimeSpan.FromSeconds(45);

    public static string Normalize(string email) => (email ?? "").Trim().ToLowerInvariant();

    public static bool IsValidEmail(string email)
    {
        email = (email ?? "").Trim();
        return email.Length >= 5 && email.Contains('@') && email.Contains('.') && !email.Contains(' ');
    }

    // ── 6-digit codes ──
    /// <summary>
    /// Issue (or reuse) a code. Returns the code and whether it's newly issued.
    /// If a valid code was sent within the cooldown, we return that same code with
    /// IsNew=false so the caller can skip re-sending — this blocks email-bombing.
    /// </summary>
    public (string Code, bool IsNew) IssueCode(string email)
    {
        var key = Normalize(email);
        if (_codes.TryGetValue(key, out var e) && DateTime.UtcNow < e.Expiry
            && DateTime.UtcNow - e.IssuedAt < ResendCooldown)
            return (e.Code, false);

        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        _codes[key] = (code, DateTime.UtcNow.AddMinutes(10), 0, DateTime.UtcNow);
        return (code, true);
    }

    public bool VerifyCode(string email, string code)
    {
        var key = Normalize(email);
        if (!_codes.TryGetValue(key, out var e)) return false;
        if (DateTime.UtcNow > e.Expiry) { _codes.TryRemove(key, out _); return false; }

        var given = System.Text.Encoding.UTF8.GetBytes((code ?? "").Trim());
        if (!CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(e.Code), given))
        {
            // Wrong guess — count it, and burn the code once the limit is hit.
            if (e.Attempts + 1 >= MaxAttempts) _codes.TryRemove(key, out _);
            else _codes[key] = (e.Code, e.Expiry, e.Attempts + 1, e.IssuedAt);
            return false;
        }

        _codes.TryRemove(key, out _); // single-use
        return true;
    }

    // ── Password login lockout ──
    // email -> (failed tries, window start). After MaxLoginFailures wrong passwords in
    // LoginWindow the account refuses password logins until the window ends, so a
    // password can't be guessed by brute force (the e-mail code login still works).
    private readonly ConcurrentDictionary<string, (int Failures, DateTime Since)> _loginFailures = new();
    private const int MaxLoginFailures = 10;
    private static readonly TimeSpan LoginWindow = TimeSpan.FromMinutes(15);

    public bool IsLoginLocked(string email)
    {
        var key = Normalize(email);
        if (!_loginFailures.TryGetValue(key, out var f)) return false;
        if (DateTime.UtcNow - f.Since > LoginWindow) { _loginFailures.TryRemove(key, out _); return false; }
        return f.Failures >= MaxLoginFailures;
    }

    public void RecordLoginFailure(string email) =>
        _loginFailures.AddOrUpdate(Normalize(email), _ => (1, DateTime.UtcNow),
            (_, f) => DateTime.UtcNow - f.Since > LoginWindow ? (1, DateTime.UtcNow) : (f.Failures + 1, f.Since));

    public void ClearLoginFailures(string email) => _loginFailures.TryRemove(Normalize(email), out _);

    // ── Passwords (PBKDF2 / SHA256) ──
    public (string Hash, string Salt) HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
        return (Convert.ToBase64String(hash), Convert.ToBase64String(salt));
    }

    public bool VerifyPassword(string password, string hash, string salt)
    {
        if (string.IsNullOrEmpty(hash) || string.IsNullOrEmpty(salt)) return false;
        var computed = Rfc2898DeriveBytes.Pbkdf2(password, Convert.FromBase64String(salt), 100_000, HashAlgorithmName.SHA256, 32);
        return CryptographicOperations.FixedTimeEquals(computed, Convert.FromBase64String(hash));
    }

    // ── Tokens ──
    public string NewToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
}
