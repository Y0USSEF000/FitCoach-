import { useState, useRef, useEffect } from "react";
import { View, Text, StyleSheet, Pressable, Animated } from "react-native";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import { DuoButton, Card, Entrance } from "@/lib/ui";
import { C, RADIUS, SPACING, FONT, macroColors } from "@/lib/theme";

// Animated red "laser" line sweeping inside the scan frame.
function ScanLine() {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);
  const translateY = y.interpolate({ inputRange: [0, 1], outputRange: [8, 148] });
  return <Animated.View style={[s.scanLine, { transform: [{ translateY }] }]} />;
}

export default function ScanBarcode() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const locked = useRef(false);

  const onScan = async ({ data }: { data: string }) => {
    if (locked.current || busy) return;
    // Product barcodes are digits only. QR codes / links won't be found.
    const code = (data || "").replace(/\D/g, "");
    if (code.length < 8) {
      locked.current = true;
      setError("That's not a product barcode. Point at the striped barcode (with numbers under it), or use Search by name.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const out = await api.scanBarcode(code);
      setResult(out.result);
    } catch (err: any) {
      const d = err?.body?.error || err?.message || "";
      setError(d.includes("product_not_found")
        ? "Product not found in the database. Try Search by name instead."
        : d.includes("no_profile") ? "Please complete your profile first."
        : "Couldn't reach the server. Check your Wi-Fi and that the backend is running.");
    } finally { setBusy(false); }
  };

  const scanAgain = () => { setResult(null); setError(""); locked.current = false; };

  if (!permission) return <View style={s.fill} />;
  if (!permission.granted) return (
    <View style={[s.fill, s.center]}>
      <View style={s.permTitleRow}>
        <Ionicons name="camera" size={26} color={C.text} />
        <Text style={s.permTitle}>Camera access</Text>
      </View>
      <Text style={s.permSub}>MacroWolf needs the camera to scan product barcodes.</Text>
      <DuoButton label="Allow camera" icon="camera" onPress={requestPermission} style={{ width: 240 }} />
      <Pressable onPress={() => router.back()}><Text style={s.cancel}>Cancel</Text></Pressable>
    </View>
  );

  return (
    <View style={s.fill}>
      {!result && (
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"] }}
          onBarcodeScanned={onScan}
        />
      )}

      {/* Top bar */}
      <View style={s.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Ionicons name="close" size={26} color="#fff" /></Pressable>
        <Text style={s.topTitle}>Scan barcode</Text>
        <View style={{ width: 26 }} />
      </View>

      {/* Scan frame / status */}
      {!result && (
        <View style={s.center}>
          <View style={s.frame}>
            {!busy && !error && <ScanLine />}
            {/* Corner accents */}
            <View style={[s.corner, s.cTL]} />
            <View style={[s.corner, s.cTR]} />
            <View style={[s.corner, s.cBL]} />
            <View style={[s.corner, s.cBR]} />
          </View>
          <Text style={s.hint}>{busy ? "Looking up product…" : "Point at the product barcode (striped lines)"}</Text>
          {error ? <Text style={s.err}>{error}</Text> : null}
          {error ? (
            <DuoButton label="Scan again" icon="refresh" onPress={scanAgain} style={{ width: 220 }} />
          ) : null}
        </View>
      )}

      {/* Result */}
      {result && (
        <View style={[s.center, { paddingHorizontal: SPACING.lg }]}>
          <Entrance delay={0} dy={30} style={{ width: "100%" }}>
          <Card style={{ width: "100%" }}>
            <View style={s.rFoodRow}>
              <Ionicons name="cube" size={20} color={C.text} />
              <Text style={s.rFood}>{result.food_name}</Text>
            </View>
            <Text style={s.rGrams}>~{result.estimated_grams}g</Text>
            <View style={s.rCalRow}>
              <Ionicons name="flame" size={22} color={macroColors.calories} />
              <Text style={s.rCal}>{Math.round(result.calories)} kcal</Text>
            </View>
            <View style={s.rMacroRow}>
              <RMacro icon="fish" value={result.protein} color={macroColors.protein} />
              <RMacro icon="nutrition" value={result.carbs} color={macroColors.carbs} />
              <RMacro icon="egg" value={result.fat} color={macroColors.fat} />
            </View>
            <View style={s.addedRow}>
              <Ionicons name="checkmark-circle" size={17} color={C.green} />
              <Text style={s.added}>Added to today</Text>
            </View>
            <DuoButton label="Done" icon="checkmark" color="green" onPress={() => router.back()} />
            <DuoButton label="Scan another" icon="refresh" color="white" onPress={scanAgain} />
          </Card>
          </Entrance>
        </View>
      )}
    </View>
  );
}

function RMacro({ icon, value, color }: { icon: any; value: number; color: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Ionicons name={icon} size={15} color={color} />
      <Text style={{ color: C.text, fontSize: FONT.body, fontWeight: "700" }}>{value}g</Text>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  top: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 5,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingTop: 52, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md,
  },
  close: { color: "#fff", fontSize: 24, fontWeight: "900" },
  topTitle: { color: "#fff", fontSize: FONT.h3, fontWeight: "800" },
  frame: {
    width: 260, height: 160, borderWidth: 3, borderColor: C.primary,
    borderRadius: RADIUS.lg, backgroundColor: "rgba(168,85,247,0.08)", overflow: "hidden",
  },
  scanLine: {
    position: "absolute", left: 10, right: 10, height: 2.5, borderRadius: 2,
    backgroundColor: "#f43f5e",
    shadowColor: "#f43f5e", shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 8,
    elevation: 4,
  },
  corner: { position: "absolute", width: 26, height: 26, borderColor: "#fff", opacity: 0.9 },
  cTL: { top: 4, left: 4, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 10 },
  cTR: { top: 4, right: 4, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 10 },
  cBL: { bottom: 4, left: 4, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 10 },
  cBR: { bottom: 4, right: 4, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 10 },
  hint: { color: "#fff", fontSize: FONT.body, fontWeight: "700", marginTop: SPACING.lg },
  err: { color: "#fca5a5", fontSize: FONT.body, fontWeight: "700", marginTop: SPACING.md, textAlign: "center", paddingHorizontal: SPACING.lg },
  permTitleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  permTitle: { color: C.text, fontSize: FONT.h2, fontWeight: "900" },
  permSub: { color: C.sub, fontSize: FONT.body, fontWeight: "600", textAlign: "center", marginTop: SPACING.sm, marginBottom: SPACING.lg, paddingHorizontal: SPACING.xl },
  cancel: { color: C.sub, fontSize: FONT.body, fontWeight: "700", marginTop: SPACING.md },
  rFoodRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rFood: { color: C.text, fontSize: FONT.h3, fontWeight: "900", flexShrink: 1 },
  rGrams: { color: C.sub, fontSize: FONT.small, fontWeight: "700", marginTop: 2 },
  rCalRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: SPACING.sm },
  rCal: { color: C.primary, fontSize: FONT.h2, fontWeight: "900" },
  rMacroRow: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 6 },
  addedRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: SPACING.md },
  added: { color: C.green, fontSize: FONT.body, fontWeight: "800" },
});
