import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  View, Text, TextInput, ScrollView, StyleSheet,
  Alert, KeyboardAvoidingView, Platform, Animated, Image, Pressable,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { LANGUAGES, t } from "@/lib/i18n";
import { api } from "@/lib/api";
import { C, RADIUS, SPACING, FONT } from "@/lib/theme";
import { Screen, DuoButton, OptionCard, TopBar, IconName } from "@/lib/ui";
import { Mascot } from "@/lib/mascot";

const STEPS = ["lang", "height", "weight", "age", "gender", "activity", "goal"] as const;
type Step = (typeof STEPS)[number] | "saving";

const SPEECH: Record<string, string> = {
  lang:     "Choose your language",
  height:   "How tall are you?",
  weight:   "What's your weight?",
  age:      "What's your year of birth?",
  gender:   "Tell me about yourself",
  activity: "How active are you?",
  goal:     "What's your goal?",
};

const STEP_ICONS: Record<string, IconName> = {
  lang: "globe", height: "resize", weight: "scale", age: "calendar",
  gender: "person", activity: "walk", goal: "flag",
};

const UNIT: Record<string, string> = { height: "cm", weight: "kg" };

// Each onboarding step has its own accent colour [bright, dark] — used for
// the step badge, the active progress dot and a soft glow in the background,
// so every screen feels different while staying on-brand.
const STEP_COLORS: Record<string, [string, string]> = {
  lang:     ["#4A7DFF", "#2F6BFF"],
  height:   ["#38bdf8", "#0284c7"],
  weight:   ["#22d3a5", "#059669"],
  age:      ["#fb923c", "#ea580c"],
  gender:   ["#f472b6", "#db2777"],
  activity: ["#f43f5e", "#be123c"],
  goal:     ["#fbbf24", "#d97706"],
};

// Fades + slides a child up into place; `index` staggers items one by one.
function Stagger({ index, children, style }: { index: number; children: ReactNode; style?: ViewStyle }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: true, tension: 90, friction: 12, delay: index * 80 }).start();
  }, []);
  return (
    <Animated.View
      style={[style, {
        opacity: a,
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
      }]}
    >
      {children}
    </Animated.View>
  );
}

// Gives its content a small "pop" (scale bounce) every time `trigger` changes.
function Pop({ trigger, children }: { trigger: unknown; children: ReactNode }) {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    a.setValue(1.15);
    Animated.spring(a, { toValue: 1, useNativeDriver: true, friction: 5, tension: 160 }).start();
  }, [trigger]);
  return <Animated.View style={{ transform: [{ scale: a }] }}>{children}</Animated.View>;
}

// ── Year-of-birth wheel picker ─────────────────────────────
// A scrollable wheel (like the iOS date picker): the centered year is big and
// bright, neighbours shrink and fade, and scrolling snaps to one year per row.
const ITEM_H = 60;          // height of one wheel row
const WHEEL_ROWS = 5;       // rows visible at once (center + 2 above + 2 below)
const NOW_YEAR = new Date().getFullYear();
// Backend accepts age 10–100 → years oldest → youngest.
const YEARS = Array.from({ length: 91 }, (_, i) => NOW_YEAR - 100 + i);

// ── Height ruler picker ────────────────────────────────────
// A vertical ruler (like a wall measuring tape): scroll it and the centered
// purple line marks the chosen height; big numbers appear every 10 cm.
const H_MIN = 100, H_MAX = 250;
const TICK_H = 12;                                 // pixels per 1 cm
const RULER_H = TICK_H * 30;                       // visible ruler window
const H_VALUES = Array.from({ length: H_MAX - H_MIN + 1 }, (_, i) => H_MAX - i); // top → bottom

function HeightRuler({ initial, onChange }: { initial: number; onChange: (v: number) => void }) {
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  const startIndex = Math.min(H_VALUES.length - 1, Math.max(0, H_MAX - initial));
  const lastIndex = useRef(startIndex);

  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const i = Math.min(H_VALUES.length - 1, Math.max(0, Math.round(value / TICK_H)));
      if (i !== lastIndex.current) { lastIndex.current = i; onChange(H_VALUES[i]); }
    });
    return () => scrollY.removeListener(id);
  }, [onChange]);

  return (
    <View style={{ width: 100, height: RULER_H }}>
      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={TICK_H}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: startIndex * TICK_H }}
        onLayout={() => scrollRef.current?.scrollTo({ y: startIndex * TICK_H, animated: false })}
        contentContainerStyle={{ paddingVertical: RULER_H / 2 - TICK_H / 2 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        {H_VALUES.map((v) => (
          <View key={v} style={s.tickRow}>
            {v % 10 === 0 && <Text style={s.tickLabel}>{v}</Text>}
            <View style={[s.tickLine, v % 10 === 0 ? s.tickMajor : v % 5 === 0 ? s.tickMid : null]} />
          </View>
        ))}
      </Animated.ScrollView>
      <View pointerEvents="none" style={s.rulerCenterLine} />
    </View>
  );
}

