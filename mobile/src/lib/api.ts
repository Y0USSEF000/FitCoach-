import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Production uses apiUrl (the cloud); development (Expo Go) prefers devApiUrl
// (the PC's LAN address) so local testing never depends on the cloud.
const extra = (Constants.expoConfig?.extra as any) ?? {};
const API_URL: string = (__DEV__ ? extra.devApiUrl ?? extra.apiUrl : extra.apiUrl) ?? "http://10.0.2.2:5000";

// ─── Server discovery ───────────────────────────────────
// The server's address can change (free hosts rotate URLs). Instead of baking
// it into the APK forever, the app reads the CURRENT address from a tiny file
// on GitHub at startup and caches it. Moving servers = edit one file on
// GitHub; every installed app heals itself. Falls back to the built-in URL.
const SERVER_CONFIG_URL = "https://raw.githubusercontent.com/Y0USSEF000/FitCoach-/main/server.json";

let apiBase = API_URL;
let discovered = false;

async function discoverServer() {
  if (discovered) return;
  discovered = true;
  // In development (Expo Go) always use the apiUrl from app.json (the PC's
  // LAN address) — never the public server.json, which points at the cloud.
  if (__DEV__) return;
  try {
    const cached = await AsyncStorage.getItem("apiBase");
    if (cached) apiBase = cached;
  } catch {}
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${SERVER_CONFIG_URL}?t=${Date.now()}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const cfg = await res.json();
      if (typeof cfg?.apiUrl === "string" && cfg.apiUrl.startsWith("http")) {
        apiBase = cfg.apiUrl.replace(/\/+$/, "");
        await AsyncStorage.setItem("apiBase", apiBase);
      }
    }
  } catch {}
}

// ─── Auth token ─────────────────────────────────────────
let cachedToken: string | null = null;

export async function getToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  cachedToken = await AsyncStorage.getItem("token");
  return cachedToken;
}
export async function setToken(token: string) {
  cachedToken = token;
  await AsyncStorage.setItem("token", token);
}
export async function clearToken() {
  cachedToken = null;
  await AsyncStorage.removeItem("token");
}

// Send the phone's local date/time so the backend logs days & meal times in
// YOUR timezone (the cloud server runs on UTC — wrong day/time otherwise).
function clientClock(): Record<string, string> {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    "X-Client-Date": `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    "X-Client-Time": `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

async function req(path: string, init: RequestInit = {}, timeoutMs = 30000) {
  await discoverServer();
  const headers: Record<string, string> = { ...clientClock(), ...(init.headers as Record<string, string>) };
  const token = await getToken();
  if (token) headers["X-Auth-Token"] = token;
  if (init.body && !(init.body instanceof FormData)) headers["Content-Type"] = "application/json";

  const doFetch = async () => {
    // Abort instead of hanging forever if the server is unreachable/asleep.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(`${apiBase}${path}`, { ...init, headers, signal: ctrl.signal });
    } finally { clearTimeout(timer); }
  };

  const method = (init.method ?? "GET").toUpperCase();
  try {
    const res = await doFetch();
    // Free cloud containers sleep when idle → first hit may 502/503.
    // Retry GETs once after a short pause to let the server wake up.
    if (method === "GET" && [502, 503, 504].includes(res.status)) {
      await new Promise((r) => setTimeout(r, 1800));
      return await doFetch();
    }
    return res;
  } catch (err) {
    // Server unreachable — maybe its address changed. Re-check the GitHub
    // config on the next request so the app can heal itself.
    discovered = false;
    if (method !== "GET") throw err;
    await new Promise((r) => setTimeout(r, 1500));
    return await doFetch();
  }
}

async function json(path: string, init: RequestInit = {}, timeoutMs?: number) {
  const res = await req(path, init, timeoutMs);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body?.error || `HTTP ${res.status}`), { status: res.status, body });
  return body;
}

export interface Targets { calories: number; protein: number; carbs: number; fat: number; }
export interface Meal { food: string; protein: number; carbs: number; fat: number; calories: number; time: string; estimatedGrams: number; }
export interface ExerciseEntry { activity: string; minutes: number; calories: number; time: string; }
export interface DayLog {
  protein: number; carbs: number; fat: number; calories: number; meals: Meal[];
  waterMl: number; burned: number; exercises: ExerciseEntry[];
}
export interface HistoryDay {
  date: string; calories: number; protein: number; carbs: number; fat: number;
  waterMl: number; burned: number; meals: number;
}
export interface NotificationPrefs {
  mealReminders: boolean; waterReminders: boolean; didYouEatToday: boolean;
  mealTimes: string[]; waterIntervalHours: number;
}

