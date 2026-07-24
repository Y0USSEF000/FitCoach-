using System.Net;
using System.Net.Mail;
using System.Net.Mime;

namespace FitWolf.Api.Services;

/// <summary>
/// Sends the 6-digit verification email straight from our own mailbox over SMTP
/// (Gmail). No third-party email platform — we take the user's address, and the
/// randomly generated code (see <see cref="AuthService.IssueCode"/>), and mail it.
///
/// Configure with the Smtp__* settings (host, port, user, pass, from). For Gmail
/// the password must be a 16-char "app password", not the normal account password.
/// </summary>
public class EmailService
{
    private readonly IConfiguration _cfg;
    private readonly ILogger<EmailService> _log;
    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(12) };

    public EmailService(IConfiguration cfg, ILogger<EmailService> log) { _cfg = cfg; _log = log; }

    private bool BrevoConfigured => !string.IsNullOrWhiteSpace(_cfg["Brevo:ApiKey"]);
    private bool SmtpConfigured =>
        !string.IsNullOrWhiteSpace(_cfg["Smtp:Host"]) && !string.IsNullOrWhiteSpace(_cfg["Smtp:User"]);

    public bool IsConfigured => BrevoConfigured || SmtpConfigured;

    public async Task<bool> SendCodeAsync(string toEmail, string code)
    {
        _log.LogInformation("MacroWolf code for {Email}: {Code}", toEmail, code);

        // Prefer Brevo's HTTPS API: cloud hosts (Hugging Face) block outbound SMTP
        // ports, so raw Gmail SMTP fails there. Brevo delivers the SAME MacroWolf
        // email over HTTPS, from our own address. SMTP stays as a local fallback.
        if (BrevoConfigured && await SendViaBrevoAsync(toEmail, code)) return true;

        if (!SmtpConfigured)
        {
            _log.LogWarning("No email transport configured (Brevo:ApiKey or Smtp:*) — cannot send the code.");
            return false;
        }

        try
        {
            var host = _cfg["Smtp:Host"]!;
            var port = int.TryParse(_cfg["Smtp:Port"], out var p) ? p : 587;
            var user = _cfg["Smtp:User"]!;
            var pass = _cfg["Smtp:Pass"] ?? "";
            var from = _cfg["Smtp:From"] ?? user;
            var fromName = _cfg["Smtp:FromName"] ?? "MacroWolf";

            using var msg = new MailMessage(new MailAddress(from, fromName), new MailAddress(toEmail))
            {
                Subject = $"Your MacroWolf code is {code}",
            };
            // A real Reply-To makes the sender look legitimate to spam filters.
            msg.ReplyToList.Add(new MailAddress(from, fromName));

            // Plain-text part first — text-first emails are trusted more than image-heavy ones.
            msg.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(
                $"MacroWolf\n\nYour verification code is: {code}\n\n" +
                "Enter it in the app to sign in. The code expires in 10 minutes.\n" +
                "If you didn't request this, you can ignore this email.",
                null, MediaTypeNames.Text.Plain));

            var html = BuildHtml(code);
            msg.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(html, null, MediaTypeNames.Text.Html));

            using var client = new SmtpClient(host, port)
            {
                EnableSsl = true, // STARTTLS (Gmail on port 587)
                Credentials = new NetworkCredential(user, pass),
            };
            // Hard 12s cap: SmtpClient.Timeout is ignored by SendMailAsync, and a
            // blocked SMTP port would otherwise hang past the app's 30s timeout.
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(12));
            await client.SendMailAsync(msg, cts.Token);
            _log.LogInformation("Verification email sent to {Email}", toEmail);
            return true;
        }
        catch (Exception e)
        {
            _log.LogError(e, "Failed to send email to {Email} via SMTP", toEmail);
            return false;
        }
    }

    // Brevo transactional email over HTTPS — delivers where outbound SMTP is blocked
    // (e.g. Hugging Face). Configure with the Brevo:ApiKey secret; sends the same
    // MacroWolf HTML, from our own address. Not shown to users as "Brevo" anywhere.
    private async Task<bool> SendViaBrevoAsync(string toEmail, string code)
    {
        try
        {
            var from = _cfg["Brevo:From"] ?? _cfg["Smtp:From"] ?? "fitwolf01@gmail.com";
            var fromName = _cfg["Brevo:FromName"] ?? _cfg["Smtp:FromName"] ?? "MacroWolf";
            var payload = new
            {
                sender = new { name = fromName, email = from },
                to = new[] { new { email = toEmail } },
                subject = $"Your MacroWolf code is {code}",
                textContent = $"MacroWolf\n\nYour verification code is: {code}\n\n" +
                              "Enter it in the app to sign in. The code expires in 10 minutes.\n" +
                              "If you didn't request this, you can ignore this email.",
                htmlContent = BuildHtml(code),
                replyTo = new { email = from, name = fromName },
            };
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email");
            req.Headers.Add("api-key", _cfg["Brevo:ApiKey"]);
            req.Content = new StringContent(
                System.Text.Json.JsonSerializer.Serialize(payload), System.Text.Encoding.UTF8, "application/json");
            var resp = await _http.SendAsync(req);
            if (resp.IsSuccessStatusCode)
            {
                _log.LogInformation("Verification email sent to {Email} via Brevo", toEmail);
                return true;
            }
            _log.LogError("Brevo send failed ({Status}): {Body}", resp.StatusCode, await resp.Content.ReadAsStringAsync());
            return false;
        }
        catch (Exception e)
        {
            _log.LogError(e, "Brevo send crashed for {Email}", toEmail);
            return false;
        }
    }

    // Hosted (public) brand images — linked, not embedded, to stay light for spam filters.
    private const string LogoUrl   = "https://raw.githubusercontent.com/Y0USSEF000/FitCoach-/main/backend/assets/wolf-logo-v2.png";
    private const string MascotUrl = "https://raw.githubusercontent.com/Y0USSEF000/FitCoach-/main/backend/assets/wolf-mascot-v2.png";

    // MacroWolf brand blue (replaces the old FitWolf purple).
    private const string Brand      = "#2563eb";

    private static string BuildHtml(string code)
    {
        // Space the digits for readability: 1 2 3 4 5 6
        var spaced = string.Join("&nbsp;", code.ToCharArray());

        // Gradients degrade to the solid color first (Outlook), then the gradient
        // is applied where supported (Gmail, Apple Mail, mobile).
        return $@"
<!DOCTYPE html>
<html>
<body style=""margin:0;padding:0;background:#0b1220;"">
  <table role=""presentation"" width=""100%"" cellpadding=""0"" cellspacing=""0"" style=""background:#0b1220;padding:26px 12px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;"">
    <tr><td align=""center"">
      <table role=""presentation"" width=""460"" cellpadding=""0"" cellspacing=""0""
             style=""max-width:460px;width:100%;background:#ffffff;border-radius:24px;overflow:hidden;"">

        <!-- Header band -->
        <tr><td align=""center"" style=""background:#1e40af;background:linear-gradient(135deg,#0a1a4f,#1e40af 55%,#2563eb);padding:32px 24px 24px;"">
          <img src=""{LogoUrl}"" width=""84"" height=""84"" alt=""MacroWolf""
               style=""display:block;border-radius:22px;box-shadow:0 0 0 4px rgba(255,255,255,.15),0 8px 24px rgba(37,99,235,.5);"" />
          <div style=""color:#ffffff;font-size:25px;font-weight:800;letter-spacing:-0.5px;margin-top:13px;"">MacroWolf</div>
          <div style=""color:#bcd0ff;font-size:11px;font-weight:700;letter-spacing:3px;margin-top:4px;"">TRACK · FOCUS · TRANSFORM</div>
        </td></tr>

        <!-- Title -->
        <tr><td align=""center"" style=""padding:28px 32px 4px;"">
          <div style=""color:#0b1220;font-size:20px;font-weight:800;"">Verify your email</div>
          <div style=""color:#64708a;font-size:14px;line-height:22px;margin-top:8px;"">
            Welcome to the pack! 🐺 Enter this code in the app to confirm it's really you.
          </div>
        </td></tr>

        <!-- Code box -->
        <tr><td align=""center"" style=""padding:22px 32px 4px;"">
          <div style=""display:inline-block;background:#eff5ff;background:linear-gradient(135deg,#eff5ff,#dbe8ff);border:2px solid {Brand};border-radius:16px;padding:16px 28px;"">
            <div style=""color:{Brand};font-size:11px;font-weight:800;letter-spacing:3px;margin-bottom:8px;"">YOUR CODE</div>
            <div style=""color:#0b1220;font-size:38px;font-weight:900;letter-spacing:9px;"">{spaced}</div>
          </div>
          <div style=""color:#98a2b6;font-size:12px;font-weight:600;margin-top:12px;"">⏱ Expires in 10 minutes</div>
        </td></tr>

        <!-- Mascot -->
        <tr><td align=""center"" style=""padding:12px 24px 2px;"">
          <img src=""{MascotUrl}"" width=""140"" alt=""MacroWolf mascot"" style=""display:block;margin:0 auto;"" />
          <div style=""color:{Brand};font-size:15px;font-weight:800;margin-top:2px;"">Let's crush your goals! 💪</div>
        </td></tr>

        <!-- Footer -->
        <tr><td align=""center"" style=""padding:18px 32px 26px;border-top:1px solid #eef1f6;"">
          <div style=""color:#a7b0c2;font-size:12px;line-height:18px;"">
            If you didn't request this code, you can safely ignore this email.<br/>
            © MacroWolf · Your AI nutrition coach
          </div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>";
    }
}
