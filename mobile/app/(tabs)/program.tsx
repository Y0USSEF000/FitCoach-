import { useCallback, useState } from "react";
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { api, Targets } from "@/lib/api";
import { Card, DuoButton, Screen, Entrance, IconName } from "@/lib/ui";
import { Mascot } from "@/lib/mascot";
import { C, SPACING, FONT, RADIUS, macroColors, shadow } from "@/lib/theme";

// Colors per meal time (matched by the emoji the AI uses).
const MEAL_COLORS: Record<string, string> = {
  "🌅": macroColors.calories, "☀️": macroColors.carbs, "☀": macroColors.carbs,
  "🌙": C.primary, "🍎": macroColors.protein,
};
const mealColor = (e: string) => MEAL_COLORS[e] ?? C.primary;

// Icon shown for each meal-time (the AI's emoji is only used as an anchor).
const MEAL_ICONS: Record<string, IconName> = {
  "🌅": "partly-sunny", "☀️": "sunny", "☀": "sunny", "🌙": "moon", "🍎": "nutrition",
};
const mealIcon = (e: string): IconName => MEAL_ICONS[e] ?? "restaurant";

type ParsedMeal = { emoji: string; title: string; body: string; kcal?: string };

// Turn the AI's plain-text plan into structured meal cards + a tips list.
// Anchors on the meal emojis (language-independent) and the 💡 tips marker.
function parsePlan(plan: string): { meals: ParsedMeal[]; tips: string[] } {
  const emojis = ["🌅", "☀️", "🌙", "🍎"];
  let mealPart = plan;
  let tipsPart = "";
  const tipIdx = plan.indexOf("💡");
  if (tipIdx >= 0) { mealPart = plan.slice(0, tipIdx); tipsPart = plan.slice(tipIdx + 2); }

  const positions: { idx: number; emoji: string }[] = [];
  for (const e of emojis) {
    let i = mealPart.indexOf(e);
    while (i >= 0) { positions.push({ idx: i, emoji: e }); i = mealPart.indexOf(e, i + e.length); }
  }
  positions.sort((a, b) => a.idx - b.idx);

  const meals: ParsedMeal[] = [];
  for (let k = 0; k < positions.length; k++) {
    const start = positions[k].idx;
    const end = k + 1 < positions.length ? positions[k + 1].idx : mealPart.length;
    const chunk = mealPart.slice(start, end).trim();
    const emoji = positions[k].emoji;
    let rest = chunk.slice(emoji.length).trim();
    let title = rest, body = "";
    const colon = rest.indexOf(":");
    if (colon >= 0) { title = rest.slice(0, colon).trim(); body = rest.slice(colon + 1).trim(); }
    const kcal = chunk.match(/(\d[\d,.]*)\s*kcal/i)?.[1];
    meals.push({ emoji, title, body: body.replace(/\s*\n\s*/g, "  ").trim(), kcal });
  }

  const tips = tipsPart.split("\n")
    .map((l) => l.replace(/^[\s•\-*\d.):]+/, "").trim())
    .filter((l) => l.length > 1);
  return { meals, tips };
}