function YearWheel({ initial, onChange }: { initial: number; onChange: (y: number) => void }) {
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  const startIndex = Math.max(0, YEARS.indexOf(initial));
  const lastIndex = useRef(startIndex);

  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const i = Math.min(YEARS.length - 1, Math.max(0, Math.round(value / ITEM_H)));
      if (i !== lastIndex.current) { lastIndex.current = i; onChange(YEARS[i]); }
    });
    return () => scrollY.removeListener(id);
  }, [onChange]);

  return (
    <View style={{ height: ITEM_H * WHEEL_ROWS, alignSelf: "stretch" }}>
      <View pointerEvents="none" style={s.wheelPill} />
      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: startIndex * ITEM_H }}
        onLayout={() => scrollRef.current?.scrollTo({ y: startIndex * ITEM_H, animated: false })}
        contentContainerStyle={{ paddingVertical: ITEM_H * 2 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        {YEARS.map((y, i) => {
          const range = [(i - 2) * ITEM_H, i * ITEM_H, (i + 2) * ITEM_H];
          const scale = scrollY.interpolate({ inputRange: range, outputRange: [0.68, 1, 0.68], extrapolate: "clamp" });
          const opacity = scrollY.interpolate({ inputRange: range, outputRange: [0.22, 1, 0.22], extrapolate: "clamp" });
          return (
            <Animated.View key={y} style={[s.wheelItem, { opacity, transform: [{ scale }] }]}>
              <Text style={s.wheelText}>{y}</Text>
            </Animated.View>
          );
        })}
      </Animated.ScrollView>
    </View>
  );
}

