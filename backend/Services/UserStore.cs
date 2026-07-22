using System.Collections.Concurrent;
using System.Text.Json;
using FitWolf.Api.Models;

namespace FitWolf.Api.Services;

/// <summary>
/// Account store, keyed by lowercased email.
///
/// Backed by Cloud Firestore (see <see cref="FirestoreClient"/>) so accounts
/// survive server restarts/rebuilds — the old file-based store lived inside the
/// container and was wiped on every Hugging Face rebuild.
///
/// Reads are served from an in-memory cache (fast, no per-request round-trip);
/// the cache is loaded once at startup and every change is written through to
/// Firestore before returning, so nothing is lost. The public API stayed
/// synchronous on purpose — every endpoint keeps calling Get/Set/… unchanged.
/// </summary>
public class UserStore
{
    private readonly FirestoreClient _fs;
    private readonly ILogger<UserStore> _log;
    private readonly ConcurrentDictionary<string, User> _cache = new();
    private readonly object _lock = new();

    public UserStore(FirestoreClient fs, ILogger<UserStore> log)
    {
        _fs = fs;
        _log = log;
    }

    private static string Key(string email) => (email ?? "").Trim().ToLowerInvariant();

    /// <summary>Load all accounts from Firestore into memory. Called once at startup.</summary>
    public async Task InitAsync()
    {
        if (!_fs.Enabled)
        {
            _log.LogWarning("UserStore running WITHOUT Firestore — accounts will not persist across restarts.");
            return;
        }
        try
        {
            var all = await _fs.ListAllAsync();
            foreach (var (id, json) in all)
            {
                try
                {
                    var u = JsonSerializer.Deserialize<User>(json);
                    if (u != null) _cache[id] = u;
                }
                catch (Exception ex) { _log.LogError(ex, "Skipping malformed account doc {Id}", id); }
            }
            _log.LogInformation("Loaded {Count} account(s) from Firestore.", _cache.Count);
        }
        catch (Exception ex)
        {
            // Don't crash the app if Firestore is briefly unreachable at boot;
            // the cache just starts empty and fills as writes come in.
            _log.LogError(ex, "Could not load accounts from Firestore at startup.");
        }
    }

    // ── Reads (from cache) ──

    public User? Get(string email) => _cache.GetValueOrDefault(Key(email));

    public User? GetByToken(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        return _cache.Values.FirstOrDefault(u => u.Token == token);
    }

    // ── Writes (cache + write-through to Firestore) ──

    public void Set(string email, User user)
    {
        var key = Key(email);
        _cache[key] = user;
        Persist(key, user);
    }

    public void Delete(string email)
    {
        var key = Key(email);
        _cache.TryRemove(key, out _);
        if (!_fs.Enabled) return;
        try { _fs.DeleteAsync(key).GetAwaiter().GetResult(); }
        catch (Exception ex) { _log.LogError(ex, "Firestore delete failed for {Key}", key); }
    }

    /// <summary>Write one account to Firestore synchronously so it's durable before we return.</summary>
    private void Persist(string key, User user)
    {
        if (!_fs.Enabled) return;
        try { _fs.UpsertAsync(key, JsonSerializer.Serialize(user), user.Token ?? "").GetAwaiter().GetResult(); }
        catch (Exception ex) { _log.LogError(ex, "Firestore save failed for {Key}", key); }
    }

    public static string Today() => DateTime.Now.ToString("yyyy-MM-dd");
    public static string NowTime() => DateTime.Now.ToString("HH:mm");

    // The app sends its own local date/time (X-Client-Date / X-Client-Time headers)
    // so days & meal times follow the USER's clock, not the server's (cloud = UTC).
    public static DayLog TodayLog(User u, string? date = null)
    {
        if (!u.Days.TryGetValue(date ?? Today(), out var day))
            day = new DayLog();
        return day;
    }

    public void AddMeal(string email, Meal meal, string? date = null)
    {
        lock (_lock)
        {
            if (!_cache.TryGetValue(Key(email), out var u)) return;
            var t = date ?? Today();
            if (!u.Days.TryGetValue(t, out var day)) { day = new DayLog(); u.Days[t] = day; }
            day.Protein = Math.Round(day.Protein + meal.Protein, 1);
            day.Carbs = Math.Round(day.Carbs + meal.Carbs, 1);
            day.Fat = Math.Round(day.Fat + meal.Fat, 1);
            day.Calories = Math.Round(day.Calories + meal.Calories, 1);
            day.Meals.Add(meal);
            Persist(Key(email), u);
        }
    }

    public Meal? RemoveLastMeal(string email, string? date = null)
    {
        lock (_lock)
        {
            if (!_cache.TryGetValue(Key(email), out var u)) return null;
            if (!u.Days.TryGetValue(date ?? Today(), out var day) || day.Meals.Count == 0) return null;
            var meal = day.Meals[^1];
            day.Meals.RemoveAt(day.Meals.Count - 1);
            day.Protein = Math.Max(Math.Round(day.Protein - meal.Protein, 1), 0);
            day.Carbs = Math.Max(Math.Round(day.Carbs - meal.Carbs, 1), 0);
            day.Fat = Math.Max(Math.Round(day.Fat - meal.Fat, 1), 0);
            day.Calories = Math.Max(Math.Round(day.Calories - meal.Calories, 1), 0);
            Persist(Key(email), u);
            return meal;
        }
    }

    /// <summary>Add (or remove, if negative) water for the day. Returns the new total ml.</summary>
    public double AddWater(string email, double ml, string? date = null)
    {
        lock (_lock)
        {
            if (!_cache.TryGetValue(Key(email), out var u)) return 0;
            var t = date ?? Today();
            if (!u.Days.TryGetValue(t, out var day)) { day = new DayLog(); u.Days[t] = day; }
            day.WaterMl = Math.Max(Math.Round(day.WaterMl + ml), 0);
            Persist(Key(email), u);
            return day.WaterMl;
        }
    }

    public void AddExercise(string email, ExerciseEntry ex, string? date = null)
    {
        lock (_lock)
        {
            if (!_cache.TryGetValue(Key(email), out var u)) return;
            var t = date ?? Today();
            if (!u.Days.TryGetValue(t, out var day)) { day = new DayLog(); u.Days[t] = day; }
            day.Exercises.Add(ex);
            day.Burned = Math.Round(day.Burned + ex.Calories, 1);
            Persist(Key(email), u);
        }
    }
}
