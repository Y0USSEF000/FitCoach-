import { useCallback, useState } from "react";
import { View, Text, ScrollView, Switch, Pressable, TextInput, StyleSheet, Alert, Image, Modal, KeyboardAvoidingView, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { LANGUAGES, Lang, t } from "@/lib/i18n";
import { api, NotificationPrefs } from "@/lib/api";
import { DuoButton, Screen, Entrance, IconName } from "@/lib/ui";
import { Mascot } from "@/lib/mascot";
import { C, SPACING, FONT, RADIUS, shadow } from "@/lib/theme";
import { requestPermissions, rescheduleAll } from "@/lib/notifications";

const DEFAULTS: NotificationPrefs = {
  mealReminders: true, waterReminders: true, didYouEatToday: true,
  mealTimes: ["08:00", "13:00", "19:00"], waterIntervalHours: 2,
};

// Turn stored goal / gender keys into a friendly, translated label.
function pretty(lang: Lang, key: string): string {
  if (!key) return "—";
  const tr = t(lang, key as any);
  return tr && tr !== key ? tr : key.charAt(0).toUpperCase() + key.slice(1);
}

export default function Settings() {
  const { lang, setLang, signOut } = useApp();
  const router = useRouter();
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULTS);
  const [me, setMe] = useState<any>(null);
  const [bmi, setBmi] = useState<number | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Draft fields for the edit-profile modal.
  const [form, setForm] = useState({ name: "", height: "", weight: "", age: "", gender: "", goal: "" });

  const load = async () => {
    const p = await api.getNotifications(); if (p) setPrefs(p);
    let serverAvatar = "";
    try {
      const data = await api.me();
      if (data?.user) { setMe(data.user); setBmi(data.bmi ?? null); serverAvatar = data.user.avatar ?? ""; }
    } catch {}
    // Prefer the avatar stored in the DB (follows the account across phones);
    // fall back to the locally-cached one.
    if (serverAvatar) setAvatar(serverAvatar);
    else { try { const a = await AsyncStorage.getItem("avatarUri"); if (a) setAvatar(a); } catch {} }
  };
  useFocusEffect(useCallback(() => { load(); }, []));

  const update = (patch: Partial<NotificationPrefs>) => setPrefs({ ...prefs, ...patch });

  // Pick a profile photo → shrink it to a small square → show instantly, cache
  // locally, and save to the DB so it follows the account onto any other phone.
  const pickAvatar = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true, aspect: [1, 1], quality: 1,
    });
    if (res.canceled) return;
    // Resize to 400px + compress → tiny payload that always uploads cleanly.
    const small = await manipulateAsync(
      res.assets[0].uri,
      [{ resize: { width: 400, height: 400 } }],
      { compress: 0.6, format: SaveFormat.JPEG, base64: true },
    );
    setAvatar(small.uri);
    await AsyncStorage.setItem("avatarUri", small.uri);
    if (small.base64) {
      const dataUri = `data:image/jpeg;base64,${small.base64}`;
      try {
        await api.updateAvatar(dataUri);
        setAvatar(dataUri);
        setMe((m: any) => (m ? { ...m, avatar: dataUri } : m));
      } catch {
        Alert.alert("⚠️", "Photo saved on this phone, but couldn't sync to the server.");
      }
    }
  };

  // Open the edit modal pre-filled with current values.
  const openEdit = () => {
    setForm({
      name: me?.name ?? "",
      height: me?.height ? String(Math.round(me.height)) : "",
      weight: me?.weight ? String(Math.round(me.weight)) : "",
      age: me?.age ? String(me.age) : "",
      gender: me?.gender ?? "",
      goal: me?.goal ?? "",
    });
    setEditing(true);
  };

  const saveProfile = async () => {
    const h = parseFloat(form.height), w = parseFloat(form.weight), a = parseInt(form.age, 10);
    if (form.height && (isNaN(h) || h < 100 || h > 250)) return Alert.alert("⚠️", "Height must be 100–250 cm");
    if (form.weight && (isNaN(w) || w < 30 || w > 300)) return Alert.alert("⚠️", "Weight must be 30–300 kg");
    if (form.age && (isNaN(a) || a < 10 || a > 100)) return Alert.alert("⚠️", "Age must be 10–100");
    setSaving(true);
    try {
      const out = await api.updateProfile({
        name: form.name.trim() || undefined,
        height: form.height ? h : undefined,
        weight: form.weight ? w : undefined,
        age: form.age ? a : undefined,
        gender: form.gender || undefined,
        goal: form.goal || undefined,
      });
      if (out?.user) { setMe(out.user); setBmi(out.bmi ?? null); }
      setEditing(false);
      Alert.alert("✅", t(lang, "save"));
    } catch {
      Alert.alert("⚠️", "Could not save. Is the server connected?");
    } finally { setSaving(false); }
  };

  const save = async () => {
    const ok = await requestPermissions();
    if (!ok) Alert.alert("⚠️", "Enable notifications on a physical device.");
    try { await api.setNotifications(prefs); } catch {}
    await rescheduleAll(lang, prefs);
    Alert.alert("✅", t(lang, "save"));
  };

  const changeLang = async (l: Lang) => { await setLang(l); await rescheduleAll(l, prefs); };

  const logout = () => {
    Alert.alert(t(lang, "log_out"), t(lang, "log_out_confirm"), [
      { text: t(lang, "cancel"), style: "cancel" },
      { text: t(lang, "log_out"), style: "destructive", onPress: async () => { await signOut(); router.replace("/welcome"); } },
    ]);
  };

  const reset = () => {
    Alert.alert(t(lang, "reset"), t(lang, "reset_confirm"), [
      { text: t(lang, "cancel"), style: "cancel" },
      {
        text: t(lang, "reset"), style: "destructive", onPress: async () => {
          try { await api.reset(); } catch {}
          await signOut();
          router.replace("/welcome");
        }
      },
    ]);
  };

  const setMealTime = (i: number, v: string) => {
    const times = [...prefs.mealTimes]; times[i] = v; update({ mealTimes: times });
  };

  const name = me?.name || "MacroWolf User";
  const email = me?.email || "—";

  return (
    <Screen>
      <ScrollView contentContainerStyle={s.wrap} showsVerticalScrollIndicator={false}>

        {/* ── Profile header card ── */}
        <Entrance delay={0}>
          <View style={[s.profileCard, shadow(2)]}>
            <LinearGradient colors={["#16264D", "#0E1B33"]} style={s.profileGrad}>
              <View style={s.profileTop}>
                <Pressable onPress={pickAvatar} style={s.avatarWrap}>
                  {avatar
                    ? <Image source={{ uri: avatar }} style={s.avatarImg} />
                    : <Mascot pose="flex" size={54} />}
                  <View style={s.avatarEdit}>
                    <Ionicons name="camera" size={12} color="#fff" />
                  </View>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text style={s.profileName} numberOfLines={1}>{name}</Text>
                  <Text style={s.profileEmail} numberOfLines={1}>{email}</Text>
                  <View style={s.badgeRow}>
                    {me?.isFounder
                      ? <View style={s.founderBadge}><Ionicons name="star" size={11} color="#F5B50B" /><Text style={s.founderText}>Founder · Premium</Text></View>
                      : <View style={s.founderBadge}><Ionicons name="paw" size={11} color="#7FA8FF" /><Text style={[s.founderText, { color: "#7FA8FF" }]}>Free account</Text></View>}
                  </View>
                </View>
                <Pressable onPress={openEdit} style={s.editBtn} hitSlop={8}>
                  <Ionicons name="create-outline" size={20} color="#fff" />
                </Pressable>
              </View>

              {/* Quick body stats */}
              <View style={s.statGrid}>
                <ProfileStat icon="body" label={t(lang, "bmi")} value={bmi != null ? String(bmi) : "—"} />
                <View style={s.statSep} />
                <ProfileStat icon="scale" label={t(lang, "weight")} value={me?.weight ? `${Math.round(me.weight)}kg` : "—"} />
                <View style={s.statSep} />
                <ProfileStat icon="resize" label={t(lang, "height")} value={me?.height ? `${Math.round(me.height)}cm` : "—"} />
                <View style={s.statSep} />
                <ProfileStat icon="flame" label="Goal" value={me?.targets?.calories ? `${me.targets.calories}` : "—"} />
              </View>
            </LinearGradient>
          </View>
        </Entrance>

        {/* ── Account info menu ── */}
        <Entrance delay={70}>
          <MenuGroup title={t(lang, "account") }>
            <InfoRow icon="person" label={t(lang, "name")} value={name} />
            <InfoRow icon="mail" label="Email" value={email} />
            <InfoRow icon="male-female" label={t(lang, "gender")} value={pretty(lang, me?.gender)} />
            <InfoRow icon="calendar" label={t(lang, "age")} value={me?.age ? `${me.age}` : "—"} />
            <InfoRow icon="flag" label="Goal" value={pretty(lang, me?.goal)} last />
          </MenuGroup>
        </Entrance>

        {/* ── Nutrition targets menu ── */}
        {me?.targets && (
          <Entrance delay={110}>
            <MenuGroup title={t(lang, "daily_targets") }>
              <InfoRow icon="flame" label={t(lang, "calories")} value={`${me.targets.calories} kcal`} color={C.orange} />
              <InfoRow icon="fish" label={t(lang, "protein")} value={`${me.targets.protein} g`} color={C.red} />
              <InfoRow icon="nutrition" label={t(lang, "carbs")} value={`${me.targets.carbs} g`} color={C.blue} />
              <InfoRow icon="egg" label={t(lang, "fat")} value={`${me.targets.fat} g`} color={C.yellow} last />
            </MenuGroup>
          </Entrance>
        )}

        {/* ── Notifications ── */}
        <Entrance delay={150}>
          <MenuGroup title={t(lang, "notifications")}>
            <ToggleRow icon="restaurant" label={t(lang, "meal_reminders")} value={prefs.mealReminders} onChange={(v) => update({ mealReminders: v })} />
            <ToggleRow icon="water" label={t(lang, "water_reminders")} value={prefs.waterReminders} onChange={(v) => update({ waterReminders: v })} />
            <ToggleRow icon="eye" label={t(lang, "did_you_eat")} value={prefs.didYouEatToday} onChange={(v) => update({ didYouEatToday: v })} last />

            {prefs.mealReminders && (
              <View style={s.subBlock}>
                <Text style={s.subLabel}>{t(lang, "meal_times")}</Text>
                <View style={s.timeRow}>
                  {prefs.mealTimes.map((time, i) => (
                    <TextInput
                      key={i} style={s.timeInput} value={time}
                      onChangeText={(v) => setMealTime(i, v)}
                      placeholder="08:00" placeholderTextColor={C.faint}
                    />
                  ))}
                </View>
              </View>
            )}
            {prefs.waterReminders && (
              <View style={s.subBlock}>
                <Text style={s.subLabel}>{t(lang, "water_every")}</Text>
                <TextInput
                  style={[s.timeInput, { width: 90, marginTop: 8 }]}
                  keyboardType="numeric"
                  value={String(prefs.waterIntervalHours)}
                  onChangeText={(v) => update({ waterIntervalHours: parseInt(v || "2", 10) || 2 })}
                />
              </View>
            )}
            <DuoButton label={t(lang, "save")} icon="save" onPress={save} style={{ marginTop: SPACING.md }} />
          </MenuGroup>
        </Entrance>

        {/* ── Language ── */}
        <Entrance delay={190}>
          <MenuGroup title={t(lang, "change_lang")}>
            <View style={s.langGrid}>
              {LANGUAGES.map((l) => {
                const active = lang === l.code;
                return (
                  <Pressable key={l.code} onPress={() => changeLang(l.code)}>
                    <View style={[s.langBtn, active && s.langBtnActive]}>
                      <Text style={[s.langText, active && { color: C.primary, fontWeight: "900" }]}>{l.label}</Text>
                      {active && <View style={s.langCheck}><Ionicons name="checkmark" size={11} color="#fff" /></View>}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </MenuGroup>
        </Entrance>

        {/* ── Actions ── */}
        <Entrance delay={230}>
          <MenuGroup title={t(lang, "more")}>
            <ActionRow icon="heart" color={C.primary} label={t(lang, "support")} onPress={() => router.push("/(tabs)/support")} />
            <ActionRow icon="stats-chart" color={C.blue} label={t(lang, "progress")} onPress={() => router.push("/progress")} />
            <ActionRow icon="log-out" color={C.faint} label={t(lang, "log_out")} onPress={logout} last />
          </MenuGroup>
        </Entrance>

        {/* ── Danger zone ── */}
        <Entrance delay={270}>
          <View style={[s.dangerSection, shadow(1)]}>
            <Text style={s.dangerLabel}>DANGER ZONE</Text>
            <DuoButton color="red" icon="refresh" label={t(lang, "reset")} onPress={reset} />
          </View>
        </Entrance>

        <Text style={s.version}>MacroWolf · v1.0.0</Text>
      </ScrollView>

      {/* ── Edit profile modal ── */}
      <Modal visible={editing} animationType="slide" transparent onRequestClose={() => setEditing(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.modalWrap}>
          <View style={[s.modalCard, shadow(3)]}>
            <View style={s.modalHead}>
              <Text style={s.modalTitle}>{t(lang, "edit_profile")}</Text>
              <Pressable onPress={() => setEditing(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={C.faint} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Field label={t(lang, "name")} value={form.name} onChange={(v) => setForm({ ...form, name: v })} placeholder="Your name" />
              <View style={s.fieldRow}>
                <Field label={`${t(lang, "height")} (cm)`} value={form.height} onChange={(v) => setForm({ ...form, height: v })} keyboardType="numeric" half />
                <Field label={`${t(lang, "weight")} (kg)`} value={form.weight} onChange={(v) => setForm({ ...form, weight: v })} keyboardType="numeric" half />
              </View>
              <Field label={t(lang, "age")} value={form.age} onChange={(v) => setForm({ ...form, age: v })} keyboardType="numeric" />

              <Text style={s.fieldLabel}>{t(lang, "gender")}</Text>
              <View style={s.chipRow}>
                {[{ k: "male", i: "male" as IconName }, { k: "female", i: "female" as IconName }].map((o) => (
                  <Chip key={o.k} icon={o.i} label={t(lang, o.k as any)} active={form.gender === t(lang, o.k as any) || form.gender === o.k}
                    onPress={() => setForm({ ...form, gender: t(lang, o.k as any) })} />
                ))}
              </View>

              <Text style={s.fieldLabel}>Goal</Text>
              <View style={s.chipRow}>
                {[{ k: "lose_fat", i: "flame" as IconName }, { k: "gain_muscle", i: "barbell" as IconName }, { k: "maintain", i: "scale" as IconName }].map((o) => (
                  <Chip key={o.k} icon={o.i} label={t(lang, o.k as any)} active={form.goal === t(lang, o.k as any) || form.goal === o.k}
                    onPress={() => setForm({ ...form, goal: t(lang, o.k as any) })} />
                ))}
              </View>

              <DuoButton label={t(lang, "save")} icon="save" loading={saving} onPress={saveProfile} style={{ marginTop: SPACING.lg }} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}

function Field({ label, value, onChange, placeholder, keyboardType, half }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  keyboardType?: "numeric" | "default"; half?: boolean;
}) {
  return (
    <View style={[{ marginBottom: SPACING.md }, half && { flex: 1 }]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={s.field} value={value} onChangeText={onChange}
        placeholder={placeholder} placeholderTextColor={C.faint} keyboardType={keyboardType ?? "default"}
      />
    </View>
  );
}

function Chip({ icon, label, active, onPress }: { icon: IconName; label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <Ionicons name={icon} size={16} color={active ? C.primary : C.sub} />
      <Text style={[s.chipText, active && { color: C.primary, fontWeight: "900" }]}>{label}</Text>
    </Pressable>
  );
}

// ── Small pieces ──────────────────────────────────────────
function ProfileStat({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={s.pstat}>
      <Ionicons name={icon} size={15} color="#7FA8FF" />
      <Text style={s.pstatValue}>{value}</Text>
      <Text style={s.pstatLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function MenuGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: SPACING.lg }}>
      <Text style={s.groupTitle}>{title.toUpperCase()}</Text>
      <View style={[s.group, shadow(1)]}>{children}</View>
    </View>
  );
}

function InfoRow({ icon, label, value, color = C.sub, last }: { icon: IconName; label: string; value: string; color?: string; last?: boolean }) {
  return (
    <View style={[s.row, last && s.rowLast]}>
      <View style={[s.rowIconWrap, { backgroundColor: `${color}18` }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function ActionRow({ icon, label, color, onPress, last }: { icon: IconName; label: string; color: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, last && s.rowLast, pressed && { backgroundColor: C.bgSoft }]}>
      <View style={[s.rowIconWrap, { backgroundColor: `${color}18` }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <Text style={[s.rowLabel, { flex: 1, fontWeight: "800" }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={C.faint} />
    </Pressable>
  );
}

function ToggleRow({ icon, label, value, onChange, last }: { icon: IconName; label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <View style={[s.row, last && s.rowLast]}>
      <View style={[s.rowIconWrap, { backgroundColor: `${C.primary}18` }]}>
        <Ionicons name={icon} size={16} color={C.primary} />
      </View>
      <Text style={[s.rowLabel, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: C.primary, false: C.track }} thumbColor="#fff" />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { padding: SPACING.lg, paddingBottom: 120 },

  // Profile header
  profileCard: { borderRadius: RADIUS.xl, overflow: "hidden", marginBottom: SPACING.lg },
  profileGrad: { padding: SPACING.xl },
  profileTop: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  avatarWrap: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 2, borderColor: "rgba(127,168,255,0.6)",
    alignItems: "center", justifyContent: "center", overflow: "hidden",
  },
  avatarImg: { width: "100%", height: "100%" },
  avatarEdit: {
    position: "absolute", bottom: -2, right: -2, width: 24, height: 24, borderRadius: 12,
    backgroundColor: C.primary, alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: "#0E1B33",
  },
  profileName: { color: "#fff", fontSize: FONT.h3, fontWeight: "900" },
  profileEmail: { color: "#B9C6E4", fontSize: FONT.small, fontWeight: "600", marginTop: 2 },
  badgeRow: { flexDirection: "row", marginTop: 8 },
  founderBadge: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)",
    borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 4,
  },
  founderText: { color: "#F5B50B", fontSize: FONT.tiny, fontWeight: "800" },
  statGrid: {
    flexDirection: "row", alignItems: "center", marginTop: SPACING.lg,
    backgroundColor: "rgba(255,255,255,0.06)", borderRadius: RADIUS.lg,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", paddingVertical: SPACING.md,
  },
  pstat: { flex: 1, alignItems: "center", gap: 3 },
  pstatValue: { color: "#fff", fontSize: FONT.body, fontWeight: "900" },
  pstatLabel: { color: "#8FA3C8", fontSize: 9, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.4 },
  statSep: { width: 1, height: 32, backgroundColor: "rgba(255,255,255,0.14)" },

  // Menu groups
  groupTitle: { color: C.faint, fontSize: FONT.tiny, fontWeight: "900", letterSpacing: 1.5, marginBottom: 8, marginLeft: 4 },
  group: {
    backgroundColor: C.card, borderRadius: RADIUS.lg,
    borderWidth: 1, borderColor: C.border, overflow: "hidden",
    paddingHorizontal: SPACING.lg, paddingVertical: 2,
  },
  row: {
    flexDirection: "row", alignItems: "center", gap: SPACING.md,
    paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowIconWrap: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowLabel: { color: C.text, fontSize: FONT.body, fontWeight: "700" },
  rowValue: { color: C.sub, fontSize: FONT.small, fontWeight: "800", flex: 1, textAlign: "right" },

  subBlock: { paddingVertical: SPACING.md },
  subLabel: { color: C.sub, fontSize: FONT.small, fontWeight: "800", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.8 },
  timeRow: { flexDirection: "row", gap: 8 },
  timeInput: {
    backgroundColor: C.bgSoft, color: C.text, borderRadius: RADIUS.sm,
    padding: 12, borderWidth: 1.5, borderColor: C.borderStrong,
    textAlign: "center", flex: 1, fontWeight: "800", fontSize: FONT.body,
  },

  langGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingVertical: SPACING.md },
  langBtn: {
    borderRadius: RADIUS.md, paddingVertical: 12, paddingHorizontal: 16,
    borderWidth: 1.5, borderColor: C.border, backgroundColor: C.bgSoft,
    flexDirection: "row", alignItems: "center", gap: 8,
  },
  langBtnActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  langText: { color: C.text, fontSize: FONT.body, fontWeight: "700" },
  langCheck: { width: 16, height: 16, borderRadius: 8, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },

  dangerSection: {
    borderRadius: RADIUS.lg, padding: SPACING.xl, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: `${C.red}30`, backgroundColor: `${C.red}08`,
  },
  dangerLabel: { color: C.red, fontSize: FONT.tiny, fontWeight: "900", letterSpacing: 2, marginBottom: SPACING.md },
  version: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700", textAlign: "center", marginTop: SPACING.sm },

  editBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.22)", alignItems: "center", justifyContent: "center",
  },

  // Edit modal
  modalWrap: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(14,27,51,0.45)" },
  modalCard: {
    backgroundColor: C.bg, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    padding: SPACING.xl, maxHeight: "88%",
  },
  modalHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SPACING.lg },
  modalTitle: { color: C.text, fontSize: FONT.h2, fontWeight: "900" },
  fieldRow: { flexDirection: "row", gap: SPACING.md },
  fieldLabel: { color: C.sub, fontSize: FONT.small, fontWeight: "800", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.6 },
  field: {
    backgroundColor: C.card, color: C.text, borderRadius: RADIUS.md,
    padding: 14, borderWidth: 1.5, borderColor: C.borderStrong, fontWeight: "700", fontSize: FONT.body,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: SPACING.md },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: C.card, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1.5, borderColor: C.border,
  },
  chipActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  chipText: { color: C.text, fontSize: FONT.small, fontWeight: "700" },
});
