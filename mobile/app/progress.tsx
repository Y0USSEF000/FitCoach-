import { useCallback, useState } from "react";
import { View, Text, TextInput, StyleSheet, ScrollView, Alert, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Polyline, Circle } from "react-native-svg";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { api, HistoryDay, Targets } from "@/lib/api";
import { Screen, Card, DuoButton, TopBar, Entrance } from "@/lib/ui";
import { C, RADIUS, SPACING, FONT, macroColors } from "@/lib/theme";

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

export default function Progress() {
  const router = useRouter();
  const { lang } = useApp();
  const [days, setDays] = useState<HistoryDay[] | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [weightLog, setWeightLog] = useState<Record<string, number>>({});
  const [weight, setWeight] = useState(0);
  const [newWeight, setNewWeight] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const out = await api.history(7);
      setDays(out.days);
      setTargets(out.targets);
      setWeightLog(out.weightLog ?? {});
      setWeight(out.weight ?? 0);
    } catch { setDays([]); }
  };
  useFocusEffect(useCallback(() => { load(); }, []));

  const saveWeight = async () => {
    const kg = parseFloat(newWeight.replace(",", "."));
    if (isNaN(kg) || kg < 25 || kg > 400) { Alert.alert("⚠️", t(lang, "weight_ph")); return; }
    setSaving(true);
    try {
      await api.logWeight(kg);
      setNewWeight("");
      Alert.alert("✓", t(lang, "weight_saved"));
      await load();
    } catch {
      Alert.alert("⚠️", "Couldn't save. Try again.");
    } finally { setSaving(false); }
  };

  // ── Weight curve data (sorted by date) ──
  const wEntries = Object.entries(weightLog).sort((a, b) => a[0].localeCompare(b[0]));
  const maxCal = Math.max(targets?.calories ?? 0, ...(days ?? []).map((d) => d.calories), 1);

  return (
    <Screen edges={["top"]}>
      <TopBar progress={1} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        <Entrance delay={0}>
          <View style={s.titleRow}>
            <Ionicons name="stats-chart" size={22} color={C.primary} />
            <Text style={s.title}>{t(lang, "progress")}</Text>
          </View>
        </Entrance>

        {!days ? (
          <ActivityIndicator color={C.primary} size="large" style={{ marginTop: 60 }} />
        ) : (
          <>
            {/* ── 7-day calories ── */}
            <Entrance delay={60}>
              <Card accent={macroColors.calories}>
                <View style={s.cardHead}>
                  <Ionicons name="flame" size={18} color={macroColors.calories} />
                  <Text style={s.cardTitle}>{t(lang, "last_7_days")}</Text>
                  {targets && (
                    <View style={s.hintRow}>
                      <Ionicons name="flag" size={12} color={C.sub} />
                      <Text style={s.cardHint}>{targets.calories} {t(lang, "kcal_day")}</Text>
                    </View>
                  )}
                </View>
                <View style={s.chart}>
                  {days.map((d, i) => {
                    const pct = Math.max(d.calories / maxCal, 0.02);
                    const over = targets != null && d.calories > targets.calories * 1.1;
                    const day = new Date(`${d.date}T12:00:00`);
                    return (
                      <View key={i} style={s.col}>
                        <Text style={s.colVal}>{d.calories > 0 ? Math.round(d.calories) : ""}</Text>
                        <View style={s.colTrack}>
                          <View style={[s.colFill, {
                            height: `${Math.round(pct * 100)}%`,
                            backgroundColor: over ? C.red : d.calories > 0 ? C.green : C.track,
                          }]} />
                        </View>
                        <Text style={[s.colDay, i === days.length - 1 && { color: C.primary }]}>
                          {DAY_LETTERS[day.getDay()]}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </Card>
            </Entrance>

            {/* ── 7-day water ── */}
            <Entrance delay={120}>
              <Card accent={C.blue}>
                <View style={s.cardHead}>
                  <Ionicons name="water" size={18} color={C.blue} />
                  <Text style={s.cardTitle}>{t(lang, "water")}</Text>
                </View>
                <View style={s.waterRow}>
                  {days.map((d, i) => {
                    const cups = Math.min(Math.round((d.waterMl ?? 0) / 250), 8);
                    const day = new Date(`${d.date}T12:00:00`);
                    return (
                      <View key={i} style={s.col}>
                        <Text style={[s.colVal, { color: C.blue }]}>{cups > 0 ? cups : ""}</Text>
                        <Ionicons
                          name={cups > 0 ? "water" : "water-outline"}
                          size={22}
                          color={cups > 0 ? C.blue : C.faint}
                        />
                        <Text style={s.colDay}>{DAY_LETTERS[day.getDay()]}</Text>
                      </View>
                    );
                  })}
                </View>
              </Card>
            </Entrance>

            {/* ── Weight ── */}
            <Entrance delay={180}>
              <Card accent={C.green}>
                <View style={s.cardHead}>
                  <Ionicons name="scale" size={18} color={C.green} />
                  <Text style={s.cardTitle}>{t(lang, "weight_title")}</Text>
                  {weight > 0 && <Text style={s.cardHint}>{weight} kg</Text>}
                </View>

                {wEntries.length >= 2 ? (
                  <WeightChart entries={wEntries} />
                ) : (
                  <Text style={s.weightHint}>{t(lang, "weight_hint")}</Text>
                )}

                <View style={s.weightRow}>
                  <TextInput
                    style={s.weightInput}
                    placeholder={t(lang, "weight_ph")}
                    placeholderTextColor={C.faint}
                    keyboardType="decimal-pad"
                    value={newWeight}
                    onChangeText={setNewWeight}
                  />
                  <DuoButton
                    label={t(lang, "save_weight")} color="green" loading={saving}
                    disabled={!newWeight.trim()} onPress={saveWeight}
                    style={{ flex: 1 }}
                  />
                </View>
              </Card>
            </Entrance>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

// Simple SVG line chart of the weight history (last 30 points).
function WeightChart({ entries }: { entries: [string, number][] }) {
  const pts = entries.slice(-30);
  const W = 300, H = 120, PAD = 14;
  const vals = pts.map(([, v]) => v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = Math.max(max - min, 1);
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / Math.max(pts.length - 1, 1);
  const y = (v: number) => H - PAD - ((v - min) * (H - PAD * 2)) / span;
  const points = pts.map(([, v], i) => `${x(i)},${y(v)}`).join(" ");
  const last = pts[pts.length - 1][1];

  return (
    <View style={{ alignItems: "center", marginVertical: SPACING.md }}>
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
        <Polyline points={points} fill="none" stroke={C.green} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        {pts.map(([, v], i) => (
          <Circle key={i} cx={x(i)} cy={y(v)} r={i === pts.length - 1 ? 5 : 3} fill={i === pts.length - 1 ? C.green : C.card} stroke={C.green} strokeWidth={2} />
        ))}
      </Svg>
      <View style={s2.range}>
        <Text style={s2.rangeText}>{min} kg</Text>
        <Text style={[s2.rangeText, { color: C.green, fontWeight: "900" }]}>{last} kg</Text>
        <Text style={s2.rangeText}>{max} kg</Text>
      </View>
    </View>
  );
}

const s2 = StyleSheet.create({
  range: { flexDirection: "row", justifyContent: "space-between", alignSelf: "stretch", paddingHorizontal: 6 },
  rangeText: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700" },
});

const s = StyleSheet.create({
  body: { paddingHorizontal: SPACING.lg, paddingBottom: 60, paddingTop: SPACING.sm },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.lg },
  title: { color: C.text, fontSize: FONT.h2, fontWeight: "900" },

  cardHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.lg },
  cardTitle: { color: C.text, fontSize: FONT.h3, fontWeight: "900", flex: 1 },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardHint: { color: C.sub, fontSize: FONT.tiny, fontWeight: "800" },

  chart: { flexDirection: "row", height: 160, alignItems: "flex-end" },
  col: { flex: 1, alignItems: "center", gap: 4 },
  colVal: { color: C.sub, fontSize: 9, fontWeight: "800" },
  colTrack: { width: 18, height: 110, borderRadius: 9, backgroundColor: C.track, overflow: "hidden", justifyContent: "flex-end" },
  colFill: { width: "100%", borderRadius: 9 },
  colDay: { color: C.faint, fontSize: FONT.tiny, fontWeight: "800" },

  waterRow: { flexDirection: "row", alignItems: "flex-end" },

  weightHint: { color: C.sub, fontSize: FONT.small, fontWeight: "600", lineHeight: 20, marginBottom: SPACING.md },
  weightRow: { flexDirection: "row", gap: SPACING.sm, alignItems: "center", marginTop: SPACING.sm },
  weightInput: {
    width: 110, backgroundColor: C.bgSoft, color: C.text, borderRadius: RADIUS.md,
    padding: 14, fontSize: FONT.h3, fontWeight: "800", borderWidth: 2, borderColor: C.border,
    textAlign: "center",
  },
});
