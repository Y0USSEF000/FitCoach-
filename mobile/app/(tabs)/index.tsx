import { useCallback, useState, useRef, useEffect } from "react";
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, RefreshControl, Alert, Animated, Pressable, Dimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { api, Targets, DayLog } from "@/lib/api";
import { Card, MacroBar, Ring, Stat, Screen, GradientBanner, Entrance, LogButton, DuoButton } from "@/lib/ui";
import { Mascot } from "@/lib/mascot";
import { macroColors, macroGlows, C, SPACING, FONT, RADIUS, glow } from "@/lib/theme";
import { nudgeIfNotEaten } from "@/lib/notifications";

// Local date key (yyyy-MM-dd) — NOT toISOString(), which is UTC and can be
// a different day than the user's, breaking the streak around midnight.
function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function computeStreak(days: Record<string, any>): number {
  let streak = 0;
  const d = new Date();
  if (!days[dayKey(d)]?.meals?.length) d.setDate(d.getDate() - 1);
  while (days[dayKey(d)]?.meals?.length) { streak++; d.setDate(d.getDate() - 1); }
  return streak;
}

const GLASS_ML = 250;
const WATER_GOAL = 2000;

// ── Wolf Level (XP) — Duolingo-style gamification ──────────
// Meals = 20 XP · workouts = 30 XP · glass of water = 5 XP · completed day = 50 XP.
function computeXp(days: Record<string, any>, targetCal: number): number {
  let xp = 0;
  for (const d of Object.values(days) as any[]) {
    xp += (d?.meals?.length ?? 0) * 20;
    xp += (d?.exercises?.length ?? 0) * 30;
    xp += Math.min(Math.floor((d?.waterMl ?? 0) / GLASS_ML), 8) * 5;
    if (targetCal > 0 && (d?.calories ?? 0) >= targetCal) xp += 50;
  }
  return xp;
}

const RANKS: { icon: React.ComponentProps<typeof Ionicons>["name"]; name: string }[] = [
  { icon: "paw", name: "PUP" },
  { icon: "footsteps", name: "YOUNG WOLF" },
  { icon: "locate", name: "HUNTER" },
  { icon: "flash", name: "BETA WOLF" },
  { icon: "trophy", name: "ALPHA WOLF" },
  { icon: "flame", name: "LEGEND" },
];

function levelInfo(xp: number) {
  let level = 1, need = 100, rest = xp;
  while (rest >= need) { rest -= need; level++; need = 100 + (level - 1) * 50; }
  const rank = RANKS[Math.min(Math.floor((level - 1) / 2), RANKS.length - 1)];
  return { level, rank, cur: rest, need };
}

// ── Celebration: confetti + trophy when the daily goal is reached ──
const CONFETTI_COLORS = ["#4A7DFF", "#22d3a5", "#fbbf24", "#38bdf8", "#f43f5e", "#fb923c"];

function ConfettiPiece({ x, delay, color, size }: { x: number; delay: number; color: string; size: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration: 2400 + (delay % 1100), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);
  const H = Dimensions.get("window").height;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-60, H + 60] });
  const translateX = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 34, -22] });
  const rotate = anim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "720deg"] });
  return (
    <Animated.View style={{ position: "absolute", left: x, top: 0, transform: [{ translateY }, { translateX }, { rotate }] }}>
      <View style={{ width: size, height: size * 0.55, borderRadius: 2, backgroundColor: color }} />
    </Animated.View>
  );
}

