using System.Threading.RateLimiting;
using FitWolf.Api.Models;
using FitWolf.Api.Services;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<FirestoreClient>();
builder.Services.AddSingleton<UserStore>();
builder.Services.AddSingleton<AuthService>();
builder.Services.AddScoped<EmailService>();
builder.Services.AddHttpClient<GeminiService>(c => c.Timeout = TimeSpan.FromSeconds(60));
builder.Services.AddHttpClient<FoodService>(c => c.Timeout = TimeSpan.FromSeconds(20));
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

// The host (Hugging Face / Render) sits behind a proxy: read the caller's real IP
// from the last X-Forwarded-For hop so rate limits apply per visitor, not per proxy.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.ForwardLimit = 1;
    o.KnownNetworks.Clear();
    o.KnownProxies.Clear();
});

// Rate limits: stop password/code guessing and e-mail spamming on the auth routes,
// and stop one account from running up the Gemini bill on the AI routes.
string ClientIp(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) =>
        await ctx.HttpContext.Response.WriteAsJsonAsync(new { error = "too_many_requests" }, ct);
    o.AddPolicy("auth", c => RateLimitPartition.GetFixedWindowLimiter(ClientIp(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(5), QueueLimit = 0 }));
    o.AddPolicy("ai", c => RateLimitPartition.GetFixedWindowLimiter(
        c.Request.Headers["X-Auth-Token"].FirstOrDefault() ?? ClientIp(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(10), QueueLimit = 0 }));
});

var app = builder.Build();
app.UseForwardedHeaders();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    await next();
});
app.UseCors();
app.UseRateLimiter();

// Load all accounts from Firestore into memory before serving traffic.
await app.Services.GetRequiredService<UserStore>().InitAsync();

// Resolve the signed-in account from the X-Auth-Token header.
User? Auth(HttpRequest r, UserStore store) => store.GetByToken(r.Headers["X-Auth-Token"].FirstOrDefault());

// The app sends its local date/time so logs follow the USER's clock, not the
// server's (the cloud server runs on UTC — wrong day boundary & meal times).
string ClientDate(HttpRequest r)
{
    var d = r.Headers["X-Client-Date"].FirstOrDefault();
    return d != null && System.Text.RegularExpressions.Regex.IsMatch(d, @"^\d{4}-\d{2}-\d{2}$") ? d : UserStore.Today();
}
string ClientTime(HttpRequest r)
{
    var t = r.Headers["X-Client-Time"].FirstOrDefault();
    return t != null && System.Text.RegularExpressions.Regex.IsMatch(t, @"^\d{2}:\d{2}$") ? t : UserStore.NowTime();
}

// Turn a nutrition result into a logged meal and return the standard response
// (same shape as /api/analyze) so the app can reuse one handler everywhere.
object LogFood(UserStore store, User u, FitWolf.Api.Models.FoodAnalysisResult r, HttpRequest http)
{
    var date = ClientDate(http);
    var meal = new Meal
    {
        Food = r.FoodName, Protein = r.Protein, Carbs = r.Carbs, Fat = r.Fat,
        Calories = r.Calories, EstimatedGrams = r.EstimatedGrams, Time = ClientTime(http),
    };
    store.AddMeal(u.Email, meal, date);
    var after = UserStore.TodayLog(store.Get(u.Email)!, date);
    return new { result = r, meal, remaining = new {
        calories = u.Targets!.Calories - after.Calories,
        protein = u.Targets.Protein - after.Protein,
        carbs = u.Targets.Carbs - after.Carbs,
        fat = u.Targets.Fat - after.Fat,
    }};
}

// ═══════════════════ AUTH ═══════════════════

// 1) Enter email → send a 6-digit code. Tells the app whether the account exists.
app.MapPost("/api/auth/start", async (AuthStartRequest req, UserStore store, AuthService auth, EmailService email, IWebHostEnvironment env, IConfiguration cfg) =>
{
    if (!AuthService.IsValidEmail(req.Email)) return Results.BadRequest(new { error = "invalid_email" });
    var existing = store.Get(req.Email);
    bool exists = existing != null && !string.IsNullOrEmpty(existing.PasswordHash);
    var (code, isNew) = auth.IssueCode(req.Email);
    // Only e-mail a freshly issued code. Repeated calls within the cooldown reuse
    // the same code and must NOT re-send — this blocks email-bombing an address.
    bool sent = !isNew || await email.SendCodeAsync(req.Email, code);

    // SECURITY: the code is only ever returned to the client in local development,
    // or if "ShowCodeInApp" is explicitly turned on for testing. It defaults to
    // FALSE so a production misconfiguration can never leak login codes to callers.
    bool showInApp = cfg.GetValue<bool?>("ShowCodeInApp") ?? false;
    if (showInApp || env.IsDevelopment())
        return Results.Ok(new { exists, devCode = code });
    if (sent) return Results.Ok(new { exists, devCode = (string?)null });
    return Results.Json(new { error = "email_send_failed" }, statusCode: 503);
}).RequireRateLimiting("auth");

