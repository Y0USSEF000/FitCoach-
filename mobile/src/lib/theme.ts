import { Platform } from "react-native";

// ─── MacroWolf — light "glass" theme ────────────────────────
// Silver-blue background, white cards with soft shadows, deep navy feature
// surfaces, bright blue accents (LingGuang-style glassmorphism).
export const C = {
  // surfaces
  bg: "#E9EEF6",
  bgSoft: "#F4F7FC",
  card: "#FFFFFF",
  cardAlt: "#F0F4FA",
  cardBright: "#FFFFFF",

  // dark navy feature surfaces (hero cards, dock)
  navy: "#0E1B33",
  navySoft: "#1B2C55",

  // brand blue
  primary: "#2F6BFF",
  primaryBright: "#5B8CFF",
  primaryDark: "#1E4FD8",
  primarySoft: "#E3ECFF",
  primaryGlow: "rgba(47,107,255,0.25)",
  primaryText: "#ffffff",

  // text
  text: "#0E1B33",
  sub: "#4A5A7A",
  faint: "#8A97B0",

  // lines
  border: "#DDE5F0",
  borderStrong: "#C5D2E6",
  borderGlow: "rgba(47,107,255,0.30)",

  // status accents
  green: "#22C55E",
  greenDark: "#16A34A",
  greenGlow: "rgba(34,197,94,0.22)",
  orange: "#F59E0B",
  orangeGlow: "rgba(245,158,11,0.22)",
  blue: "#3B82F6",
  blueGlow: "rgba(59,130,246,0.22)",
  red: "#EF4444",
  redDark: "#DC2626",
  redGlow: "rgba(239,68,68,0.22)",
  yellow: "#F5B50B",
  yellowGlow: "rgba(245,181,11,0.22)",
  gold: "#E8A800",

  track: "#E2E9F4",
};

export const macroColors = {
  calories: C.orange,
  protein: C.red,
  carbs: C.blue,
  fat: C.yellow,
};

export const macroGlows = {
  calories: C.orangeGlow,
  protein: C.redGlow,
  carbs: C.blueGlow,
  fat: C.yellowGlow,
};

export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 36 };
export const RADIUS = { sm: 12, md: 16, lg: 22, xl: 32, pill: 999 };
export const FONT = { h1: 34, h2: 26, h3: 19, body: 16, small: 14, tiny: 12 };

export function shadow(level: 1 | 2 | 3 = 1) {
  // Soft blue-grey shadows — light "glass" cards, not harsh black.
  const map = {
    1: { radius: 12, opacity: 0.10, y: 4, elevation: 3 },
    2: { radius: 22, opacity: 0.14, y: 8, elevation: 8 },
    3: { radius: 34, opacity: 0.20, y: 14, elevation: 14 },
  } as const;
  const s = map[level];
  return Platform.select({
    ios: { shadowColor: "#1E3A6E", shadowOffset: { width: 0, height: s.y }, shadowOpacity: s.opacity, shadowRadius: s.radius },
    android: { elevation: s.elevation },
    default: {},
  })!;
}

export function glow(color: string, radius = 16) {
  return Platform.select({
    ios: { shadowColor: color, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.8, shadowRadius: radius },
    android: { elevation: 8 },
    default: {},
  })!;
}