function Celebration({ lang, onClose }: { lang: any; onClose: () => void }) {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, tension: 90, friction: 8 }).start();
  }, []);
  const W = Dimensions.get("window").width;
  const pieces = Array.from({ length: 22 }, (_, i) => ({
    x: (i * 61) % Math.max(W - 20, 300),
    delay: (i * 210) % 1500,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    size: 9 + (i % 3) * 4,
  }));
  return (
    <View style={s.celebrateWrap}>
      {pieces.map((p, i) => <ConfettiPiece key={i} {...p} />)}
      <Animated.View style={[s.celebrateCard, { transform: [{ scale: pop }] }]}>
        <View style={s.trophyRing}>
          <Ionicons name="trophy" size={54} color="#fbbf24" />
        </View>
        <Text style={s.celebrateTitle}>{t(lang, "day_complete")}</Text>
        <Text style={s.celebrateSub}>{t(lang, "day_complete_sub")}</Text>
        <View style={s.xpBadge}>
          <Ionicons name="flash" size={16} color="#fbbf24" />
          <Text style={s.xpBadgeText}>+50 XP</Text>
        </View>
        <DuoButton label={t(lang, "awesome")} icon="checkmark" onPress={onClose} style={{ alignSelf: "stretch" }} />
      </Animated.View>
    </View>
  );
}

// Streak flame that pulses while a streak is alive.
function FlameStat({ streak, label }: { streak: number; label: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (streak <= 0) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.3, duration: 650, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [streak > 0]);
  return (
    <View style={s.hstat}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name="flame" size={18} color={streak > 0 ? "#fbbf24" : "#fff"} />
      </Animated.View>
      <Text style={s.hstatValue}>{streak}</Text>
      <Text style={s.hstatLabel}>{label}</Text>
    </View>
  );
}

// A water glass that "pops" with a spring when it gets filled.
function Glass({ filled, onPress, size = 30 }: { filled: boolean; onPress: () => void; size?: number }) {
  const scale = useRef(new Animated.Value(1)).current;
  const wasFilled = useRef(filled);
  useEffect(() => {
    if (filled && !wasFilled.current) {
      Animated.sequence([
        Animated.spring(scale, { toValue: 1.35, useNativeDriver: true, tension: 300, friction: 5 }),
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 200, friction: 7 }),
      ]).start();
    }
    wasFilled.current = filled;
  }, [filled]);
  return (
    <Pressable onPress={onPress} hitSlop={6} style={s.glass}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={filled ? "water" : "water-outline"} size={size} color={filled ? C.blue : C.faint} />
      </Animated.View>
    </Pressable>
  );
}

