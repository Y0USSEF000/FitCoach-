import { Platform } from "react-native";
import Constants from "expo-constants";

// ─── Google Play Billing via RevenueCat ─────────────────────
// Google requires Play Billing (not PayPal/card links) for digital purchases
// inside Play Store apps. RevenueCat wraps Play Billing: it validates receipts
// and tracks purchases so we never touch payment data.
//
// The native module only exists in a real build installed from the Play Store
// (or an EAS build with it compiled in) — NOT in Expo Go. So, like
// notifications.ts, we lazy-load it and everything degrades to "unavailable"
// in Expo Go, where the tip sheet falls back to the web payment link.
//
// TODO: replace with the PUBLIC Android SDK key from app.revenuecat.com
// (Project settings → API keys → it starts with "goog_"). Public key — safe
// to ship in the app, NOT a secret.
const REVENUECAT_ANDROID_KEY = "goog_REPLACE_ME";

// Product IDs — must be created with EXACTLY these IDs in
// Play Console → Monetize → Products → In-app products (one per tip amount).
export const TIP_PRODUCTS: Record<number, string> = {
  25: "tip_25dh",
  50: "tip_50dh",
  100: "tip_100dh",
};

const isExpoGo = Constants.executionEnvironment === "storeClient";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Purchases: typeof import("react-native-purchases").default | null =
  isExpoGo || Platform.OS !== "android" || REVENUECAT_ANDROID_KEY.includes("REPLACE_ME")
    ? null
    : require("react-native-purchases").default;

let configured = false;
function ensureConfigured() {
  if (!Purchases) return null;
  if (!configured) {
    Purchases.configure({ apiKey: REVENUECAT_ANDROID_KEY });
    configured = true;
  }
  return Purchases;
}

/** True when real Play Billing can be used (store build + key configured). */
export function billingAvailable(): boolean {
  return Purchases != null;
}

export type BuyResult = "ok" | "cancelled" | "unavailable" | "error";

/** Launch the Google Play purchase dialog for one tip product. */
export async function buyTip(amountDh: number): Promise<BuyResult> {
  const P = ensureConfigured();
  const productId = TIP_PRODUCTS[amountDh];
  if (!P || !productId) return "unavailable";
  try {
    const products = await P.getProducts([productId]);
    if (!products?.length) return "unavailable";
    await P.purchaseStoreProduct(products[0]);
    return "ok";
  } catch (e: any) {
    if (e?.userCancelled) return "cancelled";
    return "error";
  }
}
