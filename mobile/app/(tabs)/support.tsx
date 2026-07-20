import { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Share, Linking, Alert,
  Modal, Pressable, Animated, PanResponder,
} from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { api } from "@/lib/api";
import { Screen, Card, DuoButton, Entrance } from "@/lib/ui";
import { C, SPACING, FONT, RADIUS } from "@/lib/theme";
import { billingAvailable, buyTip } from "@/lib/purchases";

// TODO: replace REPLACE_ME with your real payment link
// (e.g. https://ko-fi.com/yourname — Ko-fi's checkout shows the card form)
const DONATE_URL = "https://ko-fi.com/REPLACE_ME";

const AMOUNTS = [
  { dh: 25, usd: "2.5" },
  { dh: 50, usd: "5" },
  { dh: 100, usd: "10" },
];

// ─── Swipe-up payment sheet ─────────────────────────────────
// The sheet is ours (amounts + design). The actual card inputs live on the
// payment provider's encrypted page (opened in-app) — Google Play forbids
// apps from collecting card numbers themselves, and this keeps us out of
// PCI scope: MacroWolf never sees or stores card data.
const SHEET_H = 440;

function PaySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const slide = useRef(new Animated.Value(SHEET_H)).current;
  const [amount, setAmount] = useState(AMOUNTS[0]);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (visible) {
      slide.setValue(SHEET_H);
      Animated.spring(slide, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 180 }).start();
    }
  }, [visible]);

  const close = () => {
    Animated.timing(slide, { toValue: SHEET_H, duration: 200, useNativeDriver: true }).start(() => onClose());
  };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => { if (g.dy > 0) slide.setValue(g.dy); },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 0.8) close();
        else Animated.spring(slide, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 180 }).start();
      },
    }),
  ).current;

  const pay = async () => {
    setPaying(true);

    // Play Store build → Google Play Billing (required by Google for
    // in-app purchases; shows Google's own payment dialog).
    if (billingAvailable()) {
      const res = await buyTip(amount.dh);
      setPaying(false);
      if (res === "ok") {
        close();
        Alert.alert("Thank you! 🐺", "Your support keeps MacroWolf running. You're amazing.");
        return;
      }
      if (res === "cancelled") return; // user backed out — keep sheet open
      // "unavailable"/"error" → fall through to the web link below
    }

    // Fallback (Expo Go / sideloaded APK): provider's secure page shows
    // the card form — the app never touches card data.
    if (DONATE_URL.includes("REPLACE_ME")) {
      setPaying(false);
      Alert.alert("Almost ready", "Payments are being set up — check back soon! 🐺");
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(DONATE_URL);
    } catch {
      try { await Linking.openURL(DONATE_URL); } catch {}
    }
    setPaying(false);
    close();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={s.backdrop} onPress={close} />
      <Animated.View style={[s.sheet, { transform: [{ translateY: slide }] }]} {...pan.panHandlers}>
        <View style={s.handle} />

        <View style={s.sheetTitleRow}>
          <Ionicons name="heart" size={20} color={C.primary} />
          <Text style={s.sheetTitle}>Support MacroWolf</Text>
        </View>
        <Text style={s.sheetSub}>Choose an amount — every tip keeps the servers running.</Text>

        <View style={s.amountRow}>
          {AMOUNTS.map((a) => {
            const on = a.dh === amount.dh;
            return (
              <Pressable
                key={a.dh}
                onPress={() => setAmount(a)}
                style={[s.amountChip, on && s.amountChipOn]}
              >
                <Text style={[s.amountDh, on && { color: "#fff" }]}>{a.dh} DH</Text>
                <Text style={[s.amountUsd, on && { color: "rgba(255,255,255,0.8)" }]}>≈ ${a.usd}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={s.secureRow}>
          <Ionicons name="lock-closed" size={14} color={C.green} />
          <Text style={s.secureText}>
            Card details are entered on a secure encrypted payment page.
            MacroWolf never sees or stores your card.
          </Text>
        </View>

        <DuoButton
          label={`Pay ${amount.dh} DH securely`}
          icon="card-outline"
          color="green"
          loading={paying}
          onPress={pay}
        />

        <View style={s.methodsRow}>
          <Ionicons name="card" size={18} color={C.faint} />
          <Ionicons name="logo-paypal" size={16} color={C.faint} />
          <Text style={s.methodsText}>Visa · Mastercard · PayPal</Text>
        </View>
      </Animated.View>
    </Modal>
  );
}

export default function Support() {
  const { lang } = useApp();
  const [founder, setFounder] = useState(false);
  const [sheet, setSheet] = useState(false);

  useFocusEffect(useCallback(() => {
    (async () => { try { const me = await api.me(); setFounder(!!me?.user?.isFounder); } catch {} })();
  }, []));

  const invite = async () => {
    try {
      await Share.share({
        message: "I'm using MacroWolf — snap a photo of your food and it tracks your calories with AI. Join me!",
      });
    } catch {}
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={s.wrap} showsVerticalScrollIndicator={false}>
        <Entrance delay={0}>
          <View style={s.titleRow}>
            <Ionicons name="heart" size={22} color={C.primary} />
            <Text style={s.title}>{t(lang, "support")}</Text>
          </View>
        </Entrance>

        {founder && (
          <Entrance delay={60}>
            <Card style={s.founderCard} accent={C.primary}>
              <View style={s.badgeRow}>
                <Ionicons name="star" size={16} color={C.primary} />
                <Text style={s.founderBadge}>FOUNDER</Text>
              </View>
              <Text style={s.founderText}>
                MacroWolf is <Text style={{ color: C.primary, fontWeight: "900" }}>free forever</Text> for you.
                Thank you for being an early member.
              </Text>
            </Card>
          </Entrance>
        )}

        <Entrance delay={120}>
          <Card>
            <View style={s.hRow}>
              <Ionicons name="gift-outline" size={20} color={C.green} />
              <Text style={s.h}>MacroWolf is free right now</Text>
            </View>
            <Text style={s.p}>
              We built MacroWolf to help you eat better and reach your goals — AI food tracking,
              a barcode scanner, and a personal plan. Right now it's completely free to use.
            </Text>
          </Card>
        </Entrance>

        <Entrance delay={180}>
          <Card>
            <View style={s.hRow}>
              <Ionicons name="heart-outline" size={20} color={C.primary} />
              <Text style={s.h}>A little kindness</Text>
            </View>
            <Text style={s.p}>
              Running the app (servers and AI) costs a little every month. If MacroWolf helps you,
              sharing it with a friend means the world to us — it's the biggest support you can give,
              and it's free.
            </Text>
            <DuoButton label="Share MacroWolf" onPress={invite} />
          </Card>
        </Entrance>

        <Entrance delay={240}>
          <Card accent={C.green}>
            <View style={s.hRow}>
              <Ionicons name="cafe-outline" size={20} color={C.green} />
              <Text style={s.h}>Buy us a coffee</Text>
            </View>
            <Text style={s.p}>
              Totally optional — never required. If MacroWolf helps you and you'd like to
              chip in for the servers, a small tip means a lot.
            </Text>
            <DuoButton label="Send a tip" icon="heart" color="green" onPress={() => setSheet(true)} />
          </Card>
        </Entrance>
      </ScrollView>

      <PaySheet visible={sheet} onClose={() => setSheet(false)} />
    </Screen>
  );
}

const s = StyleSheet.create({
  wrap: { padding: SPACING.lg, paddingBottom: 120 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.lg, marginTop: SPACING.xs },
  title: { color: C.text, fontSize: FONT.h2, fontWeight: "900" },
  founderCard: { marginBottom: SPACING.lg },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: SPACING.sm },
  founderBadge: { color: C.primary, fontSize: FONT.small, fontWeight: "900", letterSpacing: 2 },
  founderText: { color: C.text, fontSize: FONT.body, fontWeight: "700", lineHeight: 24 },
  hRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.sm },
  h: { color: C.text, fontSize: FONT.h3, fontWeight: "900" },
  p: { color: C.sub, fontSize: FONT.body, fontWeight: "600", lineHeight: 23, marginBottom: SPACING.md },

  // ─── payment sheet ───
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.65)" },
  sheet: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    backgroundColor: C.card,
    borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    borderWidth: 1, borderBottomWidth: 0, borderColor: C.borderStrong,
    padding: SPACING.xl, paddingBottom: SPACING.xxl,
  },
  handle: {
    alignSelf: "center", width: 44, height: 5, borderRadius: RADIUS.pill,
    backgroundColor: C.borderStrong, marginBottom: SPACING.lg,
  },
  sheetTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: SPACING.xs },
  sheetTitle: { color: C.text, fontSize: FONT.h3, fontWeight: "900" },
  sheetSub: { color: C.sub, fontSize: FONT.small, fontWeight: "600", lineHeight: 20, marginBottom: SPACING.lg },
  amountRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.lg },
  amountChip: {
    flex: 1, alignItems: "center", paddingVertical: SPACING.md,
    borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: C.border,
    backgroundColor: C.cardAlt,
  },
  amountChipOn: { backgroundColor: C.primaryDark, borderColor: C.primary },
  amountDh: { color: C.text, fontSize: FONT.body, fontWeight: "900" },
  amountUsd: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700", marginTop: 2 },
  secureRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: C.bgSoft, borderRadius: RADIUS.sm,
    paddingVertical: SPACING.sm, paddingHorizontal: SPACING.md, marginBottom: SPACING.sm,
  },
  secureText: { flex: 1, color: C.sub, fontSize: FONT.tiny, fontWeight: "600", lineHeight: 16 },
  methodsRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: SPACING.sm },
  methodsText: { color: C.faint, fontSize: FONT.tiny, fontWeight: "700" },
});