// Round quick-action button with a label (top of the dashboard).
function ActionCircle({
  icon, label, color = C.primary, primary, loading, onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"]; label: string;
  color?: string; primary?: boolean; loading?: boolean; onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const anim = (to: number) => Animated.spring(scale, { toValue: to, useNativeDriver: true, tension: 300, friction: 7 }).start();
  return (
    <Pressable onPressIn={() => anim(0.9)} onPressOut={() => anim(1)} onPress={onPress} disabled={loading} style={s.action}>
      <Animated.View style={{ transform: [{ scale }] }}>
        {primary ? (
          <LinearGradient colors={["#7FA8FF", "#4A7DFF", "#2F6BFF"]} style={[s.actionCircle, s.actionPrimary]}>
            {loading ? <ActivityIndicator color="#fff" /> : <Ionicons name={icon} size={26} color="#fff" />}
          </LinearGradient>
        ) : (
          <View style={[s.actionCircle, { backgroundColor: `${color}1c`, borderColor: `${color}50` }]}>
            <Ionicons name={icon} size={24} color={color} />
          </View>
        )}
      </Animated.View>
      <Text style={s.actionLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// Compact macro row (icon + numbers + thin progress track).
function MacroMini({
  icon, label, eaten, target, color,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"]; label: string;
  eaten: number; target: number; color: string;
}) {
  const pct = Math.min(eaten / Math.max(target, 1), 1);
  return (
    <View style={s.mm}>
      <View style={s.mmHead}>
        <Ionicons name={icon} size={13} color={color} />
        <Text style={s.mmLabel} numberOfLines={1}>{label}</Text>
        <Text style={s.mmVal}>
          <Text style={{ color, fontWeight: "900" }}>{Math.round(eaten)}</Text>
          {`/${Math.round(target)}g`}
        </Text>
      </View>
      <View style={s.mmTrack}>
        <View style={[s.mmFill, { width: `${pct * 100}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function HeaderStat({ icon, value, label }: { icon: any; value?: string; label: string }) {
  return (
    <View style={s.hstat}>
      <Ionicons name={icon} size={18} color="#fff" />
      {value ? <Text style={s.hstatValue}>{value}</Text> : null}
      <Text style={s.hstatLabel}>{label}</Text>
    </View>
  );
}

export default function Dashboard() {
  const { lang } = useApp();
  const router = useRouter();
  const [targets, setTargets] = useState<Targets | null>(null);
  const [today, setToday] = useState<DayLog | null>(null);
  const [bmi, setBmi] = useState<number | null>(null);
  const [bmiCat, setBmiCat] = useState("");
  const [streak, setStreak] = useState(0);
  const [totalMeals, setTotalMeals] = useState(0);
  const [name, setName] = useState("");
  const [xp, setXp] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [founder, setFounder] = useState(false);
  const [waterBusy, setWaterBusy] = useState(false);
  const [rewardClaimed, setRewardClaimed] = useState(true);
  const [showCelebration, setShowCelebration] = useState(false);

  const load = async () => {
    try {
      const me = await api.me();
      if (me?.user) {
        setTargets(me.user.targets);
        setToday(me.today);
        setBmi(me.bmi);
        setBmiCat(me.bmiCategory ?? "");
        const days = me.user.days ?? {};
        setStreak(computeStreak(days));
        setFounder(!!me.user?.isFounder);
        setName((me.user.name ?? "").split(" ")[0]);
        setTotalMeals(Object.values(days).reduce((n: number, d: any) => n + (d.meals?.length ?? 0), 0));
        nudgeIfNotEaten(lang, me.today?.meals?.length ?? 0);

        // XP = logged activity + daily gifts claimed on this phone.
        const targetCal = me.user.targets?.calories ?? 0;
        const giftCount = parseInt((await AsyncStorage.getItem("rewardCount")) ?? "0", 10) || 0;
        setXp(computeXp(days, targetCal) + giftCount * 15);

        // Daily gift: claimable once per day.
        const todayK = dayKey(new Date());
        setRewardClaimed((await AsyncStorage.getItem(`reward:${todayK}`)) != null);

        // Calorie goal reached → celebrate (once per day).
        if (targetCal > 0 && (me.today?.calories ?? 0) >= targetCal) {
          const done = await AsyncStorage.getItem(`celebrated:${todayK}`);
          if (!done) setShowCelebration(true);
        }
      }
    } catch {}
    setLoading(false);
  };
  useFocusEffect(useCallback(() => { load(); }, []));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const claimReward = async () => {
    if (rewardClaimed) return;
    setRewardClaimed(true);
    const todayK = dayKey(new Date());
    await AsyncStorage.setItem(`reward:${todayK}`, "1");
    const count = (parseInt((await AsyncStorage.getItem("rewardCount")) ?? "0", 10) || 0) + 1;
    await AsyncStorage.setItem("rewardCount", String(count));
    setXp((x) => x + 15);
    Alert.alert("🎁", t(lang, "claimed_msg"));
  };

  const closeCelebration = async () => {
    setShowCelebration(false);
    await AsyncStorage.setItem(`celebrated:${dayKey(new Date())}`, "1");
  };

  // Tap glass i → fill up to (i+1) glasses; tap the last filled one to remove it.
  const setGlasses = async (i: number) => {
    if (!today || waterBusy) return;
    const current = today.waterMl ?? 0;
    let target = (i + 1) * GLASS_ML;
    if (target === current) target = i * GLASS_ML;
    const delta = target - current;
    if (delta === 0) return;
    setWaterBusy(true);
    // Optimistic update — instant feedback.
    setToday({ ...today, waterMl: Math.max(current + delta, 0) });
    try {
      const out = await api.addWater(delta);
      setToday((t) => t ? { ...t, waterMl: out.waterMl } : t);
    } catch {
      setToday((t) => t ? { ...t, waterMl: current } : t);
    } finally { setWaterBusy(false); }
  };

  const logMeal = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    const asset = perm.granted
      ? (await ImagePicker.launchCameraAsync({ quality: 0.7, mediaTypes: ['images'], allowsEditing: false }))
      : (await ImagePicker.launchImageLibraryAsync({ quality: 0.7, mediaTypes: ['images'] }));
    if (asset.canceled) return;
    setAnalyzing(true);
    try {
      const photo = asset.assets[0];
      const mimeType = photo.mimeType ?? "image/jpeg";
      const out = await api.analyze(photo.uri, mimeType);
      const m = out.meal;
      const r = out.result;
      const extras = [
        r.fiber > 0 ? `🌾 Fiber: ${r.fiber}g` : null,
        r.sugar > 0 ? `🍬 Sugar: ${r.sugar}g` : null,
        r.sodium > 0 ? `🧂 Sodium: ${r.sodium}mg` : null,
        r.ingredients_detected ? `\n🔍 ${r.ingredients_detected}` : null,
      ].filter(Boolean).join("   ");
      const body =
        `~${m.estimatedGrams}g\n\n` +
        `🔥 ${Math.round(m.calories)} kcal\n` +
        `🥩 ${m.protein}g protein   🍚 ${m.carbs}g carbs   🥑 ${m.fat}g fat\n` +
        (extras ? `${extras}\n` : "") +
        (r.coach_message ? `\n💬 ${r.coach_message}` : "");
      Alert.alert(`🍽️  ${m.food}`, body);
      await load();
    } catch (err: any) {
      const detail = err?.message ?? "";
      const msg = detail.includes("404") || detail.includes("no_profile")
        ? "Please complete your profile first."
        : detail && !detail.match(/^\d+$/)
          ? detail
          : t(lang, "analyze_error" as any) || "Could not analyze this photo. Please try again.";
      Alert.alert("⚠️", msg);
    } finally { setAnalyzing(false); }
  };

  if (loading) return (
    <View style={s.center}>
      <ActivityIndicator color={C.primary} size="large" />
    </View>
  );
  if (!targets || !today) return (
    <View style={s.center}>
      <Text style={{ color: C.sub, fontSize: FONT.body, fontWeight: "700" }}>No profile found.</Text>
    </View>
  );

  // Exercise gives calories back: budget = target − eaten + burned (like MyFitnessPal).
  const burned = today.burned ?? 0;
  const calLeft = Math.max(targets.calories - today.calories + burned, 0);
  const calPct = today.calories / Math.max(targets.calories + burned, 1);
  const overBudget = today.calories > targets.calories + burned;
  const waterMl = today.waterMl ?? 0;
  const glasses = Math.round(WATER_GOAL / GLASS_ML);

  const hour = new Date().getHours();
  const greetKey = hour < 12 ? "good_morning" : hour < 18 ? "good_afternoon" : "good_evening";
  const dateLine = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const lv = levelInfo(xp);
  const xpPct = Math.round((lv.cur / lv.need) * 100);
  const dailyTip = t(lang, `tip_${(new Date().getDate() % 3) + 1}`);
  const bmiColor = bmiCat === "Normal weight" ? C.green
    : bmiCat === "Underweight" ? C.blue
    : bmiCat === "Overweight" ? C.yellow : C.red;

  return (
    <Screen edges={["top"]}>
      <ScrollView
        contentContainerStyle={s.wrap}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        {/* ── Top bar: mascot avatar + greeting + streak + daily gift ── */}
        <Entrance delay={0}>
          <View style={s.topRow}>
            <View style={s.avatarRing}>
              <Mascot pose="flex" size={44} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.dateLine2}>{dateLine}</Text>
              <View style={s.helloRow}>
                <Text style={s.helloName2} numberOfLines={1}>
                  {t(lang, greetKey)}{name ? `, ${name}` : ""}
                </Text>
                {founder && <Ionicons name="star" size={14} color="#fbbf24" />}
              </View>
            </View>
            <View style={s.streakChip}>
              <Ionicons name="flame" size={15} color={streak > 0 ? "#fbbf24" : C.faint} />
              <Text style={s.streakNum}>{streak}</Text>
            </View>
            <Pressable style={s.iconBtn} onPress={claimReward} hitSlop={6}>
              <Ionicons name="gift" size={19} color={rewardClaimed ? C.faint : "#fbbf24"} />
              {!rewardClaimed && <View style={s.giftDot} />}
            </Pressable>
          </View>
        </Entrance>

        {/* ── Quick actions — everything important one tap away ── */}
        <Entrance delay={60}>
          <View style={s.actionsRow}>
            <ActionCircle primary icon="camera" label={t(lang, "log_meal")} loading={analyzing} onPress={logMeal} />
            <ActionCircle icon="search" label="Search" color={C.blue} onPress={() => router.push("/search-food")} />
            <ActionCircle icon="barcode" label="Scan" color="#f472b6" onPress={() => router.push("/scan-barcode")} />
            <ActionCircle icon="fitness" label={t(lang, "exercise")} color={C.green} onPress={() => router.push("/log-exercise")} />
          </View>
        </Entrance>

        {/* ── Today hero: calorie ring + compact macro tracks ── */}
        <Entrance delay={120}>
          <Card style={s.heroCard}>
            <View style={s.heroRow}>
              <Ring
                progress={calPct}
                color={overBudget ? C.red : macroColors.calories}
                countValue={Math.round(calLeft)}
                label={t(lang, "kcal_left")}
                size={158}
                stroke={16}
              />
              <View style={s.macroCol}>
                <MacroMini icon="fish" label={t(lang, "protein")} eaten={today.protein} target={targets.protein} color={macroColors.protein} />
                <MacroMini icon="nutrition" label={t(lang, "carbs")} eaten={today.carbs} target={targets.carbs} color={macroColors.carbs} />
                <MacroMini icon="egg" label={t(lang, "fat")} eaten={today.fat} target={targets.fat} color={macroColors.fat} />
              </View>
            </View>
            <View style={s.heroFoot}>
              <Text style={s.heroFootText}>
                {Math.round(today.calories)} / {targets.calories} {t(lang, "eaten")} · {Math.min(Math.round(calPct * 100), 999)}%
              </Text>
              {burned > 0 && (
                <View style={s.burnedBadge}>
                  <Ionicons name="flame" size={13} color={C.orange} />
                  <Text style={s.burnedText}>+{Math.round(burned)}</Text>
                </View>
              )}
            </View>
          </Card>
        </Entrance>

        {/* ── Wolf level ── */}
        <Entrance delay={170}>
          <Card style={s.xpCard}>
            <View style={s.xpIconWrap}>
              <Ionicons name={lv.rank.icon} size={22} color="#fbbf24" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={s.xpRow}>
                <Text style={s.xpRank2}>{lv.rank.name} · {t(lang, "level")} {lv.level}</Text>
                <Text style={s.xpText2}>{lv.cur}/{lv.need} {t(lang, "xp")}</Text>
              </View>
              <View style={s.xpTrack2}>
                <LinearGradient
                  colors={["#fbbf24", "#f59e0b"]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                  style={[s.xpFill, { width: `${Math.max(xpPct, 3)}%` }]}
                />
              </View>
              <Text style={s.xpSub}>{totalMeals} {t(lang, "logged")}</Text>
            </View>
            <Pressable onPress={() => router.push("/progress")} style={s.progressBtn} hitSlop={6}>
              <Ionicons name="stats-chart" size={18} color={C.primary} />
            </Pressable>
          </Card>
        </Entrance>

        {/* ── Fang's tip of the day ── */}
        <Entrance delay={190}>
          <Card accent={C.primary}>
            <View style={s.tipRow}>
              <View style={s.tipMascot}>
                <Mascot pose="eat" size={58} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={s.tipTitleRow}>
                  <Ionicons name="chatbubble" size={12} color={C.primary} />
                  <Text style={s.tipTitle}>{t(lang, "fang_says")}</Text>
                </View>
                <Text style={s.tipText}>{dailyTip}</Text>
              </View>
            </View>
          </Card>
        </Entrance>

        {/* ── Water + BMI side by side ── */}
        <Entrance delay={220}>
          <View style={s.halfRow}>
            <Card style={s.halfCard}>
              <View style={s.halfHead}>
                <Ionicons name="water" size={16} color={C.blue} />
                <Text style={s.halfTitle}>{t(lang, "water")}</Text>
              </View>
              <Text style={s.waterBig}>
                {Math.round(waterMl)}
                <Text style={s.waterUnit}> /{WATER_GOAL}ml</Text>
              </Text>
              <View style={s.glassGrid}>
                {Array.from({ length: glasses }).map((_, i) => (
                  <Glass key={i} size={24} filled={waterMl >= (i + 1) * GLASS_ML} onPress={() => setGlasses(i)} />
                ))}
              </View>
            </Card>
            {bmi != null && (
              <Card style={s.halfCard}>
                <View style={s.halfHead}>
                  <Ionicons name="body" size={16} color={bmiColor} />
                  <Text style={s.halfTitle}>{t(lang, "bmi")}</Text>
                </View>
                <Text style={[s.bmiBig, { color: bmiColor }]}>{bmi}</Text>
                <Text style={[s.bmiCat2, { color: bmiColor }]} numberOfLines={2}>{bmiCat}</Text>
              </Card>
            )}
          </View>
        </Entrance>
      </ScrollView>

      {showCelebration && <Celebration lang={lang} onClose={closeCelebration} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  wrap: { padding: SPACING.lg, paddingBottom: 120 },

  // ── New layout: top bar ──
  topRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md, marginBottom: SPACING.lg, marginTop: SPACING.xs },
  avatarRing: {
    width: 52, height: 52, borderRadius: 26, overflow: "hidden",
    backgroundColor: C.primarySoft, borderWidth: 2, borderColor: C.primary,
    alignItems: "center", justifyContent: "center",
  },
  dateLine2: { color: C.faint, fontSize: FONT.tiny, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1 },
  helloName2: { color: C.text, fontSize: FONT.h3, fontWeight: "900", letterSpacing: -0.3, flexShrink: 1 },
  streakChip: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "rgba(251,191,36,0.10)", borderWidth: 1, borderColor: "rgba(251,191,36,0.35)",
    borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 6,
  },
  streakNum: { color: "#fbbf24", fontSize: FONT.small, fontWeight: "900" },
  iconBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: C.card, borderWidth: 1.5, borderColor: C.borderStrong,
    alignItems: "center", justifyContent: "center",
  },
  giftDot: {
    position: "absolute", top: 6, right: 7, width: 8, height: 8, borderRadius: 4,
    backgroundColor: C.red, borderWidth: 1.5, borderColor: C.card,
  },

  // ── Quick actions ──
  actionsRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: SPACING.lg },
  action: { alignItems: "center", gap: 6, width: 76 },
  actionCircle: {
    width: 58, height: 58, borderRadius: 29, borderWidth: 1.5, borderColor: "transparent",
    alignItems: "center", justifyContent: "center",
  },
  actionPrimary: {
    shadowColor: C.primary, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7, shadowRadius: 14, elevation: 10,
  },
  actionLabel: { color: C.sub, fontSize: FONT.tiny, fontWeight: "800" },

  // ── Hero card ──
  heroCard: { paddingVertical: SPACING.lg, paddingHorizontal: SPACING.lg },
  heroRow: { flexDirection: "row", alignItems: "center", gap: SPACING.lg },
  macroCol: { flex: 1, gap: SPACING.md },
  mm: {},
  mmHead: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 5 },
  mmLabel: { color: C.text, fontSize: FONT.tiny, fontWeight: "800", flex: 1 },
  mmVal: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700" },
  mmTrack: { height: 6, borderRadius: 3, backgroundColor: C.track, overflow: "hidden" },
  mmFill: { height: 6, borderRadius: 3 },
  heroFoot: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACING.md,
    marginTop: SPACING.md, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: C.border,
  },
  heroFootText: { color: C.sub, fontSize: FONT.tiny, fontWeight: "700" },

  // ── XP card ──
  xpCard: { flexDirection: "row", alignItems: "center", gap: SPACING.md, paddingVertical: SPACING.lg },
  xpIconWrap: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: "rgba(251,191,36,0.10)", borderWidth: 1.5, borderColor: "rgba(251,191,36,0.35)",
    alignItems: "center", justifyContent: "center",
  },
  xpRank2: { color: "#fbbf24", fontSize: FONT.tiny, fontWeight: "900", letterSpacing: 0.8 },
  xpText2: { color: C.faint, fontSize: FONT.tiny, fontWeight: "800" },
  xpTrack2: { height: 8, borderRadius: 4, backgroundColor: C.track, overflow: "hidden", marginTop: 6 },
  xpSub: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700", marginTop: 5 },
  progressBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: C.primarySoft, borderWidth: 1.5, borderColor: C.borderStrong,
    alignItems: "center", justifyContent: "center",
  },

  // ── Half-width cards ──
  halfRow: { flexDirection: "row", gap: SPACING.md },
  halfCard: { flex: 1, padding: SPACING.lg },
  halfHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  halfTitle: { color: C.sub, fontSize: FONT.tiny, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.8 },
  waterBig: { color: C.blue, fontSize: 26, fontWeight: "900", letterSpacing: -1 },
  waterUnit: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700", letterSpacing: 0 },
  glassGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 8 },
  bmiBig: { fontSize: 34, fontWeight: "900", letterSpacing: -1 },
  bmiCat2: { fontSize: FONT.tiny, fontWeight: "800", marginTop: 4 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: C.bg },
  logRow: { flexDirection: "row", gap: SPACING.sm, marginTop: SPACING.xs },

  header: { marginTop: SPACING.xs, paddingVertical: SPACING.xl, paddingHorizontal: SPACING.xl, overflow: "hidden" },
  decoCircle: {
    position: "absolute", width: 200, height: 200, borderRadius: 100,
    backgroundColor: "rgba(255,255,255,0.05)", top: -60, right: -40,
  },
  decoCircle2: {
    position: "absolute", width: 120, height: 120, borderRadius: 60,
    backgroundColor: "rgba(255,255,255,0.04)", bottom: -40, left: -20,
  },

  brand: { color: "rgba(255,255,255,0.55)", fontSize: FONT.h1, fontWeight: "900", letterSpacing: -1 },
  dateLine: { color: "rgba(255,255,255,0.55)", fontSize: FONT.tiny, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1.2 },
  helloRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  helloName: { color: "#fff", fontSize: FONT.h2, fontWeight: "900", letterSpacing: -0.5, flexShrink: 1 },
  greeting: { color: "rgba(255,255,255,0.75)", fontSize: FONT.small, fontWeight: "700", marginTop: 4 },

  xpBlock: { marginTop: SPACING.lg },
  xpRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  xpRankRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  xpRank: { color: "#fbbf24", fontSize: FONT.tiny, fontWeight: "900", letterSpacing: 1.5 },
  xpText: { color: "rgba(255,255,255,0.85)", fontSize: FONT.tiny, fontWeight: "800" },
  xpTrack: {
    height: 10, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.35)",
    overflow: "hidden", borderWidth: 1, borderColor: "rgba(255,255,255,0.15)",
  },
  xpFill: { height: "100%", borderRadius: 999 },

  tipRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  giftRing: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: "rgba(251,191,36,0.12)",
    borderWidth: 1.5, borderColor: "rgba(251,191,36,0.35)",
    alignItems: "center", justifyContent: "center",
  },

  celebrateWrap: {
    ...StyleSheet.absoluteFillObject, zIndex: 50,
    backgroundColor: "rgba(8,5,18,0.92)",
    alignItems: "center", justifyContent: "center", padding: SPACING.xl,
  },
  celebrateCard: {
    backgroundColor: C.card, borderRadius: RADIUS.xl, borderWidth: 1.5, borderColor: "rgba(251,191,36,0.4)",
    padding: SPACING.xxl, alignItems: "center", alignSelf: "stretch",
  },
  trophyRing: {
    width: 110, height: 110, borderRadius: 55,
    backgroundColor: "rgba(251,191,36,0.12)", borderWidth: 2, borderColor: "rgba(251,191,36,0.45)",
    alignItems: "center", justifyContent: "center", marginBottom: SPACING.lg,
  },
  celebrateTitle: { color: "#fbbf24", fontSize: FONT.h2, fontWeight: "900", letterSpacing: 1 },
  celebrateSub: {
    color: C.sub, fontSize: FONT.body, fontWeight: "600", textAlign: "center",
    lineHeight: 23, marginTop: SPACING.md, marginBottom: SPACING.lg,
  },
  xpBadge: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: "rgba(251,191,36,0.14)", borderWidth: 1, borderColor: "rgba(251,191,36,0.4)",
    borderRadius: RADIUS.pill, paddingHorizontal: 18, paddingVertical: 8, marginBottom: SPACING.lg,
  },
  xpBadgeText: { color: "#fbbf24", fontSize: FONT.h3, fontWeight: "900" },
  tipMascot: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: C.primarySoft,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
  },
  tipTitleRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4 },
  tipTitle: { color: C.primary, fontSize: FONT.tiny, fontWeight: "900", textTransform: "uppercase", letterSpacing: 1 },
  tipText: { color: C.text, fontSize: FONT.small, fontWeight: "600", lineHeight: 20 },
  statBar: {
    flexDirection: "row", alignItems: "center", marginTop: SPACING.lg,
    backgroundColor: "rgba(255,255,255,0.12)", borderRadius: RADIUS.lg,
    paddingVertical: SPACING.md, borderWidth: 1, borderColor: "rgba(255,255,255,0.18)",
  },
  hstat: { flex: 1, alignItems: "center", gap: 2 },
  hstatValue: { color: "#fff", fontSize: FONT.h3, fontWeight: "900" },
  hstatLabel: { color: "rgba(255,255,255,0.8)", fontSize: FONT.tiny, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.5 },
  hstatSep: { width: 1, height: 34, backgroundColor: "rgba(255,255,255,0.2)" },

  ringCard: { alignItems: "center", paddingVertical: SPACING.xxl },
  burnedBadge: {
    flexDirection: "row", alignItems: "center", gap: 6, marginTop: SPACING.md,
    backgroundColor: `${C.orange}15`, borderWidth: 1, borderColor: `${C.orange}40`,
    borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 6,
  },
  burnedText: { color: C.orange, fontSize: FONT.small, fontWeight: "900" },

  waterHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SPACING.md },
  waterTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  waterTitle: { color: C.text, fontSize: FONT.h3, fontWeight: "900" },
  waterAmount: { color: C.sub, fontSize: FONT.small, fontWeight: "700" },
  glassRow: { flexDirection: "row", justifyContent: "space-between" },
  glass: { padding: 2 },
  statsRow: { flexDirection: "row", alignItems: "center", marginTop: SPACING.xl, alignSelf: "stretch" },
  divider: { width: 1, height: 40, backgroundColor: C.border },

  bmiCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: SPACING.lg },
  bmiLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  bmiLabel: { color: C.faint, fontSize: FONT.tiny, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1 },
  bmiCat: { fontSize: FONT.h3, fontWeight: "900", marginTop: 4 },
  bmiValueBadge: {
    borderWidth: 1.5, borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
  },
  bmiValue: { fontSize: 40, fontWeight: "900", letterSpacing: -1 },
});