// 2) Verify the code. If the account is registered → log in (return token).
//    If not → mark the email verified so the app can continue to sign-up.
app.MapPost("/api/auth/verify", (AuthVerifyRequest req, UserStore store, AuthService auth) =>
{
    if (!auth.VerifyCode(req.Email, req.Code)) return Results.BadRequest(new { error = "invalid_code" });

    var existing = store.Get(req.Email);
    bool registered = existing != null && !string.IsNullOrEmpty(existing.PasswordHash);

    if (registered)
    {
        existing!.Verified = true;
        existing.Token = auth.NewToken();
        store.Set(existing.Email, existing);
        return Results.Ok(new { registered = true, token = existing.Token, profileComplete = existing.ProfileComplete });
    }

    var u = existing ?? new User();
    u.Email = AuthService.Normalize(req.Email);
    u.Verified = true;
    store.Set(u.Email, u);
    return Results.Ok(new { registered = false, verified = true });
}).RequireRateLimiting("auth");

// 3) New user finishes sign-up (name + password) → returns token.
app.MapPost("/api/auth/register", (RegisterRequest req, UserStore store, AuthService auth, IConfiguration cfg) =>
{
    var u = store.Get(req.Email);
    if (u == null || !u.Verified) return Results.BadRequest(new { error = "email_not_verified" });
    if (!string.IsNullOrEmpty(u.PasswordHash)) return Results.Conflict(new { error = "already_registered" });
    var password = req.Password ?? "";
    if (password.Length < 6) return Results.BadRequest(new { error = "weak_password" });

    var (hash, salt) = auth.HashPassword(password);
    u.Name = (req.Name ?? "").Trim();
    u.PasswordHash = hash;
    u.PasswordSalt = salt;
    // While Founders mode is open, early adopters get FitWolf free forever.
    // Flip "FoundersOpen": false in config once you start charging new users.
    if (cfg.GetValue<bool?>("FoundersOpen") ?? true) u.IsFounder = true;
    u.Token = auth.NewToken();
    store.Set(u.Email, u);
    return Results.Ok(new { token = u.Token, profileComplete = u.ProfileComplete, isFounder = u.IsFounder });
}).RequireRateLimiting("auth");

// Optional: direct password login.
app.MapPost("/api/auth/login", (LoginRequest req, UserStore store, AuthService auth) =>
{
    if (auth.IsLoginLocked(req.Email ?? ""))
        return Results.Json(new { error = "too_many_requests" }, statusCode: 429);
    var u = store.Get(req.Email);
    if (u == null || !auth.VerifyPassword(req.Password ?? "", u.PasswordHash, u.PasswordSalt))
    {
        auth.RecordLoginFailure(req.Email ?? "");
        return Results.Json(new { error = "bad_credentials" }, statusCode: 401);
    }
    auth.ClearLoginFailures(u.Email);
    u.Token = auth.NewToken();
    store.Set(u.Email, u);
    return Results.Ok(new { token = u.Token, profileComplete = u.ProfileComplete });
}).RequireRateLimiting("auth");

// ═══════════════════ PROFILE / DATA ═══════════════════

// Onboarding: compute targets + save profile onto the signed-in account.
app.MapPost("/api/onboard", (OnboardRequest req, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);

    u.Lang = req.Lang; u.Height = req.Height; u.Weight = req.Weight; u.Age = req.Age;
    u.Gender = req.Gender; u.Activity = req.Activity; u.Goal = req.Goal;
    u.Targets = NutritionService.CalculateTargets(req.Height, req.Weight, req.Age, req.Gender, req.Activity, req.Goal);
    u.ProfileComplete = true;
    store.Set(u.Email, u);

    var (bmi, cat) = NutritionService.CalculateBmi(req.Weight, req.Height);
    return Results.Ok(new { targets = u.Targets, bmi, bmiCategory = cat, user = u.WithoutSecrets() });
});