export const api = {
  // ── Auth ──
  authStart: (email: string): Promise<{ exists: boolean; devCode: string | null }> =>
    json("/api/auth/start", { method: "POST", body: JSON.stringify({ email }) }),

  authVerify: (email: string, code: string): Promise<{ registered: boolean; token?: string; profileComplete?: boolean; verified?: boolean }> =>
    json("/api/auth/verify", { method: "POST", body: JSON.stringify({ email, code }) }),

  authRegister: (email: string, name: string, password: string): Promise<{ token: string; profileComplete: boolean }> =>
    json("/api/auth/register", { method: "POST", body: JSON.stringify({ email, name, password }) }),

  authLogin: (email: string, password: string): Promise<{ token: string; profileComplete: boolean }> =>
    json("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),

  // ── Profile / data (require token) ──
  onboard: (body: any) => json("/api/onboard", { method: "POST", body: JSON.stringify(body) }),

  // Edit profile (any subset of fields) → recalculates targets, saves to DB.
  updateProfile: (body: {
    name?: string; height?: number; weight?: number; age?: number;
    gender?: string; activity?: string; goal?: string;
  }) => json("/api/profile", { method: "PUT", body: JSON.stringify(body) }),

  // Save the profile photo (base64 data URI) to the account in the DB.
  updateAvatar: (avatar: string): Promise<{ avatar: string }> =>
    json("/api/avatar", { method: "PUT", body: JSON.stringify({ avatar }) }),

  me: async () => {
    const res = await req("/api/me");
    if (res.status === 401 || res.status === 404) return null;
    return res.json();
  },

  status: async () => {
    const res = await req("/api/status");
    if (!res.ok) return null;
    return res.json();
  },

  program: () => json("/api/program"),

  analyze: (uri: string, mimeType: string = "image/jpeg") => {
    const ext = mimeType.includes("png") ? "png" : "jpg";
    const form = new FormData();
    form.append("photo", { uri, name: `meal.${ext}`, type: mimeType } as any);
    // Photo upload + AI vision can take a while — give it a long timeout.
    return json("/api/analyze", { method: "POST", body: form }, 90000);
  },

  // ── Water / exercise / weight / history ──
  addWater: (ml: number): Promise<{ waterMl: number }> =>
    json("/api/water", { method: "POST", body: JSON.stringify({ ml }) }),

  logExercise: (text: string): Promise<{ result: any; exercise: ExerciseEntry; today: DayLog }> =>
    json("/api/exercise", { method: "POST", body: JSON.stringify({ text }) }, 60000),

  logWeight: (kg: number): Promise<{ weight: number; targets: Targets; weightLog: Record<string, number>; bmi: number; bmiCategory: string }> =>
    json("/api/weight", { method: "POST", body: JSON.stringify({ kg }) }),

  history: (days = 7): Promise<{ days: HistoryDay[]; weightLog: Record<string, number>; targets: Targets | null; weight: number }> =>
    json(`/api/history?days=${days}`),

  searchFood: (query: string): Promise<{ options: any[] }> =>
    json("/api/food/search", { method: "POST", body: JSON.stringify({ query, grams: 0 }) }),

  logFood: (item: any) =>
    json("/api/food/log", { method: "POST", body: JSON.stringify(item) }),

  scanBarcode: (code: string, grams?: number) =>
    json(`/api/food/barcode/${encodeURIComponent(code)}${grams ? `?grams=${grams}` : ""}`),

  undo: () => json("/api/undo", { method: "POST" }),

  getNotifications: async (): Promise<NotificationPrefs | null> => {
    const res = await req("/api/notifications");
    if (!res.ok) return null;
    return res.json();
  },

  setNotifications: (prefs: NotificationPrefs) =>
    json("/api/notifications", { method: "PUT", body: JSON.stringify(prefs) }),

  setLanguage: (lang: string) =>
    json("/api/language", { method: "PUT", body: JSON.stringify({ lang }) }),

  reset: () => json("/api/me", { method: "DELETE" }),
};