export default function Program() {
  const { lang } = useApp();
  const [plan, setPlan] = useState<string | null>(null);
  const [coach, setCoach] = useState("");
  const [loading, setLoading] = useState(false);
  const [targets, setTargets] = useState<Targets | null>(null);

  useFocusEffect(useCallback(() => {
    (async () => {
      try { const me = await api.me(); setTargets(me?.user?.targets ?? null); } catch {}
      // Restore the last generated plan so it survives tab switches & restarts
      // (no wasted AI calls, instant screen).
      if (!plan) {
        try {
          const cached = await AsyncStorage.getItem(`plan:${lang}`);
          if (cached) {
            const p = JSON.parse(cached);
            setPlan(p.plan ?? null); setCoach(p.coach ?? "");
          }
        } catch {}
      }
    })();
  }, [lang]));

  const generate = async () => {
    setLoading(true);
    // Retry a couple of times — the AI can be briefly busy/rate-limited, and the
    // local Wi-Fi request can hiccup. Retrying makes it reliable on both phones.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const out = await api.program();
        setPlan(out.plan); setCoach(out.coach ?? "");
        try { await AsyncStorage.setItem(`plan:${lang}`, JSON.stringify({ plan: out.plan, coach: out.coach ?? "" })); } catch {}
        setLoading(false);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 900));
      }
    }
    setPlan("⚠️ The AI is busy right now. Tap “Get meal program” to try again.");
    setLoading(false);
  };

  const meals: { icon: IconName; key: string; color: string }[] = [
    { icon: "partly-sunny", key: "breakfast", color: macroColors.calories },
    { icon: "sunny", key: "lunch", color: macroColors.carbs },
    { icon: "moon", key: "dinner", color: C.primary },
    { icon: "nutrition", key: "snack", color: macroColors.protein },
  ];

  return (
    <Screen>
      <ScrollView contentContainerStyle={s.wrap} showsVerticalScrollIndicator={false}>

        {/* Title */}
        <Entrance delay={0}>
          <View style={s.titleRow}>
            <Ionicons name="clipboard" size={22} color={C.primary} />
            <Text style={s.title}>{t(lang, "program")}</Text>
          </View>
        </Entrance>

        {!plan && !loading && (
          <>
            {/* Hero */}
            <Entrance delay={60}>
              <LinearGradient colors={["#24365F", "#101C3A"]} style={[s.heroCard, shadow(2)]}>
                <View style={s.decoCircle} />
                <View style={s.mascotWrap}>
                  <Mascot pose="eat" size={150} />
                </View>
                <Text style={s.heroTitle}>
                  Macro<Text style={{ color: "#7FA8FF" }}>Wolf</Text> Plan
                </Text>
                <Text style={s.heroSub}>{t(lang, "program_sub")}</Text>
              </LinearGradient>
            </Entrance>

            {/* Targets */}
            {targets && (
              <Entrance delay={120}>
                <LinearGradient colors={["#24365F", "#16264D"]} style={[s.targetCard, shadow(1)]}>
                  <View style={s.targetHeadRow}>
                    <Ionicons name="flag" size={14} color={"#B9C6E4"} />
                    <Text style={s.targetHeading}>{t(lang, "planned_for")}</Text>
                  </View>
                  <View style={s.targetRow}>
                    {[
                      { v: `${targets.calories}`, u: "kcal", c: macroColors.calories },
                      { v: `${targets.protein}g`, u: t(lang, "protein"), c: macroColors.protein },
                      { v: `${targets.carbs}g`, u: t(lang, "carbs"), c: macroColors.carbs },
                      { v: `${targets.fat}g`, u: t(lang, "fat"), c: macroColors.fat },
                    ].map((item, i) => (
                      <View key={i} style={s.targetItem}>
                        <Text style={[s.targetValue, { color: item.c }]}>{item.v}</Text>
                        <Text style={s.targetUnit}>{item.u}</Text>
                      </View>
                    ))}
                  </View>
                </LinearGradient>
              </Entrance>
            )}

            {/* Meal types included */}
            <Entrance delay={180}>
              <Card>
                <Text style={s.includedLabel}>{t(lang, "included")}</Text>
                <View style={s.mealsGrid}>
                  {meals.map((m) => (
                    <LinearGradient
                      key={m.key}
                      colors={[`${m.color}20`, `${m.color}08`]}
                      style={[s.mealPill, { borderColor: `${m.color}40` }]}
                    >
                      <Ionicons name={m.icon} size={18} color={m.color} />
                      <Text style={[s.mealText, { color: m.color }]}>{t(lang, m.key)}</Text>
                    </LinearGradient>
                  ))}
                </View>
              </Card>
            </Entrance>

            <Entrance delay={240}>
              <DuoButton label={t(lang, "get_program")} icon="sparkles" onPress={generate} />
            </Entrance>
          </>
        )}

        {loading && (
          <View style={s.loadingWrap}>
            <View style={s.loadingRing}>
              <Mascot pose="eat" size={130} />
            </View>
            <ActivityIndicator color={C.primary} size="large" style={{ marginTop: SPACING.xl }} />
            <Text style={s.loadingText}>{t(lang, "generating")}</Text>
          </View>
        )}

        {plan && !loading && (() => {
          const { meals: planMeals, tips } = parsePlan(plan);
          return (
          <>
            {/* Coach message */}
            {coach ? (
              <Entrance delay={0}>
                <LinearGradient colors={["#24365F", "#16264D"]} style={[s.coachCard, shadow(1)]}>
                  <View style={s.coachHeader}>
                    <Ionicons name="chatbubble" size={13} color={"#7FA8FF"} />
                    <Text style={s.coachBadge}>FANG</Text>
                    <View style={s.coachDot} />
                  </View>
                  <Text style={s.coachText}>{coach}</Text>
                </LinearGradient>
              </Entrance>
            ) : null}

            {/* How to use — explainer */}
            <Entrance delay={40}>
              <Card style={s.introCard} accent={C.primary}>
                <View style={s.introTitleRow}>
                  <Ionicons name="book" size={17} color={C.text} />
                  <Text style={s.introTitle}>{t(lang, "how_to_use")}</Text>
                </View>
                <Text style={s.introText}>{t(lang, "how_to_use_body")}</Text>
              </Card>
            </Entrance>

            {/* Meal cards */}
            {planMeals.length > 0 ? planMeals.map((m, i) => {
              const col = mealColor(m.emoji);
              return (
                <Entrance key={i} delay={90 + i * 60}>
                  <Card style={s.mealCard} accent={col}>
                    <View style={s.mealHead}>
                      <View style={[s.mealIcon, { backgroundColor: `${col}22` }]}>
                        <Ionicons name={mealIcon(m.emoji)} size={22} color={col} />
                      </View>
                      <Text style={[s.mealTitle, { color: col }]}>{m.title}</Text>
                      {m.kcal ? (
                        <View style={[s.kcalBadge, { borderColor: `${col}55`, backgroundColor: `${col}15` }]}>
                          <Text style={[s.kcalText, { color: col }]}>{m.kcal} kcal</Text>
                        </View>
                      ) : null}
                    </View>
                    {m.body ? <Text style={s.mealBody}>{m.body}</Text> : null}
                  </Card>
                </Entrance>
              );
            }) : (
              <Entrance delay={90}>
                <Card><Text style={s.planText}>{plan}</Text></Card>
              </Entrance>
            )}

            {/* Tips */}
            {tips.length > 0 && (
              <Entrance delay={300}>
                <Card style={s.tipsCard} accent={C.green}>
                  <View style={s.tipsTitleRow}>
                    <Ionicons name="bulb" size={17} color={C.green} />
                    <Text style={s.tipsTitle}>{t(lang, "tips")}</Text>
                  </View>
                  {tips.map((tip, i) => (
                    <View key={i} style={s.tipRow}>
                      <Ionicons name="checkmark-circle" size={16} color={C.green} style={{ marginTop: 2 }} />
                      <Text style={s.tipText}>{tip}</Text>
                    </View>
                  ))}
                </Card>
              </Entrance>
            )}

            <Entrance delay={360}>
              <DuoButton color="white" icon="refresh" label={t(lang, "get_program")} onPress={generate} />
            </Entrance>
          </>
          );
        })()}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  wrap: { padding: SPACING.lg, paddingBottom: 120 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.lg, marginTop: SPACING.xs },
  title: { color: C.text, fontSize: FONT.h2, fontWeight: "900" },

  heroCard: {
    borderRadius: RADIUS.xl, padding: SPACING.xxl, alignItems: "center",
    marginBottom: SPACING.lg, borderWidth: 1, borderColor: C.border, overflow: "hidden",
  },
  decoCircle: {
    position: "absolute", width: 220, height: 220, borderRadius: 110,
    backgroundColor: "rgba(168,85,247,0.07)", top: -60, right: -60,
  },
  mascotWrap: {
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center",
    overflow: "hidden", marginBottom: SPACING.xl,
  },
  heroTitle: { fontSize: FONT.h2, fontWeight: "900", color: "#FFFFFF", letterSpacing: -0.5 },
  heroSub: { color: "#B9C6E4", fontSize: FONT.body, fontWeight: "600", textAlign: "center", marginTop: SPACING.sm, lineHeight: 22, paddingHorizontal: SPACING.md },

  targetCard: { borderRadius: RADIUS.lg, padding: SPACING.xl, marginBottom: SPACING.lg, borderWidth: 1, borderColor: C.border },
  targetHeadRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: SPACING.lg },
  targetHeading: { color: "#B9C6E4", fontSize: FONT.small, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase" },
  targetRow: { flexDirection: "row", justifyContent: "space-between" },
  targetItem: { alignItems: "center", flex: 1 },
  targetValue: { fontSize: FONT.h3, fontWeight: "900" },
  targetUnit: { color: "#8FA3C8", fontSize: FONT.tiny, fontWeight: "700", marginTop: 2, textTransform: "uppercase" },

  includedLabel: { color: C.text, fontSize: FONT.h3, fontWeight: "800", marginBottom: SPACING.md },
  mealsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  mealPill: {
    flexDirection: "row", alignItems: "center", borderWidth: 1.5,
    borderRadius: RADIUS.pill, paddingVertical: 10, paddingHorizontal: 16, gap: 8,
  },
  mealText: { fontSize: FONT.small, fontWeight: "800" },

  loadingWrap: { alignItems: "center", marginTop: 40, gap: SPACING.lg },
  loadingRing: {
    width: 180, height: 180, borderRadius: 90, backgroundColor: C.card,
    borderWidth: 2, borderColor: C.border, alignItems: "center", justifyContent: "center",
  },
  loadingText: { color: C.sub, fontSize: FONT.body, fontWeight: "700" },

  coachCard: {
    borderRadius: RADIUS.lg, padding: SPACING.xl, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: C.borderGlow,
  },
  coachHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.md },
  coachBadge: { color: "#7FA8FF", fontSize: FONT.tiny, fontWeight: "900", letterSpacing: 2 },
  coachDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
  coachText: { color: "#FFFFFF", fontSize: FONT.body, fontWeight: "600", lineHeight: 24, fontStyle: "italic" },

  planText: { color: C.text, fontSize: FONT.body, fontWeight: "600", lineHeight: 28 },

  introCard: { marginBottom: SPACING.lg },
  introTitleRow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: SPACING.sm },
  introTitle: { color: C.text, fontSize: FONT.h3, fontWeight: "900" },
  introText: { color: C.sub, fontSize: FONT.body, fontWeight: "600", lineHeight: 22 },

  mealCard: { marginBottom: SPACING.md },
  mealHead: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  mealIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  mealTitle: { flex: 1, fontSize: FONT.h3, fontWeight: "900" },
  kcalBadge: { borderWidth: 1.5, borderRadius: RADIUS.pill, paddingVertical: 5, paddingHorizontal: 12 },
  kcalText: { fontSize: FONT.small, fontWeight: "900" },
  mealBody: { color: C.text, fontSize: FONT.body, fontWeight: "600", lineHeight: 24, marginTop: SPACING.md },

  tipsCard: { marginBottom: SPACING.lg },
  tipsTitleRow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: SPACING.md },
  tipsTitle: { color: C.text, fontSize: FONT.h3, fontWeight: "900" },
  tipRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.sm, alignItems: "flex-start" },
  tipText: { flex: 1, color: C.sub, fontSize: FONT.body, fontWeight: "600", lineHeight: 22 },
});