// Edit profile: update any subset of fields, recalc targets, save to the DB.
app.MapPut("/api/profile", (UpdateProfileRequest req, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);

    if (req.Name is not null) u.Name = req.Name.Trim();
    if (req.Height is > 0) u.Height = req.Height.Value;
    if (req.Weight is > 0) u.Weight = req.Weight.Value;
    if (req.Age is > 0) u.Age = req.Age.Value;
    if (!string.IsNullOrWhiteSpace(req.Gender)) u.Gender = req.Gender;
    if (!string.IsNullOrWhiteSpace(req.Activity)) u.Activity = req.Activity;
    if (!string.IsNullOrWhiteSpace(req.Goal)) u.Goal = req.Goal;

    // Recompute macro targets whenever the body/goal inputs are present.
    if (u.Height > 0 && u.Weight > 0 && u.Age > 0 &&
        !string.IsNullOrWhiteSpace(u.Gender) && !string.IsNullOrWhiteSpace(u.Activity) && !string.IsNullOrWhiteSpace(u.Goal))
    {
        u.Targets = NutritionService.CalculateTargets(u.Height, u.Weight, u.Age, u.Gender, u.Activity, u.Goal);
        // Keep the weight-history chart in sync with a manual weight edit.
        u.WeightLog[ClientDate(http)] = u.Weight;
    }
    store.Set(u.Email, u);

    var (bmi, cat) = NutritionService.CalculateBmi(u.Weight, u.Height);
    return Results.Ok(new { user = u.WithoutSecrets(), targets = u.Targets, bmi, bmiCategory = cat });
});

// Save the profile photo (small base64 data URI) to the account in the DB.
app.MapPut("/api/avatar", (AvatarBody body, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    var img = body.Avatar ?? "";
    // Guard against oversized payloads bloating the store (~3 MB of base64).
    if (img.Length > 3_000_000 || (img.Length > 0 && !img.StartsWith("data:image/")))
        return Results.BadRequest(new { error = "invalid_avatar" });
    u.Avatar = img;
    store.Set(u.Email, u);
    return Results.Ok(new { avatar = u.Avatar });
});

app.MapGet("/api/me", (HttpRequest http, UserStore store, IConfiguration cfg) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    // While Founders mode is open, every active early user is a Founder (free forever).
    if ((cfg.GetValue<bool?>("FoundersOpen") ?? true) && !u.IsFounder) { u.IsFounder = true; store.Set(u.Email, u); }
    if (!u.ProfileComplete) return Results.Ok(new { user = u.WithoutSecrets(), profileComplete = false });
    var (bmi, cat) = NutritionService.CalculateBmi(u.Weight, u.Height);
    return Results.Ok(new { user = u.WithoutSecrets(), profileComplete = true, today = UserStore.TodayLog(u, ClientDate(http)), bmi, bmiCategory = cat });
});

app.MapGet("/api/status", (HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    return Results.Ok(new { targets = u.Targets, today = UserStore.TodayLog(u, ClientDate(http)) });
});

app.MapGet("/api/program", async (HttpRequest http, UserStore store, GeminiService gemini) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (u.Targets is null) return Results.BadRequest(new { error = "no_profile" });
    var plan = await gemini.GenerateMealPlanAsync(u, u.Lang);
    var coach = await gemini.CoachMessageAsync(u, u.Lang);
    return Results.Ok(new { plan, coach });
}).RequireRateLimiting("ai");

app.MapPost("/api/analyze", async (HttpRequest http, UserStore store, GeminiService gemini) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (u.Targets is null) return Results.BadRequest(new { error = "no_profile" });

    var form = await http.ReadFormAsync();
    var file = form.Files.GetFile("photo");
    if (file is null) return Results.BadRequest(new { error = "no_photo" });
    if (file.Length > 10 * 1024 * 1024) return Results.BadRequest(new { error = "photo_too_large" });

    using var ms = new MemoryStream();
    await file.CopyToAsync(ms);

    var eaten = UserStore.TodayLog(u, ClientDate(http));
    var r = await gemini.AnalyzeFoodAsync(ms.ToArray(), u.Targets, eaten, u.Lang);
    return Results.Ok(LogFood(store, u, r, http));
}).RequireRateLimiting("ai");

// Search a food by typed name → a LIST of options to choose from (does NOT log).
app.MapPost("/api/food/search", async (FoodSearchRequest req, HttpRequest http, UserStore store, GeminiService gemini) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (u.Targets is null) return Results.BadRequest(new { error = "no_profile" });
    if (string.IsNullOrWhiteSpace(req.Query)) return Results.BadRequest(new { error = "empty_query" });
    var options = await gemini.SearchFoodOptionsAsync(req.Query.Trim(), u.Lang);
    return Results.Ok(new { options });
}).RequireRateLimiting("ai");

// Log a chosen food (from search options) as a meal.
app.MapPost("/api/food/log", (FitWolf.Api.Models.FoodAnalysisResult item, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (u.Targets is null) return Results.BadRequest(new { error = "no_profile" });
    return Results.Ok(LogFood(store, u, item, http));
});

