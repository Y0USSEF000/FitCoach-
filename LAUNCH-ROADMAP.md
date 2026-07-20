# MacroWolf — Launch Roadmap

_Last updated: July 7, 2026_

Status legend: ✅ done · 🔲 to do · ⚠️ important

---

## Part 1 — Steps to finish and publish (in order)

### Step 1. Add the secrets on Hugging Face ✅ DONE
The server needs these to make AI photo analysis and login emails work in the cloud.

- Added on the Space → Settings → Variables and secrets:
  `GEMINI_API_KEY`, `Smtp__Host`, `Smtp__Port`, `Smtp__User`, `Smtp__Pass`,
  `Smtp__From`, `Smtp__FromName`, plus `Brevo__ApiKey` and `Brevo__From`.
- Login emails now send via **Brevo** (Gmail SMTP ports are blocked on the free
  cloud host, so we switched to Brevo's HTTPS API). Verified delivering to inbox. ✅
- Fake emails are now rejected; the code is never shown on screen in production. ✅

### Step 2. Fix the database problem 🔲 ⚠️ (biggest remaining technical task)
The server saves accounts/meals to a file on the server. On free Hugging Face
hosting this storage is **ephemeral** — it can be wiped when the Space restarts,
so users would lose their accounts and logs.

- Best free fix: move to a free PostgreSQL database (**Neon.tech** or **Supabase**
  — both free, no card needed).
- This is a backend code change. Fine for testing as-is, but must be fixed
  **before real public launch.** Claude can do this migration for you.

### Step 3. Finish Google Play verification 🔲 (start now — takes days)
- Developer account fee paid ✅
- Package name `com.fitwolf.coach` registered for Android Developer Verification ✅
- 🔲 Complete **identity verification**: upload your ID (CIN) in Play Console →
  Compte de développeur. Google review takes a few days — start it now in parallel.

### Step 4. Privacy policy ✅ DONE
- Written and hosted free on GitHub Pages.
- Live URL: `https://y0ussef000.github.io/FitCoach-/docs/privacy.html`
- Covers: email, name, health data (weight/goals/meals), photos, and how to
  request deletion (the app already supports account deletion ✅).

### Step 5. Fill the Play Store forms 🔲
On the app Dashboard, complete each task (all answers pre-written in
`PLAY-STORE-GUIDE.md`):
- Data safety form — what data the app collects
- Content rating questionnaire
- Target audience (18+)
- App access (test account for reviewers — see Part 2 #2)
- Ads declaration (no ads)
- Health disclaimer — "general nutrition info, not medical advice"
- Store listing: icon ✅, feature graphic ✅, description (`fitwolf-store-listing.md`) ✅,
  🔲 **screenshots** (min 2, real phone screens — framed versions in progress)

### Step 6. Build the final version and test 🔲
- v1 AAB already built with EAS and uploaded to the **Internal testing** track ✅
  (`eas.json` already set to output an app-bundle for production ✅)
- 🔲 Rebuild **v2** to include: new app icon, white notification icon, clearer
  error messages, and (optional) the AI rate-limit below.
  Command: `cd mobile` then `npx eas-cli build --platform android --profile production`
- 🔲 Upload v2 → Internal testing → then promote to **Closed testing**
  (personal accounts require **12 testers for 14 days** before production).

---

## Part 2 — Ideas to make the app stronger

### Before launch (small effort, big value)
1. **Screenshots + short demo video** for the store page — this decides whether
   people download. (Framed marketing screenshots in MacroWolf purple — in progress.)
2. **Test account for the Google reviewer** — an email + password that always
   works, so Google can log in. Without it, apps are often rejected. ⚠️
3. **Rate-limit the AI endpoints** — right now one user could send thousands of
   photos and burn your whole free Gemini quota. A simple "max 30 AI requests per
   day per user" on the server protects you. (Claude can add this quickly.)

### After launch (growth ideas)
4. **Streak protection ("freeze")** — if a user misses one day, let them save the
   streak once per week. Duolingo's #1 retention trick; fits your XP system.
5. **Weekly summary notification** — Sunday evening: "This week: 5 goals reached,
   2.1 kg progress 🐺". Brings people back.
6. **Shareable progress card** — a nice image of the week's stats users can post
   on Instagram/WhatsApp. Free advertising for MacroWolf.
7. **Favorites / recent meals** — people eat the same meals often; a "log again"
   button makes daily logging 3× faster (and saves Gemini quota).
8. **Referral reward** — "invite a friend, both get +200 XP" — helps reach your
   first 100 users.

---

## Immediate next actions
1. 🔲 Start ID verification in Play Console (Step 3 — slow, do it now)
2. 🔲 Take 3–4 real phone screenshots of MacroWolf → save to project folder
3. 🔲 Decide: migrate the database now (Step 2) or after closed testing?
4. 🔲 Fill the Dashboard forms using `PLAY-STORE-GUIDE.md`
