import { useState } from "react";
import { View, Text, TextInput, StyleSheet, Alert, ScrollView, Pressable, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { api } from "@/lib/api";
import { Screen, DuoButton, TopBar, Entrance, IconName } from "@/lib/ui";
import { Mascot } from "@/lib/mascot";
import { C, RADIUS, SPACING, FONT } from "@/lib/theme";

// One-tap common workouts — text is sent to the AI like typed input.
const QUICK: { icon: IconName; text: string }[] = [
  { icon: "walk", text: "walked 30 minutes" },
  { icon: "flash", text: "ran 30 minutes" },
  { icon: "barbell", text: "weight lifting 60 minutes" },
  { icon: "bicycle", text: "cycled 45 minutes" },
  { icon: "football", text: "played football 60 minutes" },
  { icon: "water", text: "swam 30 minutes" },
];

export default function LogExercise() {
  const router = useRouter();
  const { lang } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (payload?: string) => {
    const q = (payload ?? text).trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    try {
      const out = await api.logExercise(q);
      const r = out.result;
      Alert.alert(
        `${r.activity}`,
        `⏱️ ${r.minutes} min\n🔥 ${Math.round(r.calories_burned)} kcal ${t(lang, "burned")}` +
        (r.coach_message ? `\n\n💬 ${r.coach_message}` : ""),
        [{ text: "OK", onPress: () => router.back() }]
      );
    } catch {
      Alert.alert("⚠️", "Couldn't log this workout. Try again.");
    } finally { setBusy(false); }
  };

  return (
    <Screen edges={["top"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <TopBar progress={1} onBack={() => router.back()} />
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Entrance delay={0}>
            <View style={s.heroRow}>
              <Mascot pose="run" size={90} />
              <View style={{ flex: 1 }}>
                <View style={s.titleRow}>
                  <Ionicons name="fitness" size={22} color={C.green} />
                  <Text style={s.title}>{t(lang, "exercise_title")}</Text>
                </View>
                <Text style={s.sub}>{t(lang, "exercise_sub")}</Text>
              </View>
            </View>
          </Entrance>

          <Entrance delay={80}>
            <TextInput
              style={s.input}
              placeholder={t(lang, "exercise_ph")}
              placeholderTextColor={C.faint}
              value={text}
              onChangeText={setText}
              returnKeyType="send"
              onSubmitEditing={() => submit()}
            />
            <DuoButton label={t(lang, "log_it")} icon="flame" color="green" loading={busy} disabled={text.trim().length < 3} onPress={() => submit()} />
          </Entrance>

          <Entrance delay={160}>
            <Text style={s.quickLabel}>{t(lang, "quick_picks")}</Text>
            <View style={s.quickGrid}>
              {QUICK.map((q, i) => (
                <Pressable key={i} style={s.quick} disabled={busy} onPress={() => { setText(q.text); submit(q.text); }}>
                  <Ionicons name={q.icon} size={18} color={C.green} />
                  <Text style={s.quickText}>{q.text}</Text>
                </Pressable>
              ))}
            </View>
          </Entrance>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: 40 },
  heroRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md, marginBottom: SPACING.lg },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: C.text, fontSize: FONT.h2, fontWeight: "900", letterSpacing: -0.5, flexShrink: 1 },
  sub: { color: C.sub, fontSize: FONT.small, fontWeight: "600", marginTop: 6, lineHeight: 20 },
  input: {
    backgroundColor: C.bgSoft, color: C.text, borderRadius: RADIUS.md, padding: 16,
    fontSize: FONT.h3, fontWeight: "700", borderWidth: 2, borderColor: C.border,
    marginBottom: SPACING.sm,
  },
  quickLabel: {
    color: C.sub, fontSize: FONT.small, fontWeight: "900", textTransform: "uppercase",
    letterSpacing: 1, marginTop: SPACING.xl, marginBottom: SPACING.md,
  },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  quick: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: C.card, borderWidth: 1.5, borderColor: C.border,
    borderRadius: RADIUS.pill, paddingVertical: 10, paddingHorizontal: 14,
  },
  quickText: { color: C.text, fontSize: FONT.small, fontWeight: "700" },
});