// Scan a barcode → Open Food Facts product nutrition, logged as a meal.
app.MapGet("/api/food/barcode/{code}", async (string code, double? grams, HttpRequest http, UserStore store, FoodService food) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (u.Targets is null) return Results.BadRequest(new { error = "no_profile" });
    var r = await food.LookupBarcodeAsync(code, grams ?? 0);
    if (r is null) return Results.NotFound(new { error = "product_not_found" });
    return Results.Ok(LogFood(store, u, r, http));
});

app.MapPost("/api/undo", (HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    var meal = store.RemoveLastMeal(u.Email, ClientDate(http));
    return Results.Ok(new { removed = meal });
});

// ═══════════════════ WATER / EXERCISE / WEIGHT / HISTORY ═══════════════════

// Add water (ml). Negative ml removes (tap a filled glass to un-drink it).
app.MapPost("/api/water", (WaterBody body, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    var total = store.AddWater(u.Email, body.Ml, ClientDate(http));
    return Results.Ok(new { waterMl = total });
});

// Log a workout in plain words → AI estimates calories burned → added to today.
app.MapPost("/api/exercise", async (ExerciseBody body, HttpRequest http, UserStore store, GeminiService gemini) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (string.IsNullOrWhiteSpace(body.Text)) return Results.BadRequest(new { error = "empty_text" });

    var est = await gemini.EstimateExerciseAsync(body.Text.Trim(), u, u.Lang);
    var entry = new ExerciseEntry
    {
        Activity = est.Activity, Minutes = est.Minutes,
        Calories = est.CaloriesBurned, Time = ClientTime(http),
    };
    store.AddExercise(u.Email, entry, ClientDate(http));
    var today = UserStore.TodayLog(store.Get(u.Email)!, ClientDate(http));
    return Results.Ok(new { result = est, exercise = entry, today });
}).RequireRateLimiting("ai");

// Log today's weight → saved to history + profile & targets recalculated.
app.MapPost("/api/weight", (WeightBody body, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    if (body.Kg is < 25 or > 400) return Results.BadRequest(new { error = "invalid_weight" });

    u.Weight = body.Kg;
    u.WeightLog[ClientDate(http)] = body.Kg;
    if (u.ProfileComplete)
        u.Targets = NutritionService.CalculateTargets(u.Height, u.Weight, u.Age, u.Gender, u.Activity, u.Goal);
    store.Set(u.Email, u);
    var (bmi, cat) = NutritionService.CalculateBmi(u.Weight, u.Height);
    return Results.Ok(new { weight = u.Weight, targets = u.Targets, weightLog = u.WeightLog, bmi, bmiCategory = cat });
});

// Last N days summary — powers the Progress screen.
app.MapGet("/api/history", (HttpRequest http, UserStore store, int? days) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    int n = Math.Clamp(days ?? 7, 1, 90);
    var end = DateTime.TryParse(ClientDate(http), out var parsed) ? parsed : DateTime.Now;

    var list = new List<object>();
    for (int i = n - 1; i >= 0; i--)
    {
        var key = end.AddDays(-i).ToString("yyyy-MM-dd");
        u.Days.TryGetValue(key, out var day);
        list.Add(new
        {
            date = key,
            calories = day?.Calories ?? 0,
            protein = day?.Protein ?? 0,
            carbs = day?.Carbs ?? 0,
            fat = day?.Fat ?? 0,
            waterMl = day?.WaterMl ?? 0,
            burned = day?.Burned ?? 0,
            meals = day?.Meals.Count ?? 0,
        });
    }
    return Results.Ok(new { days = list, weightLog = u.WeightLog, targets = u.Targets, weight = u.Weight });
});

app.MapGet("/api/notifications", (HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    return u is null ? Results.Json(new { error = "unauthorized" }, statusCode: 401) : Results.Ok(u.Notifications);
});

app.MapPut("/api/notifications", (NotificationPrefs prefs, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    u.Notifications = prefs;
    store.Set(u.Email, u);
    return Results.Ok(prefs);
});

app.MapPut("/api/language", (LangBody body, HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is null) return Results.Json(new { error = "unauthorized" }, statusCode: 401);
    u.Lang = body.Lang;
    store.Set(u.Email, u);
    return Results.Ok(new { lang = u.Lang });
});

// Reset: wipe the whole account.
app.MapDelete("/api/me", (HttpRequest http, UserStore store) =>
{
    var u = Auth(http, store);
    if (u is not null) store.Delete(u.Email);
    return Results.Ok(new { reset = true });
});

app.MapGet("/", () => "MacroWolf API running.");
app.Run();

record UpdateProfileRequest(
    string? Name, double? Height, double? Weight, int? Age,
    string? Gender, string? Activity, string? Goal);
record AvatarBody(string Avatar);
record LangBody(string Lang);
record FoodSearchRequest(string Query, double Grams);
record WaterBody(double Ml);
record ExerciseBody(string Text);
record WeightBody(double Kg);