export default function Onboarding() {
  const router = useRouter();
  const { lang, setLang, refresh, signOut } = useApp();
  const [step, setStep] = useState<Step>("lang");
  const [d, setD] = useState<any>({});
  const [text, setText] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [year, setYear] = useState(2000);
  const [height, setHeight] = useState(170);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Slide + fade transition ─────────────────────────────
  const opacity = useRef(new Animated.Value(1)).current;
  const slideX  = useRef(new Animated.Value(0)).current;

  const animate = (direction: "forward" | "back", cb: () => void) => {
    const outX = direction === "forward" ? -40 : 40;
    const inX  = direction === "forward" ?  50 : -50;
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 90, useNativeDriver: true }),
      Animated.timing(slideX,  { toValue: outX, duration: 90, useNativeDriver: true }),
    ]).start(() => {
      cb();
      slideX.setValue(inX);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.spring(slideX,  { toValue: 0, useNativeDriver: true, tension: 120, friction: 11 }),
      ]).start();
    });
  };

  const goNext = (next: Step) => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    animate("forward", () => { setText(""); setSel(null); setStep(next); });
  };

  const goBack = async () => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    const idx = STEPS.indexOf(step as any);
    // On the first step there's nothing to go back to (we arrived here via a
    // redirect), so log out and return to the welcome / email screen.
    if (idx <= 0) { await signOut(); router.replace("/welcome"); return; }
    animate("back", () => { setText(""); setSel(null); setStep(STEPS[idx - 1]); });
  };

  // ── Auto-advance choice (Duolingo style) ────────────────
  const pick = (key: string, value: string, next: Step | "save") => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    setSel(value);
    const merged = { ...d, [key]: value };
    setD(merged);
    autoTimer.current = setTimeout(() => {
      if (next === "save") save(merged);
      else goNext(next);
    }, 320);
  };

  useEffect(() => () => { if (autoTimer.current) clearTimeout(autoTimer.current); }, []);

  const submitNumber = (key: string, min: number, max: number, next: Step) => {
    const v = parseFloat(text);
    if (isNaN(v) || v < min || v > max) {
      Alert.alert("⚠️", `Enter a value between ${min} and ${max}`);
      return;
    }
    setD({ ...d, [key]: v });
    goNext(next);
  };

  const save = async (data: any) => {
    setStep("saving");
    try {
      await api.onboard({
        lang,
        height: data.height, weight: data.weight, age: data.age,
        gender: data.gender, activity: data.activity, goal: data.goal,
      });
      await refresh();
      router.replace("/(tabs)");
    } catch {
      Alert.alert("Error", "Could not save. Is the backend running?");
      setStep("goal");
    }
  };

  // ── Saving screen ────────────────────────────────────────
  if (step === "saving") {
    return (
      <Screen>
        <LinearGradient colors={["#E9EEF6", "#DCE6F5"]} style={StyleSheet.absoluteFill} />
        <View style={s.saving}>
          <View style={s.savingRing}>
            <Mascot pose="face" size={180} />
          </View>
          <Text style={s.savingTitle}>{t(lang, "lets_go")}</Text>
          <Text style={s.savingSubtitle}>Building your plan…</Text>
        </View>
      </Screen>
    );
  }

  const idx      = STEPS.indexOf(step as any);
  const progress = idx < 0 ? 1 : (idx + 1) / STEPS.length;
  const [tint, tintDark] = STEP_COLORS[step as string] ?? STEP_COLORS.lang;

  // ── Step dot indicators ──────────────────────────────────
  const Dots = () => (
    <View style={s.dots}>
      {STEPS.map((_, i) => (
        <View
          key={i}
          style={[
            s.dot,
            i === idx && [s.dotActive, { backgroundColor: tint }],
            i < idx && s.dotDone,
          ]}
        />
      ))}
    </View>
  );

  return (
    <Screen edges={["top"]}>
      <LinearGradient
        colors={["#E9EEF6", "#D5E0F0", `${tint}2b`]}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        {/* Top bar */}
        <TopBar progress={progress} onBack={goBack} />

        {/* Slide container */}
        <Animated.View style={[s.body, { opacity, transform: [{ translateX: slideX }] }]}>

          {/* Step label */}
          <View style={s.stepRow}>
            <LinearGradient colors={[tintDark, tint]} style={s.stepBadge}>
              <Ionicons name={STEP_ICONS[step] ?? "paw"} size={16} color="#fff" />
              <Text style={s.stepText}>{SPEECH[step]}</Text>
            </LinearGradient>
          </View>

          <Dots />

          {/* ── Language ── */}
          {step === "lang" && (
            <>
              <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
                {LANGUAGES.map((l, i) => (
                  <Stagger key={l.code} index={i}>
                    <OptionCard
                      label={l.label}
                      selected={sel === l.code}
                      onPress={() => setSel(l.code)}
                    />
                  </Stagger>
                ))}
              </ScrollView>
              <View style={s.footer}>
                <DuoButton
                  label={t(lang, "continue_btn")}
                  disabled={!sel}
                  onPress={() => {
                    if (!sel) return;
                    // Fire-and-forget — don't await, navigate immediately
                    setLang(sel as any);
                    goNext("height");
                  }}
                />
              </View>
            </>
          )}

          {/* ── Number inputs ── */}
          {step === "weight" && (() => {
            const cfg: Record<string, [string, number, number, Step]> = {
              weight: ["weight", 30, 300, "age"],
            };
            const [key, min, max, next] = cfg[step];
            return (
              <>
                <View style={s.numWrap}>
                  <TextInput
                    style={s.numInput}
                    keyboardType="numeric"
                    placeholder="—"
                    placeholderTextColor={C.faint}
                    value={text}
                    onChangeText={setText}
                    autoFocus
                    onSubmitEditing={() => submitNumber(key, min, max, next)}
                    returnKeyType="done"
                  />
                  <Text style={s.numUnit}>{UNIT[step]}</Text>
                </View>
                <View style={s.footer}>
                  <DuoButton
                    label={t(lang, "continue_btn")}
                    disabled={!text}
                    onPress={() => submitNumber(key, min, max, next)}
                  />
                </View>
              </>
            );
          })()}

          {/* ── Height (ruler picker) ── */}
          {step === "height" && (
            <>
              <View style={s.heightRow}>
                <View style={s.heightLeft}>
                  <Pop trigger={height}>
                    <View style={s.heightValueRow}>
                      <Text style={s.heightValue}>{height}</Text>
                      <Text style={s.heightUnit}>cm</Text>
                    </View>
                  </Pop>
                  <Image
                    source={require("../assets/wolf/wolf-side.png")}
                    style={s.heightImg}
                    resizeMode="contain"
                  />
                </View>
                <HeightRuler initial={height} onChange={setHeight} />
              </View>
              <View style={s.footer}>
                <DuoButton
                  label={t(lang, "continue_btn")}
                  onPress={() => { setD({ ...d, height }); goNext("weight"); }}
                />
              </View>
            </>
          )}

          {/* ── Year of birth (wheel picker) ── */}
          {step === "age" && (
            <>
              <View style={s.numWrap}>
                <YearWheel initial={year} onChange={setYear} />
                <Pop trigger={year}>
                  <Text style={s.numUnit}>{NOW_YEAR - year} yrs</Text>
                </Pop>
              </View>
              <View style={s.footer}>
                <DuoButton
                  label={t(lang, "continue_btn")}
                  onPress={() => {
                    setD({ ...d, age: NOW_YEAR - year });
                    goNext("gender");
                  }}
                />
              </View>
            </>
          )}

          {/* ── Gender — two big picture cards side by side ── */}
          {step === "gender" && (
            <View style={{ flex: 1, justifyContent: "center" }}>
              <View style={s.genderRow}>
                {([
                  { key: "male",   label: t(lang, "male"),   img: require("../assets/wolf/wolf-male.png") },
                  { key: "female", label: t(lang, "female"), img: require("../assets/wolf/wolf-female.png") },
                ]).map((o, i) => (
                  <Stagger key={o.key} index={i} style={{ flex: 1 }}>
                  <Pressable
                    onPress={() => pick("gender", o.label, "activity")}
                    style={({ pressed }) => [
                      s.genderCard,
                      sel === o.label && s.genderCardSel,
                      pressed && { transform: [{ scale: 0.97 }] },
                    ]}
                  >
                    <Image source={o.img} style={s.genderImg} resizeMode="cover" />
                    <View style={s.genderLabelWrap}>
                      <Ionicons
                        name={o.key === "male" ? "male" : "female"}
                        size={16}
                        color={sel === o.label ? C.primary : C.sub}
                      />
                      <Text style={[s.genderLabel, sel === o.label && { color: C.primary }]}>
                        {o.label}
                      </Text>
                    </View>
                  </Pressable>
                  </Stagger>
                ))}
              </View>
            </View>
          )}

          {/* ── Activity — colored icon-tile cards ── */}
          {step === "activity" && (
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: SPACING.md, paddingBottom: 20 }}>
              {([
                { key: "sedentary",   icon: "bed" as IconName,     tint: "#38bdf8" },
                { key: "light",       icon: "walk" as IconName,    tint: "#22d3a5" },
                { key: "moderate",    icon: "fitness" as IconName, tint: "#fbbf24" },
                { key: "active",      icon: "bicycle" as IconName, tint: "#fb923c" },
                { key: "very_active", icon: "flame" as IconName,   tint: "#f43f5e" },
              ]).map((o, i) => (
                <Stagger key={o.key} index={i}>
                  <Pressable
                    onPress={() => pick("activity", t(lang, o.key), "goal")}
                    style={({ pressed }) => [
                      s.goalCard,
                      sel === t(lang, o.key) && s.goalCardSel,
                      pressed && { transform: [{ scale: 0.98 }] },
                    ]}
                  >
                    <View style={[s.goalTile, { backgroundColor: `${o.tint}26`, borderColor: `${o.tint}55` }]}>
                      <Ionicons name={o.icon} size={26} color={o.tint} />
                    </View>
                    <Text style={s.goalLabel}>{t(lang, o.key)}</Text>
                  </Pressable>
                </Stagger>
              ))}
            </ScrollView>
          )}

          {/* ── Goal — big cards with colored icon tiles ── */}
          {step === "goal" && (
            <View style={s.goalList}>
              {([
                { key: "lose_fat",    icon: "flame" as IconName,   tint: "#fb923c" },
                { key: "gain_muscle", icon: "barbell" as IconName, tint: "#4A7DFF" },
                { key: "maintain",    icon: "scale" as IconName,   tint: "#22d3a5" },
              ]).map((o, i) => (
                <Stagger key={o.key} index={i}>
                  <Pressable
                    onPress={() => pick("goal", t(lang, o.key), "save")}
                    style={({ pressed }) => [
                      s.goalCard,
                      sel === t(lang, o.key) && s.goalCardSel,
                      pressed && { transform: [{ scale: 0.98 }] },
                    ]}
                  >
                    <View style={[s.goalTile, { backgroundColor: `${o.tint}26`, borderColor: `${o.tint}55` }]}>
                      <Ionicons name={o.icon} size={26} color={o.tint} />
                    </View>
                    <Text style={s.goalLabel}>{t(lang, o.key)}</Text>
                  </Pressable>
                </Stagger>
              ))}
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  body: { flex: 1, paddingHorizontal: SPACING.lg },

  stepRow: { marginBottom: SPACING.md },
  stepBadge: {
    alignSelf: "flex-start", borderRadius: RADIUS.pill,
    paddingHorizontal: 16, paddingVertical: 9,
    flexDirection: "row", alignItems: "center", gap: 8,
  },
  stepText: { color: "#fff", fontSize: FONT.body, fontWeight: "800" },

  dots: { flexDirection: "row", gap: 6, marginBottom: SPACING.xl },
  dot: {
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: C.track,
  },
  dotActive: { width: 24, backgroundColor: C.primary },
  dotDone:   { backgroundColor: `${C.primary}60` },

  numWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  numInput: {
    backgroundColor: C.card, color: C.text, borderRadius: RADIUS.lg,
    padding: 24, fontSize: 56, fontWeight: "900",
    borderWidth: 2, borderColor: C.borderStrong,
    textAlign: "center", width: "65%", letterSpacing: -2,
    shadowColor: "#000", shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4, shadowRadius: 20, elevation: 10,
  },
  numUnit: { color: C.primary, fontSize: FONT.h2, fontWeight: "900" },

  wheelPill: {
    position: "absolute", top: ITEM_H * 2, left: 24, right: 24, height: ITEM_H,
    borderRadius: RADIUS.pill, backgroundColor: C.card,
    borderWidth: 2, borderColor: C.borderStrong,
  },
  wheelItem: { height: ITEM_H, alignItems: "center", justifyContent: "center" },
  wheelText: { color: C.text, fontSize: 36, fontWeight: "900", letterSpacing: -1 },

  genderRow: { flexDirection: "row", gap: SPACING.md },
  genderCard: {
    borderRadius: RADIUS.xl, overflow: "hidden",
    backgroundColor: C.card, borderWidth: 2, borderColor: C.borderStrong,
  },
  genderCardSel: {
    borderColor: C.primary,
    shadowColor: C.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6, shadowRadius: 16, elevation: 10,
  },
  genderImg: { width: "100%", height: 240 },
  genderLabelWrap: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, paddingVertical: 14,
  },
  genderLabel: { color: C.text, fontSize: FONT.h3, fontWeight: "800" },

  heightRow: { flex: 1, flexDirection: "row", alignItems: "center" },
  heightLeft: { flex: 1, alignItems: "center", justifyContent: "center", gap: SPACING.sm },
  heightValueRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  heightValue: { color: C.text, fontSize: 62, fontWeight: "900", letterSpacing: -2 },
  heightUnit: { color: C.sub, fontSize: FONT.h3, fontWeight: "800" },
  heightImg: { width: "92%", height: 300 },

  tickRow: {
    height: TICK_H, flexDirection: "row",
    alignItems: "center", justifyContent: "flex-end", gap: 8,
  },
  tickLine: { width: 16, height: 2, borderRadius: 1, backgroundColor: C.faint },
  tickMid: { width: 24 },
  tickMajor: { width: 34, backgroundColor: C.sub },
  tickLabel: { color: C.sub, fontSize: 13, fontWeight: "800" },
  rulerCenterLine: {
    position: "absolute", top: RULER_H / 2 - 1.5, left: -30, right: 0,
    height: 3, borderRadius: 2, backgroundColor: C.primary,
    shadowColor: C.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8, shadowRadius: 8, elevation: 6,
  },

  goalList: { flex: 1, justifyContent: "center", gap: SPACING.md },
  goalCard: {
    flexDirection: "row", alignItems: "center", gap: 14,
    backgroundColor: C.card, borderRadius: RADIUS.lg,
    borderWidth: 2, borderColor: C.borderStrong,
    paddingVertical: 18, paddingHorizontal: 16,
  },
  goalCardSel: {
    borderColor: C.primary,
    shadowColor: C.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6, shadowRadius: 14, elevation: 8,
  },
  goalTile: {
    width: 50, height: 50, borderRadius: 14, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  goalLabel: { color: C.text, fontSize: FONT.h3, fontWeight: "800", flex: 1 },

  footer: { paddingVertical: SPACING.md },

  saving: { flex: 1, justifyContent: "center", alignItems: "center", gap: SPACING.xl },
  savingRing: {
    width: 200, height: 200, borderRadius: 100,
    backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: `${C.primary}50`,
    shadowColor: C.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5, shadowRadius: 30,
  },
  savingTitle:    { color: C.primary, fontSize: FONT.h1, fontWeight: "900", letterSpacing: -1 },
  savingSubtitle: { color: C.sub, fontSize: FONT.body, fontWeight: "600" },
});
